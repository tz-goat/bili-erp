import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { getWorkspaceView } from './get-workspace-view.js'
import { getWorkspaceSidebar } from './get-workspace-sidebar.js'

const MID = '39640918'
const NOW = '2026-12-25T12:00:00.000Z'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

test('失效收藏夹不出现在左栏且容器 view 返回 null', async () => {
    const activeId = 'folder_111'
    const goneId = 'folder_222'

    for (const [id, sourceId, title, active] of [
        [activeId, '111', '有效夹', 1],
        [goneId, '222', '失效夹', 0]
    ]) {
        getDatabase().prepare(`
            INSERT INTO ${TABLES.sourceFolders} (
                id, source_mid, source_folder_id, title, media_count, sort_order,
                is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)
        `).run(id, MID, sourceId, title, active, NOW, NOW)
    }

    const sidebar = await getWorkspaceSidebar({ mid: MID })
    const folderIds = sidebar.sections
        .flatMap((section) => section.items)
        .filter((item) => item.type === 'folder')
        .map((item) => item.id)

    assert.deepEqual(folderIds, [activeId])
    assert.equal(await getWorkspaceView({ containerId: goneId, mid: MID }), null)
})