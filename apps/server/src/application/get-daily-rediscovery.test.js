import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { getDailyRediscovery } from './get-daily-rediscovery.js'

const MID = '39640918'
const DAY = '2027-01-01'
const OLD = '2025-01-02T08:00:00.000Z'
const RECENT = '2026-12-01T08:00:00.000Z'
const NOW = '2027-01-01T08:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('getDailyRediscovery', () => {
    test('同日重复请求保持稳定', async () => {
        seedEligiblePool()
        const first = await getDailyRediscovery({ dayKey: DAY })
        const second = await getDailyRediscovery({ dayKey: DAY })
        assert.deepEqual(second.items.map((item) => item.id), first.items.map((item) => item.id))
    })

    test('失效项移除且不补抽', async () => {
        const folder = seedFolder({ sourceFolderId: '31', title: '旧夹' })
        const keep = insertItem({ sourceVideoId: 'BVkeep', title: '保留' })
        const drop = insertItem({ sourceVideoId: 'BVdrop', title: '移除' })
        linkItem(folder, keep, OLD)
        linkItem(folder, drop, OLD)

        getDatabase().prepare(`
            INSERT INTO ${TABLES.exploreDailySnapshots} (source_mid, day_key, item_ids_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(MID, DAY, JSON.stringify([keep, drop]), NOW, NOW)

        deactivateMembership(folder, drop)

        const view = await getDailyRediscovery({ dayKey: DAY })
        assert.deepEqual(view.items.map((item) => item.id), [keep])
    })
})

function seedEligiblePool() {
    for (let index = 1; index <= 6; index += 1) {
        const folder = seedFolder({ sourceFolderId: String(40 + index), title: `夹${index}` })
        const item = insertItem({ sourceVideoId: `BVold${index}`, title: `旧视频${index}` })
        linkItem(folder, item, OLD)
    }

    const recentFolder = seedFolder({ sourceFolderId: '99', title: '新夹' })
    const recent = insertItem({ sourceVideoId: 'BVnew', title: '新近' })
    linkItem(recentFolder, recent, RECENT)
}

function seedFolder({ sourceFolderId, title }) {
    const folderId = `folder_${sourceFolderId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, attr, media_count, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)
    `).run(folderId, MID, sourceFolderId, title, NOW, NOW)
    return folderId
}

function insertItem({ sourceVideoId, title }) {
    const itemId = `item_${sourceVideoId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, intro, upper_name, duration_seconds, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', 'up', 100, ?, ?)
    `).run(itemId, sourceVideoId, sourceVideoId, title, NOW, NOW)
    return itemId
}

function linkItem(folderId, itemId, favTime) {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            folder_id, item_id, source_fav_time, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, 1, ?, ?)
    `).run(folderId, itemId, favTime, NOW, NOW)
}

function deactivateMembership(folderId, itemId) {
    getDatabase().prepare(`
        UPDATE ${TABLES.sourceFolderItems}
        SET is_active = 0, updated_at = ?
        WHERE folder_id = ? AND item_id = ?
    `).run(NOW, folderId, itemId)
}