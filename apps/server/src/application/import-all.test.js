import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { IMPORT_SCOPE } from '../domain/import.js'
import { getWorkspaceSidebar } from './get-workspace-sidebar.js'
import { getImportRun, startImport } from './import-all.js'

const MID = '39640918'
const KEEP = { id: 111, fid: 1, title: '保留夹', media_count: 1, attr: 0 }
const GONE = { id: 222, fid: 2, title: '已删夹', media_count: 1, attr: 0 }

const remote = {
    folders: [KEEP, GONE],
    itemsByFolder: new Map()
}

function folderMedias(mediaId) {
    return remote.itemsByFolder.get(String(mediaId)) ?? []
}

beforeEach(() => {
    bootstrapMemoryDatabase()
    remote.folders = [KEEP, GONE]
    remote.itemsByFolder = new Map([
        ['111', []],
        ['222', []]
    ])
})

after(() => {
    teardownMemoryDatabase()
})

describe('import-all folder soft inactive', () => {
    test('全量导入第二轮少夹时软失效并从左栏消失', async () => {
        await runImport({ scope: IMPORT_SCOPE.folders })
        assert.ok((await sidebarFolderIds()).includes('folder_222'))

        remote.folders = [KEEP]
        await runImport({ scope: IMPORT_SCOPE.folders })

        const goneRow = getDatabase().prepare(`
            SELECT is_active, latest_import_run_id
            FROM ${TABLES.sourceFolders}
            WHERE id = 'folder_222'
        `).get()

        assert.equal(goneRow.is_active, 0)
        assert.equal((await sidebarFolderIds()).includes('folder_222'), false)
    })

    test('失效夹再次出现在 list-all 时会复活', async () => {
        await runImport({ scope: IMPORT_SCOPE.folders })
        remote.folders = [KEEP]
        await runImport({ scope: IMPORT_SCOPE.folders })

        remote.folders = [KEEP, GONE]
        await runImport({ scope: IMPORT_SCOPE.folders })

        const revived = getDatabase().prepare(`
            SELECT is_active FROM ${TABLES.sourceFolders} WHERE id = 'folder_222'
        `).get()

        assert.equal(revived.is_active, 1)
        assert.ok((await sidebarFolderIds()).includes('folder_222'))
    })

    test('仅导入稍后再看不软失效收藏夹', async () => {
        await runImport({ scope: IMPORT_SCOPE.folders })
        remote.folders = [KEEP]
        await runImport({ scope: IMPORT_SCOPE.watchLater })

        const goneRow = getDatabase().prepare(`
            SELECT is_active FROM ${TABLES.sourceFolders} WHERE id = 'folder_222'
        `).get()

        assert.equal(goneRow.is_active, 1)
    })
})

async function runImport({ scope }) {
    const started = await startImport({
        mid: MID,
        scope,
        fetchCreatedFolders: async () => remote.folders,
        fetchFolderMedias: async (mediaId) => folderMedias(mediaId),
        fetchWatchLaterList: async () => ({ count: 0, list: [] })
    })

    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
        const run = await getImportRun(started.runId)
        if (run?.status === 'completed' || run?.status === 'failed') {
            assert.equal(run.status, 'completed', run.errorMessage || 'import failed')
            return run
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
    }

    throw new Error('import timed out')
}

async function sidebarFolderIds() {
    const sidebar = await getWorkspaceSidebar({ mid: MID })
    return sidebar.sections
        .flatMap((section) => section.items)
        .filter((item) => item.type === 'folder')
        .map((item) => item.id)
}