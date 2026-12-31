import os from 'node:os'
import path from 'node:path'

import { DatabaseSync } from 'node:sqlite'

import { ensureDataDirectory, resolveDatabasePath } from '../../config/env.js'
import { SCHEMA, SQLITE_SCHEMA_STATEMENTS, TABLES } from './schema.js'

let databaseInstance = null

function isTestProcess() {
    return process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT)
}

/** 测试进程只允许 :memory: 或系统临时目录下的文件，禁止碰 data/ 开发库。 */
function assertDatabasePathAllowed(databasePath) {
    if (!isTestProcess()) {
        return
    }

    if (databasePath === ':memory:') {
        return
    }

    const resolved = path.resolve(databasePath)
    const tmpRoot = path.resolve(os.tmpdir())
    if (resolved === tmpRoot || resolved.startsWith(`${tmpRoot}${path.sep}`)) {
        return
    }

    throw new Error(`测试进程拒绝打开非隔离数据库：${databasePath}`)
}

export function closeDatabase() {
    if (databaseInstance) {
        databaseInstance.close()
        databaseInstance = null
    }
}

/**
 * 单测专用：关连接并准备下次 getDatabase() 使用新路径（默认 :memory:）。
 * 会设置 NODE_ENV=test，与 package.json test 脚本一致。
 */
export function resetDatabaseForTest(databasePath = ':memory:') {
    process.env.NODE_ENV = 'test'
    process.env.SQLITE_DATABASE_PATH = databasePath
    closeDatabase()
}

/**
 * SQLite 连接在当前进程内复用一份，先满足一期单进程本地运行场景。
 */
export function getDatabase() {
    if (databaseInstance) {
        return databaseInstance
    }

    const databasePath = resolveDatabasePath()
    assertDatabasePathAllowed(databasePath)

    if (databasePath !== ':memory:') {
        ensureDataDirectory()
    }

    databaseInstance = new DatabaseSync(databasePath)
    databaseInstance.exec('PRAGMA foreign_keys = ON;')
    if (databasePath !== ':memory:') {
        databaseInstance.exec('PRAGMA journal_mode = WAL;')
    }

    return databaseInstance
}

/**
 * 这层先用 schema 常量直接建表，后续真正引入 migration runner 时再替换实现。
 */
export function migrateDatabase() {
    const database = getDatabase()

    for (const statement of SQLITE_SCHEMA_STATEMENTS) {
        database.exec(statement)
    }

    ensureMissingColumns(database)
    // 索引必须等 ALTER 补列之后再建，否则旧库没有 target_folder_id / is_active 时启动会直接崩。
    database.exec(
        'CREATE INDEX IF NOT EXISTS idx_import_runs_target_folder ON import_runs(target_folder_id)'
    )
    database.exec(
        'CREATE INDEX IF NOT EXISTS idx_source_folders_active ON source_folders(is_active)'
    )
    dropRetiredColumns(database)
    dropRetiredItemSyncStatus(database)
    retireDeferredItemDecisions(database)
    upgradeWatchLaterStateForRemoved(database)

    return database
}

/**
 * 建表用的是 CREATE TABLE IF NOT EXISTS，已有库不会自动拿到 schema 后加的列，
 * 所以这里补一步「缺哪列就加哪列」。只覆盖新增可空列，改类型仍需真正的 migration。
 */
function ensureMissingColumns(database) {
    for (const [tableName, tableDefinition] of Object.entries(SCHEMA)) {
        const existingColumnNames = new Set(
            database.prepare(`PRAGMA table_info(${tableName})`).all().map((column) => column.name)
        )

        for (const [columnName, columnSql] of Object.entries(tableDefinition.columns)) {
            if (!existingColumnNames.has(columnName)) {
                database.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnSql}`)
            }
        }
    }
}

/** 旧库仍带着 keywords_json；建表语句不会改已有表，这里显式丢掉。 */
function dropRetiredColumns(database) {
    const columns = database.prepare(`PRAGMA table_info(${TABLES.folderProfiles})`).all()
    if (columns.some((column) => column.name === 'keywords_json')) {
        database.exec(`ALTER TABLE ${TABLES.folderProfiles} DROP COLUMN keywords_json`)
    }
}

/**
 * item_sync_status 已废弃：同步状态由 sync_intents 派生。
 * CREATE TABLE IF NOT EXISTS 不会删旧表，这里显式 DROP。
 */
function dropRetiredItemSyncStatus(database) {
    database.exec('DROP TABLE IF EXISTS item_sync_status')
}

/**
 * item_decisions 的 CHECK 含 deferred 时，删掉这些行并重建表。
 * SQLite 不能改 CHECK，只能换表。
 */
function retireDeferredItemDecisions(database) {
    const row = database.prepare(`
        SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?
    `).get(TABLES.itemDecisions)

    if (!row?.sql?.includes("'deferred'")) {
        return
    }

    database.exec('PRAGMA foreign_keys = OFF')
    database.exec('BEGIN')
    try {
        database.exec(`DELETE FROM ${TABLES.itemDecisions} WHERE status = 'deferred'`)
        database.exec(`
            CREATE TABLE ${TABLES.itemDecisions}_next (
                item_id TEXT PRIMARY KEY REFERENCES source_items(id),
                status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed')),
                chosen_folder_id TEXT REFERENCES source_folders(id),
                source_suggestion_group_id TEXT,
                decided_at TEXT,
                note TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `)
        database.exec(`
            INSERT INTO ${TABLES.itemDecisions}_next (
                item_id, status, chosen_folder_id, source_suggestion_group_id,
                decided_at, note, created_at, updated_at
            )
            SELECT
                item_id, status, chosen_folder_id, source_suggestion_group_id,
                decided_at, note, created_at, updated_at
            FROM ${TABLES.itemDecisions}
        `)
        database.exec(`DROP TABLE ${TABLES.itemDecisions}`)
        database.exec(`ALTER TABLE ${TABLES.itemDecisions}_next RENAME TO ${TABLES.itemDecisions}`)
        database.exec(`CREATE INDEX IF NOT EXISTS idx_item_decisions_status ON ${TABLES.itemDecisions}(status)`)
        database.exec('COMMIT')
    } catch (error) {
        database.exec('ROLLBACK')
        throw error
    } finally {
        database.exec('PRAGMA foreign_keys = ON')
    }
}

/**
 * watch_later_state 的 CHECK 需包含 removed；SQLite 不能改 CHECK，只能换表。
 */
function upgradeWatchLaterStateForRemoved(database) {
    const row = database.prepare(`
        SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?
    `).get(TABLES.watchLaterState)

    if (!row?.sql || row.sql.includes("'removed'")) {
        return
    }

    database.exec('PRAGMA foreign_keys = OFF')
    database.exec('BEGIN')
    try {
        database.exec(`
            CREATE TABLE ${TABLES.watchLaterState}_next (
                item_id TEXT PRIMARY KEY REFERENCES source_items(id),
                status TEXT NOT NULL CHECK (status IN ('pending', 'transferred', 'deferred', 'removed')),
                target_folder_id TEXT REFERENCES source_folders(id),
                processed_at TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `)
        database.exec(`
            INSERT INTO ${TABLES.watchLaterState}_next (
                item_id, status, target_folder_id, processed_at, created_at, updated_at
            )
            SELECT item_id, status, target_folder_id, processed_at, created_at, updated_at
            FROM ${TABLES.watchLaterState}
        `)
        database.exec(`DROP TABLE ${TABLES.watchLaterState}`)
        database.exec(`ALTER TABLE ${TABLES.watchLaterState}_next RENAME TO ${TABLES.watchLaterState}`)
        database.exec(
            `CREATE INDEX IF NOT EXISTS idx_watch_later_state_status ON ${TABLES.watchLaterState}(status)`
        )
        database.exec('COMMIT')
    } catch (error) {
        database.exec('ROLLBACK')
        throw error
    } finally {
        database.exec('PRAGMA foreign_keys = ON')
    }
}

/**
 * 一期先用最直接的事务包装，保证导入过程中数据库状态不会半截落地。
 */
export function withTransaction(work) {
    const database = getDatabase()
    database.exec('BEGIN')          // 开始一个事务
    try {
        const result = work(database)   // 执行你传进来的那批写操作
        database.exec('COMMIT')         // 全部成功 → 一起生效
        return result
    } catch (error) {
        database.exec('ROLLBACK')       // 中途出错 → 全部撤销
        throw error
    }
}