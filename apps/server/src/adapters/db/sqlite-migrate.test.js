import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { closeDatabase, getDatabase, migrateDatabase, resetDatabaseForTest } from './sqlite.js'
import { teardownMemoryDatabase } from './memory-test-db.js'

after(() => {
    teardownMemoryDatabase()
})

/**
 * 模拟 target_folder_id 引入之前的旧库：import_runs 没有该列。
 * 启动迁移必须补上这一列，且不能因为建索引而崩溃。
 */
test('旧版 import_runs（无 target_folder_id）升级时补列且不报错', () => {
    resetDatabaseForTest(':memory:')
    getDatabase().exec(`
        CREATE TABLE import_runs (
            id TEXT PRIMARY KEY,
            source_type TEXT NOT NULL DEFAULT 'bilibili',
            source_mid TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
            started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            finished_at TEXT,
            folder_count INTEGER NOT NULL DEFAULT 0,
            item_count INTEGER NOT NULL DEFAULT 0,
            watch_later_item_count INTEGER,
            error_message TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `)

    assert.doesNotThrow(() => migrateDatabase())

    const columns = getDatabase().prepare('PRAGMA table_info(import_runs)').all().map((column) => column.name)
    assert.ok(columns.includes('target_folder_id'), '升级后应存在 target_folder_id 列')
    closeDatabase()
})

/**
 * 旧库若仍有 item_sync_status，迁移必须删掉；同步状态已改由 sync_intents 派生。
 */
test('旧库带 item_sync_status 时迁移会 DROP', () => {
    resetDatabaseForTest(':memory:')
    getDatabase().exec(`
        CREATE TABLE item_sync_status (
            item_id TEXT PRIMARY KEY,
            status TEXT NOT NULL CHECK (status IN ('not_synced', 'synced', 'sync_failed')),
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `)

    assert.doesNotThrow(() => migrateDatabase())

    const tables = getDatabase()
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'item_sync_status'`)
        .all()
    assert.equal(tables.length, 0, '迁移后不应再有 item_sync_status')
    closeDatabase()
})

test('旧版 source_folders（无 is_active）升级时补列且不报错', () => {
    resetDatabaseForTest(':memory:')
    getDatabase().exec(`
        CREATE TABLE source_folders (
            id TEXT PRIMARY KEY,
            source_type TEXT NOT NULL DEFAULT 'bilibili',
            source_mid TEXT NOT NULL,
            source_folder_id TEXT NOT NULL,
            source_fid TEXT,
            title TEXT NOT NULL,
            media_count INTEGER NOT NULL DEFAULT 0,
            attr INTEGER,
            sort_order INTEGER,
            latest_import_run_id TEXT,
            raw_json TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (source_type, source_mid, source_folder_id)
        )
    `)

    assert.doesNotThrow(() => migrateDatabase())

    const columns = getDatabase().prepare('PRAGMA table_info(source_folders)').all().map((column) => column.name)
    assert.ok(columns.includes('is_active'), '升级后应存在 is_active 列')

    getDatabase().prepare(`
        INSERT INTO source_folders (id, source_mid, source_folder_id, title)
        VALUES ('folder_1', 'mid', '1', 't')
    `).run()
    const row = getDatabase().prepare(`SELECT is_active FROM source_folders WHERE id = 'folder_1'`).get()
    assert.equal(row.is_active, 1)
    closeDatabase()
})
