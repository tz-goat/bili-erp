import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'

import { TABLES } from '../adapters/db/schema.js'
import { SYNC_OVERLAY_MARK } from '../domain/sync-intent.js'

const databasePath = path.join(os.tmpdir(), `pl-dashboard-sync-overlay-test-${crypto.randomUUID()}.sqlite`)
process.env.SQLITE_DATABASE_PATH = databasePath

const { getDatabase, migrateDatabase } = await import('../adapters/db/sqlite.js')
const { deriveItemSyncMap } = await import('./get-sync-overlay.js')

const SOURCE_FOLDER_ID = 'folder_src'
const TARGET_FOLDER_ID = 'folder_tgt'
const ITEM_ID = 'item_a'
const NOW = '2026-12-04T02:00:00.000Z'

before(() => {
    migrateDatabase()
})

beforeEach(() => {
    getDatabase().prepare(`DELETE FROM ${TABLES.syncIntents}`).run()
})

after(() => {
    getDatabase().close()
    for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${databasePath}${suffix}`, { force: true })
    }
})

describe('deriveItemSyncMap', () => {
    test('pending move 在源夹标待移出、目标夹标待加入', () => {
        insertIntent({
            id: 'intent_move_1',
            opType: 'move',
            status: 'pending',
            payload: {
                itemId: ITEM_ID,
                folderId: SOURCE_FOLDER_ID,
                targetFolderId: TARGET_FOLDER_ID
            }
        })

        const sourceMap = deriveItemSyncMap({
            database: getDatabase(),
            containerId: SOURCE_FOLDER_ID,
            itemIds: [ITEM_ID]
        })
        const targetMap = deriveItemSyncMap({
            database: getDatabase(),
            containerId: TARGET_FOLDER_ID,
            itemIds: [ITEM_ID]
        })

        assert.deepEqual(sourceMap.get(ITEM_ID)?.overlayMarks, [SYNC_OVERLAY_MARK.pendingMoveOut])
        assert.deepEqual(targetMap.get(ITEM_ID)?.overlayMarks, [SYNC_OVERLAY_MARK.pendingMoveIn])
    })

    test('conflict 意图标冲突', () => {
        insertIntent({
            id: 'intent_conflict_1',
            opType: 'remove',
            status: 'conflict',
            payload: {
                itemId: ITEM_ID,
                folderId: SOURCE_FOLDER_ID
            }
        })

        const map = deriveItemSyncMap({
            database: getDatabase(),
            containerId: SOURCE_FOLDER_ID,
            itemIds: [ITEM_ID]
        })

        assert.deepEqual(map.get(ITEM_ID)?.overlayMarks, [SYNC_OVERLAY_MARK.conflict])
        assert.equal(map.get(ITEM_ID)?.status, 'conflict')
    })
})

function insertIntent({ id, opType, status, payload }) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, status, idempotency_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, opType, JSON.stringify(payload), status, `${opType}:${payload.itemId}`, NOW, NOW)
}