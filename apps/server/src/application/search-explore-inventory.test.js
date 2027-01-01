import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { WATCH_LATER_STATUS } from '../domain/watch-later.js'
import { searchExploreInventory } from './search-explore-inventory.js'

const MID = '39640918'
const NOW = '2027-01-01T10:00:00.000Z'
const OLD = '2025-06-01T10:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('searchExploreInventory', () => {
    test('无关键词且无筛选时返回 missing_criteria', async () => {
        seedFolder({ sourceFolderId: '1', title: '默认' })
        const result = await searchExploreInventory({})
        assert.equal(result.error, 'missing_criteria')
    })

    test('完整 BV 搜索时计数查询不绑定排序参数', async () => {
        const folder = seedFolder({ sourceFolderId: '20', title: 'BV夹' })
        const match = insertItem({ sourceVideoId: '9001', sourceBvid: 'BV1xx411c7mD', title: '目标', upperName: 'up' })
        const noise = insertItem({ sourceVideoId: '9002', sourceBvid: 'BVother', title: '噪声', upperName: 'up' })
        linkItem(folder, match)
        linkItem(folder, noise)

        const result = await searchExploreInventory({ q: 'BV1xx411c7mD', page: 1, pageSize: 10 })

        assert.equal(result.pagination.total, 1)
        assert.equal(result.items[0].id, match)
    })

    test('跨夹去重且空格分词跨字段 AND', async () => {
        const shenzhen = seedFolder({ sourceFolderId: '11', title: '深圳漫游' })
        const other = seedFolder({ sourceFolderId: '12', title: '其他' })
        const item = insertItem({ sourceVideoId: 'BVpark', title: '周末公园散步', upperName: 'up' })
        linkItem(shenzhen, item)
        linkItem(other, item)

        const miss = insertItem({ sourceVideoId: 'BVmiss', title: '只有深圳', upperName: 'up' })
        linkItem(other, miss)

        const result = await searchExploreInventory({ q: '深圳 公园' })

        assert.equal(result.pagination.total, 1)
        assert.equal(result.items[0].id, item)
        assert.equal(result.items[0].sources.length, 2)
    })

    test('稍后再看筛选只返回待处理池', async () => {
        const folder = seedFolder({ sourceFolderId: '20', title: '夹' })
        const pendingItem = insertItem({ sourceVideoId: 'BVwl1', title: '待看' })
        const doneItem = insertItem({ sourceVideoId: 'BVwl2', title: '已处理' })
        linkItem(folder, pendingItem)
        linkItem(folder, doneItem)
        linkWatchLater(pendingItem, OLD)
        linkWatchLater(doneItem, OLD)
        setWatchLaterStatus(doneItem, WATCH_LATER_STATUS.deferred)

        const result = await searchExploreInventory({ watchLater: true, upper: 'up' })

        assert.equal(result.pagination.total, 1)
        assert.equal(result.items[0].id, pendingItem)
        assert.ok(result.items[0].sources.some((source) => source.type === 'watch_later'))
    })

    test('排除专用夹归属后仍保留其他来源', async () => {
        const dedicated = seedFolder({ sourceFolderId: '999', title: '今日放映' })
        const normal = seedFolder({ sourceFolderId: '21', title: '普通' })
        const item = insertItem({ sourceVideoId: 'BVded', title: '共享视频' })
        linkItem(dedicated, item)
        linkItem(normal, item)

        const result = await searchExploreInventory({
            q: '共享',
            excludeSourceFolderIds: '999'
        })

        assert.equal(result.pagination.total, 1)
        assert.equal(result.items[0].sources.length, 1)
        assert.equal(result.items[0].sources[0].folderTitle, '普通')
    })
})

function seedFolder({ sourceFolderId, title }) {
    const folderId = `folder_${sourceFolderId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, attr, media_count, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)
    `).run(folderId, MID, sourceFolderId, title, NOW, NOW)
    return folderId
}

function insertItem({ sourceVideoId, sourceBvid, title, upperName = 'up', intro = '' }) {
    const itemId = `item_${sourceVideoId}`
    const bvid = sourceBvid ?? sourceVideoId
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, intro, upper_name, duration_seconds, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 120, ?, ?)
    `).run(itemId, sourceVideoId, bvid, title, intro, upperName, NOW, NOW)
    return itemId
}

function linkItem(folderId, itemId, favTime = NOW) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            folder_id, item_id, source_fav_time, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, 1, ?, ?)
    `).run(folderId, itemId, favTime, NOW, NOW)
}

function linkWatchLater(itemId, addedAt = NOW) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceWatchLaterItems} (
            item_id, source_added_at, is_active, created_at, updated_at
        ) VALUES (?, ?, 1, ?, ?)
    `).run(itemId, addedAt, NOW, NOW)
}

function setWatchLaterStatus(itemId, status) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.watchLaterState} (item_id, status, processed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
    `).run(itemId, status, NOW, NOW, NOW)
}