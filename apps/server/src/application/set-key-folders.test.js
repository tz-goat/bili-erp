import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { KEY_FOLDERS_REQUIRED } from '../domain/key-folders.js'
import { setKeyFolders } from './set-key-folders.js'

const MID = '39640918'
const NOW = '2026-11-20T02:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('setKeyFolders', () => {
    test('失效收藏夹不能勾选为关键收藏夹', async () => {
        const folderId = insertFolder('999', '已删夹')
        getDatabase().prepare(`
            UPDATE ${TABLES.sourceFolders} SET is_active = 0 WHERE id = ?
        `).run(folderId)

        const activeId = insertFolder('888', '仍有效')
        const result = await setKeyFolders({ folderIds: [folderId, activeId], mid: MID })

        assert.ok(result.error)
        assert.equal(getDatabase().prepare(`SELECT COUNT(*) AS n FROM ${TABLES.keyFolders}`).get().n, 0)
    })

    test('空数组拒绝且不改已有关键标记', async () => {
        const folderId = insertFolder('888', '前端工程')
        getDatabase().prepare(`
            INSERT INTO ${TABLES.keyFolders} (folder_id, marked_at, created_at, updated_at)
            VALUES (?, ?, ?, ?)
        `).run(folderId, NOW, NOW, NOW)

        const result = await setKeyFolders({ folderIds: [], mid: MID })

        assert.equal(result.error, KEY_FOLDERS_REQUIRED)
        const row = getDatabase().prepare(`SELECT folder_id FROM ${TABLES.keyFolders} WHERE folder_id = ?`).get(folderId)
        assert.equal(row.folder_id, folderId)
    })
})

function insertFolder(sourceFolderId, title) {
    const folderId = `folder_${sourceFolderId}`
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `).run(folderId, MID, sourceFolderId, title, NOW, NOW)
    return folderId
}