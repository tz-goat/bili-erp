import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'

import { TABLES } from '../adapters/db/schema.js'
import { FOLDER_REFRESH_OUTCOME } from '../domain/folder-refresh.js'

const databasePath = path.join(os.tmpdir(), `pl-dashboard-refresh-test-${crypto.randomUUID()}.sqlite`)
process.env.SQLITE_DATABASE_PATH = databasePath

const { getDatabase, migrateDatabase } = await import('../adapters/db/sqlite.js')
const { refreshSingleFolder } = await import('./import-all.js')

const MID = '39640918'
const NOW = '2026-12-04T02:00:00.000Z'
const SOURCE_FOLDER_ID = '888'
const FOLDER_ID = `folder_${SOURCE_FOLDER_ID}`
const ORIGINAL_TITLE = '测试夹'
const ITEM_ID_OLD = 'item_old'
const ITEM_ID_NEW = 'item_12345'

let fetchFolderMedias = async () => []
let fetchFolderInfo = async () => remoteInfo(ORIGINAL_TITLE)

/** 远端元数据桩：默认与本地标题一致。 */
function remoteInfo(title) {
    return { id: Number(SOURCE_FOLDER_ID), title, intro: '', attr: 0, media_count: 0 }
}

before(() => {
    migrateDatabase()
})

beforeEach(() => {
    const database = getDatabase()
    database.prepare(`DELETE FROM ${TABLES.sourceFolderItems}`).run()
    database.prepare(`UPDATE ${TABLES.sourceFolders} SET latest_import_run_id = NULL`).run()
    database.prepare(`DELETE FROM ${TABLES.importRuns}`).run()
    database.prepare(`DELETE FROM ${TABLES.sourceFolders}`).run()
    database.prepare(`DELETE FROM ${TABLES.sourceItems}`).run()
    fetchFolderMedias = async () => []
    fetchFolderInfo = async () => remoteInfo(ORIGINAL_TITLE)
})

after(() => {
    getDatabase().close()
    for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${databasePath}${suffix}`, { force: true })
    }
})

describe('refreshSingleFolder', () => {
    test('空夹返回 ok_empty 并对未出现在本轮的归属做软失效', async () => {
        insertFolder()
        insertStaleMembership()

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => [],
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.okEmpty)
        assert.equal(result.itemCount, 0)
        assert.equal(countActiveMemberships(), 0)
    })

    test('拉取成功会写入新归属并软失效旧归属', async () => {
        insertFolder()
        insertStaleMembership()
        fetchFolderMedias = async () => [{
            id: 12345,
            bvid: 'BVTEST',
            title: '新视频',
            intro: '',
            duration: 120,
            upper: { mid: 1, name: 'up' },
            pubtime: 1_700_000_000,
            fav_time: 1_700_000_100
        }]

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias,
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.ok)
        assert.equal(result.itemCount, 1)

        const activeRows = getDatabase().prepare(`
            SELECT item_id, is_active
            FROM ${TABLES.sourceFolderItems}
            WHERE folder_id = ?
            ORDER BY item_id
        `).all(FOLDER_ID)

        assert.equal(activeRows.length, 2)
        assert.equal(activeRows.filter((row) => row.is_active === 1).length, 1)
        assert.equal(activeRows.find((row) => row.is_active === 1)?.item_id, ITEM_ID_NEW)
    })

    test('远端改名后刷新会把新标题写入本地（不能复用旧快照）', async () => {
        insertFolder()
        fetchFolderInfo = async () => remoteInfo('外部改名')

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => [],
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.okEmpty)
        assert.equal(readFolderTitle(), '外部改名')
    })

    test('拉取元数据失败时判 failed，且不做软失效', async () => {
        insertFolder()
        insertStaleMembership()
        fetchFolderInfo = async () => {
            throw new Error('network down')
        }

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => {
                throw new Error('should not be called')
            },
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.failed)
        assert.equal(countActiveMemberships(), 1)
        assert.equal(readFolderTitle(), ORIGINAL_TITLE)
    })

    test('拉取收藏项失败不软失效', async () => {
        insertFolder()
        insertStaleMembership()

        const result = await refreshSingleFolder({
            mid: MID,
            folderId: FOLDER_ID,
            fetchFolderMedias: async () => {
                throw new Error('network down')
            },
            fetchFolderInfo
        })

        assert.equal(result.outcome, FOLDER_REFRESH_OUTCOME.failed)
        assert.equal(countActiveMemberships(), 1)
    })
})

function insertFolder() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `).run(FOLDER_ID, MID, SOURCE_FOLDER_ID, ORIGINAL_TITLE, NOW, NOW)
}

function insertStaleMembership() {
    getDatabase().prepare(`
        INSERT INTO ${TABLES.importRuns} (id, source_mid, status, started_at)
        VALUES ('run_old', ?, 'completed', ?)
    `).run(MID, NOW)

    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, duration_seconds, created_at, updated_at
        ) VALUES (?, '99999', 'BVOLD', '旧视频', 60, ?, ?)
    `).run(ITEM_ID_OLD, NOW, NOW)

    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            id, folder_id, item_id, last_seen_import_run_id, is_active, created_at, updated_at
        ) VALUES ('rel_old', ?, ?, 'run_old', 1, ?, ?)
    `).run(FOLDER_ID, ITEM_ID_OLD, NOW, NOW)
}

function countActiveMemberships() {
    return getDatabase().prepare(`
        SELECT COUNT(*) AS total
        FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = ? AND is_active = 1
    `).get(FOLDER_ID).total
}

function readFolderTitle() {
    return getDatabase().prepare(`SELECT title FROM ${TABLES.sourceFolders} WHERE id = ?`).get(FOLDER_ID).title
}
