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
// to-do: 视频匹配和收藏夹匹配的数据结构，现在就需要我来决定
// 1. 首先支持简单的文本匹配，现在是怎么设计的
// 2. 后续要提前支持好 Agent 匹配，那应当怎么设计数据结构
describe('suggestItemTarget', () => {
    test('命中关键词时按命中数排序候选，并把分组落库', async () => {
        // 这是被匹配的收藏夹
        const frontendFolderId = seedKeyFolderWithProfile({
            sourceFolderId: '888',
            title: '前端工程',
            includeTopics: '前端, 工程化'
        })
        const casualFolderId = seedKeyFolderWithProfile({ sourceFolderId: '999', title: '随手拍', includeTopics: '摄影' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端工程化实践：React 与 TypeScript', intro: 'vite 构建链路' })

        const result = await suggestItemTarget({
            itemId,
            payload: { contextContainerId: casualFolderId, contextType: 'folder' }
        })

        assert.equal(result.itemId, itemId)
        assert.equal(result.generatedBy, 'rules')
        assert.equal(result.skipped, null)
        assert.ok(result.suggestionGroupId, '生成候选时必须带回分组 id')
        assert.equal(result.candidates.length, 1)
        assert.deepEqual(result.candidates[0], {
            folderId: frontendFolderId,
            folderTitle: '前端工程',
            rank: 1,
            reason: '命中关键词：前端、工程化',
            evidenceTags: ['前端', '工程化']
        })

        // 返回的分组 id 必须和落库一致，界面「最新建议」靠它定位
        const rows = getDatabase().prepare(`
            SELECT suggestion_group_id, candidate_folder_id, rank, evidence_tags_json
            FROM ${TABLES.itemSuggestions}
        `).all()
        assert.equal(rows.length, 1)
        assert.equal(rows[0].suggestion_group_id, result.suggestionGroupId)
        assert.equal(rows[0].candidate_folder_id, frontendFolderId)
        assert.equal(rows[0].rank, 1)
        assert.deepEqual(JSON.parse(rows[0].evidence_tags_json), ['前端', '工程化'])
    })

    test('收藏项不存在时返回 item_not_found，且不落库', async () => {
        const result = await suggestItemTarget({ itemId: 'item_missing', payload: {} })

        assert.equal(result.suggestionGroupId, null)
        assert.deepEqual(result.candidates, [])
        assert.equal(result.skipped.reason, 'item_not_found')
        assert.equal(countSuggestionRows(), 0)
    })

    test('关键收藏夹都没填完成说明时返回 no_profile_completed', async () => {
        seedKeyFolderWithProfile({ sourceFolderId: '888', title: '前端工程', includeTopics: '前端', completed: false })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端工程化实践' })

        const result = await suggestItemTarget({ itemId, payload: {} })

        assert.equal(result.skipped.reason, 'no_profile_completed')
        assert.equal(countSuggestionRows(), 0)
    })

    test('说明里命中排除项时返回 no_candidate_matched', async () => {
        seedKeyFolderWithProfile({
            sourceFolderId: '888',
            title: '前端工程',
            includeTopics: '前端, react',
            excludeTopics: 'react'
        })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: 'React 工程化实践' })

        const result = await suggestItemTarget({ itemId, payload: {} })

        assert.equal(result.skipped.reason, 'no_candidate_matched')
        assert.equal(countSuggestionRows(), 0)
    })

    test('只有当前夹命中时返回 already_in_folder，且不落库', async () => {
        const frontendFolderId = seedKeyFolderWithProfile({
            sourceFolderId: '888',
            title: '前端工程',
            includeTopics: '前端'
        })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端工程化实践' })

        const result = await suggestItemTarget({
            itemId,
            payload: { contextContainerId: frontendFolderId, contextType: 'folder' }
        })

        assert.equal(result.skipped.reason, 'already_in_folder')
        assert.equal(result.skipped.message, '已在正确收藏夹，无需移动')
        assert.deepEqual(result.candidates, [])
        assert.equal(countSuggestionRows(), 0)
    })

    test('收藏夹上下文先丢掉当前夹再截断，候选仍能凑满 limit', async () => {
        const currentFolderId = seedKeyFolderWithProfile({ sourceFolderId: '1', title: '当前', includeTopics: '前端' })
        seedKeyFolderWithProfile({ sourceFolderId: '2', title: '甲', includeTopics: '前端' })
        seedKeyFolderWithProfile({ sourceFolderId: '3', title: '乙', includeTopics: '前端' })
        seedKeyFolderWithProfile({ sourceFolderId: '4', title: '丙', includeTopics: '前端' })
        seedKeyFolderWithProfile({ sourceFolderId: '5', title: '丁', includeTopics: '前端' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端' })

        const result = await suggestItemTarget({
            itemId,
            payload: { contextContainerId: currentFolderId, contextType: 'folder' }
        })

        assert.equal(result.skipped, null)
        assert.deepEqual(result.candidates.map((candidate) => candidate.folderId), ['folder_2', 'folder_3', 'folder_4'])
    })

    test('稍后再看上下文不排除传入的收藏夹', async () => {
        const frontendFolderId = seedKeyFolderWithProfile({
            sourceFolderId: '888',
            title: '前端工程',
            includeTopics: '前端'
        })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '前端工程化实践' })

        const result = await suggestItemTarget({
            itemId,
            payload: { contextContainerId: frontendFolderId, contextType: 'watch_later' }
        })

        assert.equal(result.skipped, null)
        assert.equal(result.candidates[0].folderId, frontendFolderId)
    })
})

function seedKeyFolderWithProfile({ sourceFolderId, title, includeTopics = '', excludeTopics = '', completed = true }) {
    const database = getDatabase()
    const folderId = `folder_${sourceFolderId}`

    database.prepare(`
        INSERT INTO ${TABLES.sourceFolders} (id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `).run(folderId, MID, sourceFolderId, title, NOW, NOW)

    database.prepare(`
        INSERT INTO ${TABLES.keyFolders} (folder_id, marked_at, created_at, updated_at) VALUES (?, ?, ?, ?)
    `).run(folderId, NOW, NOW, NOW)

    database.prepare(`
        INSERT INTO ${TABLES.folderProfiles} (folder_id, include_topics, exclude_topics, purpose, completed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(folderId, includeTopics, excludeTopics, '测试说明', completed ? NOW : null, NOW, NOW)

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
