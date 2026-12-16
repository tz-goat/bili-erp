import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { listSyncCenterItems } from './list-sync-center-items.js'
import { createRenameFolderIntent } from './sync-executor.js'

const MID = '39640918'
const NOW = '2026-12-16T03:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
    seedFolder()
})

after(() => {
    teardownMemoryDatabase()
})

describe('listSyncCenterItems', () => {
    test('默认列表混排导入与意图，导入 completed 映射为 succeeded', () => {
        insertImportRun({ id: 'run_1', status: 'completed', startedAt: '2026-12-16T02:00:00.000Z' })
        createRenameFolderIntent({ folderId: 'folder_1', input: { title: '新名' } })

        const items = listSyncCenterItems({ limit: 10 })
        assert.equal(items.length, 2)
        assert.equal(items[0].kind, 'intent')
        assert.equal(items[1].kind, 'import')
        assert.equal(items[1].opType, 'import_all')
        assert.equal(items[1].status, 'succeeded')
    })

    test('pending 筛选不含导入行', () => {
        insertImportRun({ id: 'run_1', status: 'running', startedAt: NOW })
        createRenameFolderIntent({ folderId: 'folder_1', input: { title: '新名' } })

        const items = listSyncCenterItems({ status: 'pending', limit: 10 })
        assert.ok(items.every((item) => item.kind === 'intent'))
    })
})

function seedFolder() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES ('folder_1', ?, '1', '测试夹', 0, 0, ?, ?)
    `).run(MID, NOW, NOW)
}

function insertImportRun({ id, status, startedAt }) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.importRuns} (id, source_mid, status, started_at, target_folder_id)
        VALUES (?, ?, ?, ?, NULL)
    `).run(id, MID, status, startedAt)
}