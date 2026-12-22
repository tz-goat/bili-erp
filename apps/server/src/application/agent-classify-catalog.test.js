import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { listAgentTargetFoldersForItem } from '../domain/agent-classify-policy.js'
import { loadAgentClassifyCatalog } from './agent-classify-catalog.js'

const MID = '39640918'
const NOW = '2026-11-10T02:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('loadAgentClassifyCatalog', () => {
    test('全夹目录含样本与关键夹词表', () => {
        const folderId = seedFolder({ sourceFolderId: '1', title: '吃吃吃' })
        seedKeyProfile(folderId, { includeTopics: '美食', excludeTopics: '游戏' })
        const itemId = insertItem({ sourceVideoId: 'BV1', title: '火锅' })
        linkItem(folderId, itemId)

        const catalog = loadAgentClassifyCatalog()
        const entry = catalog.find((row) => row.folderId === folderId)

        assert.equal(entry.folderTitle, '吃吃吃')
        assert.equal(entry.includeTopics, '美食')
        assert.deepEqual(entry.sampleTitles, ['火锅'])
    })

    test('排除默认夹与排除词', () => {
        seedFolder({ sourceFolderId: '0', title: '默认', attr: 0 })
        const gameFolder = seedFolder({ sourceFolderId: '2', title: '游戏' })
        seedKeyProfile(gameFolder, { excludeTopics: 'react' })
        const item = { id: 'item_x', title: 'React 入门', intro: '' }

        const catalog = loadAgentClassifyCatalog()
        const allowed = listAgentTargetFoldersForItem({ catalog, item })

        assert.equal(allowed.some((folder) => folder.attr === 0), false)
        assert.equal(allowed.some((folder) => folder.folderId === gameFolder), false)
    })

    test('attr 为 null 时仍可作为 Agent 目标', () => {
        const nullableFolderId = seedFolder({ sourceFolderId: '9', title: '未知属性', attr: null })
        seedFolder({ sourceFolderId: '0', title: '默认', attr: 0 })
        const item = { id: 'item_x', title: 'x', intro: '' }

        const catalog = loadAgentClassifyCatalog()
        const allowed = listAgentTargetFoldersForItem({ catalog, item })

        assert.ok(allowed.some((folder) => folder.folderId === nullableFolderId))
    })

    test('样本跳过已失效视频，保留更早的有效标题', () => {
        const folderId = seedFolder({ sourceFolderId: '3', title: '吃吃吃' })
        const deadId = insertItem({ sourceVideoId: 'dead', title: '已失效视频' })
        const liveId = insertItem({ sourceVideoId: 'live', title: '火锅' })
        linkItem(folderId, deadId, '2026-12-02T00:00:00.000Z')
        linkItem(folderId, liveId, '2026-12-01T00:00:00.000Z')

        const entry = loadAgentClassifyCatalog().find((row) => row.folderId === folderId)
        assert.deepEqual(entry.sampleTitles, ['火锅'])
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

function seedKeyProfile(folderId, { includeTopics = '', excludeTopics = '' }) {
    const database = getDatabase()
    database.prepare(`INSERT INTO ${TABLES.keyFolders} (folder_id, marked_at, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(
        folderId,
        NOW,
        NOW,
        NOW
    )
    database.prepare(`
        INSERT INTO ${TABLES.folderProfiles} (folder_id, include_topics, exclude_topics, purpose, completed_at, created_at, updated_at)
        VALUES (?, ?, ?, '', ?, ?, ?)
    `).run(folderId, includeTopics, excludeTopics, NOW, NOW, NOW)
}

function insertItem({ sourceVideoId, title }) {
    const itemId = `item_${sourceVideoId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (id, source_video_id, title, intro, created_at, updated_at)
        VALUES (?, ?, ?, '', ?, ?)
    `).run(itemId, sourceVideoId, title, NOW, NOW)

    return itemId
}

function linkItem(folderId, itemId, favTime = NOW) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (folder_id, item_id, source_fav_time, is_active, created_at, updated_at)
        VALUES (?, ?, ?, 1, ?, ?)
    `).run(folderId, itemId, favTime, NOW, NOW)
}