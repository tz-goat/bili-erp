import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { PLAYBACK_RUN_STATUS } from '../domain/playback-queue.js'
import {
    createPlaybackPreview,
    executePlaybackRun,
    getPlaybackRunStatus
} from './sync-playback-queue.js'
import { setPlaybackSyncActive } from './platform-write-guard.js'

const MID = '39640918'
const NOW = '2027-01-01T10:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
    setPlaybackSyncActive(false)
})

after(() => {
    teardownMemoryDatabase()
})

describe('sync-playback-queue', () => {
    test('预览与模拟执行成功', async () => {
        const itemA = seedItem('1', 'BV1a')
        const itemB = seedItem('2', 'BV1b')
        link('folder_1', itemA)
        link('folder_1', itemB)

        const preview = await createPlaybackPreview({ itemIds: [itemA, itemB], mid: MID })
        assert.ok(preview.previewId)
        assert.equal(preview.isFirstBind, true)

        const writer = createMockWriter(MID)
        const runId = 'run_test'
        getDatabase().prepare(`
            INSERT INTO ${TABLES.explorePlaybackRuns} (
                id, preview_id, source_mid, status, phase, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(runId, preview.previewId, MID, PLAYBACK_RUN_STATUS.pending, 'queued', NOW, NOW)

        await executePlaybackRun({ runId, previewId: preview.previewId, writer })

        const status = getPlaybackRunStatus(runId)
        assert.equal(status.status, PLAYBACK_RUN_STATUS.succeeded)
        assert.match(status.playlistUrl || '', /^https:\/\/www\.bilibili\.com\/list\/ml/)
        assert.deepEqual(writer.state.folderOrder, ['1', '2'])
    })
})

function createMockWriter(mid) {
    const state = {
        mediaId: '9001',
        folderOrder: [],
        created: false
    }

    return {
        state,
        async fetchLoginMid() {
            return mid
        },
        async addFolder() {
            state.created = true
            return { id: state.mediaId, attr: 1, mid }
        },
        async fetchFolderInfo(mediaId) {
            return { id: mediaId, mid, attr: 1, title: '今日放映' }
        },
        async dealAddToFolder({ avid }) {
            state.folderOrder.unshift(String(avid))
        },
        async batchRemoveResources({ avids }) {
            state.folderOrder = state.folderOrder.filter((avid) => !avids.includes(avid))
        },
        async sortFolderResources({ sort }) {
            for (const segment of sort.split(',')) {
                const parts = segment.split(':')
                const moving = parts[parts.length - 2]
                state.folderOrder.splice(state.folderOrder.indexOf(moving), 1)
                const anchor = parts[0]
                if (anchor === '0') {
                    state.folderOrder.unshift(moving)
                }
            }
        },
        async readFolderAvids() {
            return [...state.folderOrder]
        },
        async readMedialistAvids() {
            return [...state.folderOrder]
        }
    }
}

function seedItem(avid, bvid) {
    const id = `item_${avid}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (id, source_mid, source_folder_id, title, attr, media_count, sort_order, created_at, updated_at)
        VALUES ('folder_1', ?, '1', '普通', 1, 0, 0, ?, ?)
        ON CONFLICT DO NOTHING
    `).run(MID, NOW, NOW)
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, intro, upper_name, duration_seconds, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', 'up', 120, ?, ?)
    `).run(id, avid, bvid, `标题${avid}`, NOW, NOW)
    return id
}

function link(folderId, itemId) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (folder_id, item_id, source_fav_time, is_active, created_at, updated_at)
        VALUES (?, ?, ?, 1, ?, ?)
    `).run(folderId, itemId, NOW, NOW, NOW)
}