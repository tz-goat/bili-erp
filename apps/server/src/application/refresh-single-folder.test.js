import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { FOLDER_REFRESH_OUTCOME } from '../domain/folder-refresh.js'
import { SYNC_INTENT_OP_TYPE, SYNC_INTENT_STATUS } from '../domain/sync-intent.js'
import { refreshSingleFolder } from './import-all.js'

const MID = '39640918'
const NOW = '2026-12-04T02:00:00.000Z'
const SOURCE_FOLDER_ID = '888'
const FOLDER_ID = `folder_${SOURCE_FOLDER_ID}`
const ORIGINAL_TITLE = '测试夹'
const ITEM_ID_OLD = 'item_old'
const ITEM_ID_NEW = 'item_12345'

let fetchFolderMedias = async () => []
let fetchFolderInfo = async () => remoteInfo(ORIGINAL_TITLE)

/** 远端元数据桩：默认与本地标题一致。 */
function remoteInfo(title) {
    return { id: Number(SOURCE_FOLDER_ID), title, intro: '', attr: 0, media_count: 0 }
}

beforeEach(() => {
    bootstrapMemoryDatabase()
    fetchFolderMedias = async () => []
    fetchFolderInfo = async () => remoteInfo(ORIGINAL_TITLE)
})

after(() => {
    teardownMemoryDatabase()
})

describe('refreshSingleFolder', () => {
    test('空夹返回 ok_empty 并对未出现在本轮的归属做软失效', async () => {
        insertFolder()
        insertStaleMembership()

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => [],
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.okEmpty)
        assert.equal(result.itemCount, 0)
        assert.equal(countActiveMemberships(), 0)
    })

    test('拉取成功会写入新归属并软失效旧归属', async () => {
        insertFolder()
        insertStaleMembership()
        fetchFolderMedias = async () => [{
            id: 12345,
            bvid: 'BVTEST',
            title: '新视频',
            intro: '',
            duration: 120,
            upper: { mid: 1, name: 'up' },
            pubtime: 1_700_000_000,
            fav_time: 1_700_000_100
        }]

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias,
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.ok)
        assert.equal(result.itemCount, 1)

        const activeRows = getDatabase().prepare(`
            SELECT item_id, is_active
            FROM ${TABLES.sourceFolderItems}
            WHERE folder_id = ?
            ORDER BY item_id
        `).all(FOLDER_ID)

        assert.equal(activeRows.length, 2)
        assert.equal(activeRows.filter((row) => row.is_active === 1).length, 1)
        assert.equal(activeRows.find((row) => row.is_active === 1)?.item_id, ITEM_ID_NEW)
    })

    test('远端改名后刷新会把新标题写入本地（不能复用旧快照）', async () => {
        insertFolder()
        fetchFolderInfo = async () => remoteInfo('外部改名')

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => [],
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.okEmpty)
        assert.equal(readFolderTitle(), '外部改名')
    })

    test('上游 11010 时标记收藏夹失效并返回 gone', async () => {
        insertFolder()
        insertStaleMembership()
        fetchFolderInfo = async () => {
            throw new Error('upstream code=11010 message=您访问的内容不存在')
        }

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => {
                throw new Error('should not be called')
            },
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.gone)
        assert.equal(
            getDatabase().prepare(`SELECT is_active FROM ${TABLES.sourceFolders} WHERE id = ?`).get(FOLDER_ID).is_active,
            0
        )
        assert.equal(countActiveMemberships(), 0)
    })

    test('拉取元数据失败时判 failed，且不做软失效', async () => {
        insertFolder()
        insertStaleMembership()
        fetchFolderInfo = async () => {
            throw new Error('network down')
        }

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => {
                throw new Error('should not be called')
            },
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.failed)
        assert.equal(countActiveMemberships(), 1)
        assert.equal(readFolderTitle(), ORIGINAL_TITLE)
    })

    test('空夹刷新会软失效源归属并将相关 move pending 标 conflict', async () => {
        insertFolder()
        insertStaleMembership()
        insertMovePendingIntent()

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => [],
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.okEmpty)
        assert.equal(countActiveMemberships(), 0)
        assert.equal(readMoveIntentStatus(), SYNC_INTENT_STATUS.conflict)
    })

    test('拉取收藏项失败不软失效', async () => {
        insertFolder()
        insertStaleMembership()

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => {
                throw new Error('network down')
            },
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.failed)
        assert.equal(countActiveMemberships(), 1)
    })
})

function insertFolder() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `).run(FOLDER_ID, MID, SOURCE_FOLDER_ID, ORIGINAL_TITLE, NOW, NOW)
}

function insertStaleMembership() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.importRuns} (id, source_mid, status, started_at)
        VALUES ('run_old', ?, 'completed', ?)
    `).run(MID, NOW)

    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, duration_seconds, created_at, updated_at
        ) VALUES (?, '99999', 'BVOLD', '旧视频', 60, ?, ?)
    `).run(ITEM_ID_OLD, NOW, NOW)

    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            id, folder_id, item_id, last_seen_import_run_id, is_active, created_at, updated_at
        ) VALUES ('rel_old', ?, ?, 'run_old', 1, ?, ?)
    `).run(FOLDER_ID, ITEM_ID_OLD, NOW, NOW)
}

function countActiveMemberships() {
    return getDatabase().prepare(`
        SELECT COUNT(*) AS total
        FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = ? AND is_active = 1
    `).get(FOLDER_ID).total
}

function readFolderTitle() {
    return getDatabase().prepare(`SELECT title FROM ${TABLES.sourceFolders} WHERE id = ?`).get(FOLDER_ID).title
}

const TARGET_FOLDER_ID = 'folder_777'

function insertMovePendingIntent() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES (?, ?, '777', '目标夹', 0, 0, ?, ?)
    `).run(TARGET_FOLDER_ID, MID, NOW, NOW)

    getDatabase().prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, baseline_json, status, idempotency_key,
            attempt_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
        'intent_move',
        SYNC_INTENT_OP_TYPE.move,
        JSON.stringify({
            folderId: FOLDER_ID,
            targetFolderId: TARGET_FOLDER_ID,
            itemId: ITEM_ID_OLD
        }),
        JSON.stringify({}),
        SYNC_INTENT_STATUS.pending,
        'move:test',
        NOW,
        NOW
    )
}

function readMoveIntentStatus() {
    return getDatabase().prepare(`
        SELECT status FROM ${TABLES.syncIntents} WHERE id = 'intent_move'
    `).get().status
}
