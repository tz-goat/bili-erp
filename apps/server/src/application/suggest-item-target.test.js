import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { suggestItemTarget } from './suggest-item-target.js'

const MID = '39640918'
const NOW = '2026-11-10T02:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('suggestItemTarget (agent)', () => {
    test('LLM 返回候选时落库且 generatedBy=ai', async () => {
        const targetFolderId = seedFolder({ sourceFolderId: '888', title: '前端工程' })
        seedFolder({ sourceFolderId: '999', title: '默认收藏夹', attr: 0 })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端工程化实践' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () =>
                JSON.stringify({
                    outcome: 'folder',
                    candidates: [{ folderId: targetFolderId, reason: '主题匹配', evidenceTags: ['前端'] }]
                })
        })

        assert.equal(result.generatedBy, 'ai')
        assert.equal(result.skipped, null)
        assert.equal(result.candidates[0].folderId, targetFolderId)
        assert.equal(countSuggestionRows(), 1)
    })

    test('未配置密钥返回 llm_not_configured', async () => {
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () => {
                const error = new Error('llm_not_configured')
                error.code = 'llm_not_configured'
                throw error
            }
        })

        assert.equal(result.error, 'llm_not_configured')
    })

    test('收藏项不存在时返回 item_not_found', async () => {
        const result = await suggestItemTarget({
            itemId: 'item_missing',
            payload: {},
            completeChatJson: async () => '{}'
        })

        assert.equal(result.skipped.reason, 'item_not_found')
        assert.equal(countSuggestionRows(), 0)
    })

    test('排除词命中时 Agent 不可选该夹', async () => {
        const excludedFolderId = seedKeyFolderWithProfile({
            sourceFolderId: '888',
            title: '前端',
            excludeTopics: 'react'
        })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'React 教程' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () =>
                JSON.stringify({
                    outcome: 'folder',
                    candidates: [{ folderId: excludedFolderId, reason: '错选', evidenceTags: [] }]
                })
        })

        assert.equal(result.skipped.reason, 'no_candidate_matched')
        assert.equal(countSuggestionRows(), 0)
    })

    test('默认收藏夹不能作为 Agent 目标', async () => {
        const defaultFolderId = seedFolder({ sourceFolderId: '0', title: '默认收藏夹', attr: 0 })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '任意' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () =>
                JSON.stringify({
                    outcome: 'folder',
                    candidates: [{ folderId: defaultFolderId, reason: '不应采纳', evidenceTags: [] }]
                })
        })

        assert.equal(result.skipped.reason, 'no_candidate_matched')
    })

    test('stay 映射为 already_in_folder', async () => {
        seedFolder({ sourceFolderId: '888', title: '甲' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () => JSON.stringify({ outcome: 'stay', candidates: [] })
        })

        assert.equal(result.skipped.reason, 'already_in_folder')
    })

    test('空 LLM JSON 返回 invalid_classify_response', async () => {
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })
        seedFolder({ sourceFolderId: '888', title: '甲' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () => '{}'
        })

        assert.equal(result.error, 'invalid_classify_response')
        assert.equal(countSuggestionRows(), 0)
    })

    test('仅命中当前夹返回 already_in_folder', async () => {
        const currentFolderId = seedFolder({ sourceFolderId: '100', title: '当前夹' })
        seedFolder({ sourceFolderId: '200', title: '其他' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '视频' })

        const result = await suggestItemTarget({
            itemId,
            payload: { contextContainerId: currentFolderId, contextType: 'folder' },
            completeChatJson: async () =>
                JSON.stringify({
                    outcome: 'folder',
                    candidates: [{ folderId: currentFolderId, reason: '留在当前', evidenceTags: [] }]
                })
        })

        assert.equal(result.skipped.reason, 'already_in_folder')
        assert.equal(countSuggestionRows(), 0)
    })

    test('limit 超过 3 只落库 3 条', async () => {
        const folders = ['a', 'b', 'c', 'd'].map((key, index) =>
            seedFolder({ sourceFolderId: String(index + 1), title: key })
        )
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })

        const result = await suggestItemTarget({
            itemId,
            payload: { limit: 4 },
            completeChatJson: async () =>
                JSON.stringify({
                    outcome: 'folder',
                    candidates: folders.map((folderId, index) => ({
                        folderId,
                        reason: `r${index}`,
                        evidenceTags: []
                    }))
                })
        })

        assert.equal(result.candidates.length, 3)
        assert.equal(countSuggestionRows(), 3)
    })

    test('invalid_draft_response 映射为 invalid_classify_response', async () => {
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'x' })
        seedFolder({ sourceFolderId: '888', title: '甲' })

        const result = await suggestItemTarget({
            itemId,
            payload: {},
            completeChatJson: async () => {
                const error = new Error('empty_llm_response')
                error.code = 'invalid_draft_response'
                throw error
            }
        })

        assert.equal(result.error, 'invalid_classify_response')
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

function seedKeyFolderWithProfile({ sourceFolderId, title, includeTopics = '', excludeTopics = '' }) {
    const folderId = seedFolder({ sourceFolderId, title })
    const database = getDatabase()

    database.prepare(`
        INSERT INTO ${TABLES.keyFolders} (folder_id, marked_at, created_at, updated_at) VALUES (?, ?, ?, ?)
    `).run(folderId, NOW, NOW, NOW)

    database.prepare(`
        INSERT INTO ${TABLES.folderProfiles} (folder_id, include_topics, exclude_topics, purpose, completed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(folderId, includeTopics, excludeTopics, '测试', NOW, NOW, NOW)

    return folderId
}

function insertItem({ sourceVideoId, title, intro = '' }) {
    const itemId = `item_${sourceVideoId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (id, source_video_id, title, intro, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(itemId, sourceVideoId, title, intro, NOW, NOW)

    return itemId
}

function countSuggestionRows() {
    const row = getDatabase().prepare(`SELECT COUNT(*) AS count FROM ${TABLES.itemSuggestions}`).get()
    return Number(row.count) || 0
}