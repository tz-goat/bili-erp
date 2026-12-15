import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { SYNC_INTENT_OP_TYPE, SYNC_INTENT_STATUS } from '../domain/sync-intent.js'
import { reconcilePendingIntents } from './reconcile-pending-intents.js'

const MID = '39640918'
const NOW = '2026-12-10T02:00:00.000Z'
const FOLDER_ID = 'folder_888'
const OTHER_FOLDER_ID = 'folder_777'
const TARGET_FOLDER_ID = 'folder_666'
const ITEM_ID = 'item_12345'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('reconcilePendingIntents', () => {
    test('rename：标题仍等于 baseline → 保持 pending', () => {
        insertFolder(FOLDER_ID, '旧标题')
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.renameFolder,
            payload: { folderId: FOLDER_ID, title: '新标题' },
            baseline: { title: '旧标题' }
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 0)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.pending)
    })

    test('rename：标题被第三方改掉 → conflict', () => {
        insertFolder(FOLDER_ID, '外部改名')
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.renameFolder,
            payload: { folderId: FOLDER_ID, title: '新标题' },
            baseline: { title: '旧标题' }
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 1)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.conflict)
    })

    test('rename：已是目标标题 → 保持 pending', () => {
        insertFolder(FOLDER_ID, '新标题')
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.renameFolder,
            payload: { folderId: FOLDER_ID, title: '新标题' },
            baseline: { title: '旧标题' }
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 0)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.pending)
    })

    test('move：仍在源夹 → pending', () => {
        seedMoveFolders()
        insertMembership(FOLDER_ID, ITEM_ID)
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.move,
            payload: {
                folderId: FOLDER_ID,
                targetFolderId: TARGET_FOLDER_ID,
                itemId: ITEM_ID
            },
            baseline: {}
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 0)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.pending)
    })

    test('move：已在目标不在源 → pending', () => {
        seedMoveFolders()
        insertMembership(TARGET_FOLDER_ID, ITEM_ID)
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.move,
            payload: {
                folderId: FOLDER_ID,
                targetFolderId: TARGET_FOLDER_ID,
                itemId: ITEM_ID
            },
            baseline: {}
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 0)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.pending)
    })

    test('move：两边都没有 → conflict', () => {
        seedMoveFolders()
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.move,
            payload: {
                folderId: FOLDER_ID,
                targetFolderId: TARGET_FOLDER_ID,
                itemId: ITEM_ID
            },
            baseline: {}
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 1)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.conflict)
    })

    test('单夹过滤：未触及该夹的 pending 不动', () => {
        insertFolder(FOLDER_ID, '外部改名')
        insertFolder(OTHER_FOLDER_ID, '其它夹')
        const touchedId = insertPendingIntent({
            id: 'intent_touch',
            opType: SYNC_INTENT_OP_TYPE.renameFolder,
            payload: { folderId: FOLDER_ID, title: '新标题' },
            baseline: { title: '旧标题' }
        })
        const skippedId = insertPendingIntent({
            id: 'intent_skip',
            opType: SYNC_INTENT_OP_TYPE.renameFolder,
            payload: { folderId: OTHER_FOLDER_ID, title: '新名' },
            baseline: { title: '其它夹' }
        })

        reconcilePendingIntents({ folderId: FOLDER_ID })

        assert.equal(readIntentStatus(touchedId), SYNC_INTENT_STATUS.conflict)
        assert.equal(readIntentStatus(skippedId), SYNC_INTENT_STATUS.pending)
    })

    test('remove：源夹已无该视频仍保持 pending，留给执行器当成功', () => {
        insertFolder(FOLDER_ID, '源夹')
        const intentId = insertPendingIntent({
            opType: SYNC_INTENT_OP_TYPE.remove,
            payload: { folderId: FOLDER_ID, itemId: ITEM_ID },
            baseline: { sourceFolderTitle: '源夹', itemTitle: '视频' }
        })

        const result = reconcilePendingIntents({})

        assert.equal(result.conflicted, 0)
        assert.equal(readIntentStatus(intentId), SYNC_INTENT_STATUS.pending)
    })
})

function seedMoveFolders() {
    insertFolder(FOLDER_ID, '源夹')
    insertFolder(TARGET_FOLDER_ID, '目标夹')
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, duration_seconds, created_at, updated_at
        ) VALUES ($id, '12345', 'BVTEST', '测试视频', 60, $now, $now)
    `).run({ id: ITEM_ID, now: NOW })
}

function insertFolder(id, title) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES ($id, $mid, $sourceFolderId, $title, 0, 0, $now, $now)
    `).run({
        id,
        mid: MID,
        sourceFolderId: id.replace('folder_', ''),
        title,
        now: NOW
    })
}

function insertMembership(folderId, itemId) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            id, folder_id, item_id, is_active, created_at, updated_at
        ) VALUES ($relationId, $folderId, $itemId, 1, $now, $now)
    `).run({
        relationId: `rel_${folderId}_${itemId}`,
        folderId,
        itemId,
        now: NOW
    })
}

function insertPendingIntent({ id = 'intent_1', opType, payload, baseline }) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, baseline_json, status, idempotency_key,
            attempt_count, created_at, updated_at
        ) VALUES (
            $id, $opType, $payloadJson, $baselineJson, $status, $idempotencyKey,
            0, $now, $now
        )
    `).run({
        id,
        opType,
        payloadJson: JSON.stringify(payload),
        baselineJson: JSON.stringify(baseline),
        status: SYNC_INTENT_STATUS.pending,
        idempotencyKey: `${opType}:${id}`,
        now: NOW
    })

    return id
}

function readIntentStatus(intentId) {
    return getDatabase().prepare(`
        SELECT status FROM ${TABLES.syncIntents} WHERE id = ?
    `).get(intentId).status
}