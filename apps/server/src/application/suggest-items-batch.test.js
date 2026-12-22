import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { AGENT_BATCH_ITEM_LIMIT } from '../domain/agent-classify.js'
import { suggestItemsBatch } from './suggest-items-batch.js'

const MID = '39640918'
const NOW = '2026-11-10T02:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('suggestItemsBatch', () => {
    test('批量上限', async () => {
        const ids = Array.from({ length: AGENT_BATCH_ITEM_LIMIT + 1 }, (_, index) => `item_bv${index}`)
        const result = await suggestItemsBatch({
            payload: { itemIds: ids },
            completeChatJson: async () => '{"results":[]}'
        })

        assert.equal(result.error, 'batch_limit_exceeded')
    })

    test('去重前按原始数组长度计上限', async () => {
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'a' })
        const ids = Array.from({ length: AGENT_BATCH_ITEM_LIMIT + 1 }, () => itemId)

        const result = await suggestItemsBatch({
            payload: { itemIds: ids },
            completeChatJson: async () => '{"results":[]}'
        })

        assert.equal(result.error, 'batch_limit_exceeded')
    })

    test('坏 JSON 整批失败', async () => {
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'a' })
        seedFolder({ sourceFolderId: '1', title: '甲' })

        const result = await suggestItemsBatch({
            payload: { itemIds: [itemId] },
            completeChatJson: async () => 'not-json'
        })

        assert.equal(result.error, 'invalid_classify_response')
    })

    test('有目标夹的结果落库', async () => {
        const folderId = seedFolder({ sourceFolderId: '2', title: '美食' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '火锅探店' })

        const result = await suggestItemsBatch({
            payload: { itemIds: [itemId], contextType: 'folder', contextContainerId: 'folder_1' },
            completeChatJson: async () =>
                JSON.stringify({
                    results: [{ itemId, outcome: 'folder', folderId, reason: '美食相关' }]
                })
        })

        assert.equal(result.results[0].outcome, 'folder')
        assert.ok(result.results[0].suggestionGroupId)
        assert.equal(countSuggestionRows(), 1)
    })

    test('stay 与 no_match 不落库', async () => {
        seedFolder({ sourceFolderId: '2', title: '甲' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })

        const result = await suggestItemsBatch({
            payload: { itemIds: [itemId] },
            completeChatJson: async () =>
                JSON.stringify({
                    results: [
                        { itemId, outcome: 'stay', reason: '合适' },
                        { itemId: 'item_other', outcome: 'no_match', reason: '无' }
                    ]
                })
        })

        assert.equal(result.results[0].outcome, 'stay')
        assert.equal(countSuggestionRows(), 0)
    })
})

function seedFolder({ sourceFolderId, title, attr = 1 }) {
    const database = getDatabase()
    const folderId = `folder_${sourceFolderId}`

    database.prepare(`
        INSERT INTO ${TABLES.sourceFolders} (id, source_mid, source_folder_id, title, attr, media_count, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)
    `).run(folderId, MID, sourceFolderId, title, attr, NOW, NOW)

    return folderId
}

function insertItem({ sourceVideoId, title }) {
    const itemId = `item_${sourceVideoId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (id, source_video_id, title, intro, created_at, updated_at)
        VALUES (?, ?, ?, '', ?, ?)
    `).run(itemId, sourceVideoId, title, NOW, NOW)

    return itemId
}

function countSuggestionRows() {
    const row = getDatabase().prepare(`SELECT COUNT(*) AS count FROM ${TABLES.itemSuggestions}`).get()
    return Number(row.count) || 0
}