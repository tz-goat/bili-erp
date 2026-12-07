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