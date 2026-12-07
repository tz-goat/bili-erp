import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'

import { BiliAuthRequiredError } from '../adapters/bili/auth-lock.js'
import { TABLES } from '../adapters/db/schema.js'

const databasePath = path.join(os.tmpdir(), `pl-dashboard-sync-test-${crypto.randomUUID()}.sqlite`)
process.env.SQLITE_DATABASE_PATH = databasePath

const { getDatabase, migrateDatabase } = await import('../adapters/db/sqlite.js')
const {
    cancelSyncIntent,
    createRenameFolderIntent,
    listSyncIntents,
    rebaseConflictRenameIntent,
    retrySyncIntent,
    runPendingSyncIntents
} = await import('./sync-executor.js')

const MID = '39640918'
const NOW = '2026-12-04T02:00:00.000Z'
const FOLDER_ID = 'folder_888'
const SOURCE_FOLDER_ID = '888'
const ORIGINAL_TITLE = '旧标题'
const NEW_TITLE = '新标题'

/** 不真实等待退避，同时记录被调用的次数。 */
const noSleep = () => {
    noSleep.calls += 1
    return Promise.resolve()
}
noSleep.calls = 0

/** 最小写入桩：info 决定读到的远端状态，editFolder 决定写入结果。 */
function makeWriter({ info, editFolder }) {
    return {
        fetchFolderInfo: async () => (typeof info === 'function' ? info() : info),
        editFolder: editFolder ?? (async () => ({}))
    }
}

before(() => {
    migrateDatabase()
})

beforeEach(() => {
    const database = getDatabase()
    database.prepare(`DELETE FROM ${TABLES.syncAttempts}`).run()
    database.prepare(`DELETE FROM ${TABLES.syncIntents}`).run()
    database.prepare(`DELETE FROM ${TABLES.sourceFolderItems}`).run()
    database.prepare(`UPDATE ${TABLES.sourceFolders} SET latest_import_run_id = NULL`).run()
    database.prepare(`DELETE FROM ${TABLES.importRuns}`).run()
    database.prepare(`DELETE FROM ${TABLES.sourceFolders}`).run()
    database.prepare(`DELETE FROM ${TABLES.sourceItems}`).run()

    database.prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES ($id, $mid, $sourceFolderId, $title, 0, 0, $now, $now)
    `).run({ id: FOLDER_ID, mid: MID, sourceFolderId: SOURCE_FOLDER_ID, title: ORIGINAL_TITLE, now: NOW })

    noSleep.calls = 0
})

after(() => {
    getDatabase().close()
    for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${databasePath}${suffix}`, { force: true })
    }
})

describe('createRenameFolderIntent', () => {
    test('同一收藏夹重复提交时复用已有 pending 意图', () => {
        const first = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        const second = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: '又一个名字' } })

        assert.equal(first.created, true)
        assert.equal(second.created, false)
        assert.equal(second.intentId, first.intentId)
        assert.equal(countIntents(), 1)
    })

    test('标题未变且未指定其它字段时拒绝入队', () => {
        const result = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: ORIGINAL_TITLE } })

        assert.equal(result.error, 'nothing_to_change')
        assert.equal(countIntents(), 0)
    })
})

describe('runPendingSyncIntents', () => {
    test('正常改名：写入成功后 intent 置 succeeded，并回写 source_folders.title', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        const calls = []
        const writer = makeWriter({
            info: { title: ORIGINAL_TITLE, intro: '说明文字', attr: 0 },
            editFolder: async (args) => {
                calls.push(args)
                return {}
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.succeeded, 1)
        assert.equal(calls.length, 1)
        assert.equal(calls[0].title, NEW_TITLE)
        assert.equal(calls[0].intro, '说明文字', '未指定 intro 时沿用远端当前值，避免被清空')
        assert.equal(calls[0].privacy, undefined, '未指定 privacy 时不下发该字段')

        assert.equal(readIntent().status, 'succeeded')
        assert.equal(readIntent().resolution, 'applied')
        assert.equal(readFolderTitle(), NEW_TITLE)
    })

    test('远端已是目标标题时判 already_at_target，且不发起写入', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        let writeCount = 0
        const writer = makeWriter({
            info: { title: NEW_TITLE, intro: '' },
            editFolder: async () => {
                writeCount += 1
                return {}
            }
        })

        await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(writeCount, 0)
        assert.equal(readIntent().status, 'succeeded')
        assert.equal(readIntent().resolution, 'already_at_target')
    })

    test('远端标题与基线不一致时判 conflict，停手且不写入', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        let writeCount = 0
        const writer = makeWriter({
            info: { title: '别人改过的名字', intro: '' },
            editFolder: async () => {
                writeCount += 1
                return {}
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.conflict, 1)
        assert.equal(summary.stopped, true)
        assert.equal(writeCount, 0)
        assert.equal(readIntent().status, 'conflict')
        assert.equal(readFolderTitle(), ORIGINAL_TITLE, '冲突时本地不回写')

        const attempt = getDatabase().prepare(`
            SELECT error_code, error_message FROM ${TABLES.syncAttempts} LIMIT 1
        `).get()
        assert.equal(attempt.error_code, 'baseline_mismatch')
        assert.match(attempt.error_message, /别人改过的名字/, '冲突原因需可读，供 UI 展示')
    })

    test('命中 412 限流：置 failed，不重试，并中止本轮', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        let fetchCount = 0
        const writer = makeWriter({
            info: async () => {
                fetchCount += 1
                throw new Error('upstream http 412')
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.failed, 1)
        assert.equal(summary.stopReason, 'upstream_throttled')
        assert.equal(fetchCount, 1)
        assert.equal(readIntent().status, 'failed')
    })

    test('登录失效（BiliAuthRequiredError）：置 failed 并中止，不重试', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        const writer = makeWriter({
            info: async () => {
                throw new BiliAuthRequiredError('账号未登录')
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.stopReason, 'bili_auth_required')
        assert.equal(readIntent().status, 'failed')
    })

    test('网络抖动后重试成功，attempt_count 与 sync_attempts 行数一致', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        let fetchCount = 0
        const writer = makeWriter({
            info: async () => {
                fetchCount += 1
                if (fetchCount === 1) {
                    throw new Error('fetch failed')
                }
                return { title: ORIGINAL_TITLE, intro: '' }
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.succeeded, 1)
        assert.equal(noSleep.calls, 1)
        assert.equal(readIntent().attempt_count, 2)
        assert.equal(countAttempts(), 2)
    })

    test('同一时刻第二次触发返回 sync_run_already_running', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        let release
        const gate = new Promise((resolve) => { release = resolve })
        const writer = makeWriter({
            info: async () => {
                await gate
                return { title: ORIGINAL_TITLE, intro: '' }
            }
        })

        const firstRun = runPendingSyncIntents({ writer, sleepFn: noSleep })
        const secondRun = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(secondRun.error, 'sync_run_already_running')

        release()
        const firstSummary = await firstRun
        assert.equal(firstSummary.succeeded, 1)
    })

    test('存在运行中的导入时拒绝触发', async () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        getDatabase().prepare(`
            INSERT INTO ${TABLES.importRuns} (id, source_mid, status, started_at)
            VALUES ('run_busy', $mid, 'running', $now)
        `).run({ mid: MID, now: NOW })

        const result = await runPendingSyncIntents({ writer: makeWriter({ info: {} }), sleepFn: noSleep })

        assert.equal(result.error, 'import_running')
        assert.equal(readIntent().status, 'pending')
    })

    test('失败后剩余 pending 保持原样，等待下一次显式触发', async () => {
        const secondFolderId = 'folder_999'
        getDatabase().prepare(`
            INSERT INTO ${TABLES.sourceFolders} (
                id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
            ) VALUES ($id, $mid, '999', '另一夹', 0, 1, $now, $now)
        `).run({ id: secondFolderId, mid: MID, now: NOW })

        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        createRenameFolderIntent({ folderId: secondFolderId, input: { title: '另一夹新名' } })

        const writer = makeWriter({
            info: async () => {
                throw new Error('upstream http 412')
            }
        })

        await runPendingSyncIntents({ writer, sleepFn: noSleep })

        const statuses = getDatabase().prepare(`
            SELECT status FROM ${TABLES.syncIntents} ORDER BY created_at ASC, id ASC
        `).all().map((row) => row.status)

        assert.deepEqual(statuses, ['failed', 'pending'])
    })

    test('retry 只允许 failed 回到 pending；cancel 只允许 pending', async () => {
        const { intentId } = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })

        assert.equal(retrySyncIntent(intentId).error, 'sync_intent_not_actionable')
        assert.equal(cancelSyncIntent(intentId).ok, true)
        assert.equal(readIntent().status, 'cancelled')
    })
})

describe('listSyncIntents / rebaseConflictRenameIntent', () => {
    test('列表返回可读 DTO，并可按 status 过滤', () => {
        createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        const items = listSyncIntents()
        assert.equal(items.length, 1)
        assert.equal(items[0].opType, 'rename_folder')
        assert.equal(items[0].folderId, FOLDER_ID)
        assert.equal(items[0].folderTitle, ORIGINAL_TITLE)
        assert.equal(items[0].currentFolderTitle, ORIGINAL_TITLE)
        assert.equal(items[0].targetTitle, NEW_TITLE)
        assert.equal(items[0].baselineTitle, ORIGINAL_TITLE)

        assert.equal(listSyncIntents({ status: 'conflict' }).length, 0)
        assert.equal(listSyncIntents({ status: 'pending' }).length, 1)
    })

    test('冲突可 rebase：取消旧 intent、刷新后以原目标重建 pending', async () => {
        const { intentId } = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        await runPendingSyncIntents({
            writer: makeWriter({ info: { title: '别人改过的名字', intro: '', attr: 0 } }),
            sleepFn: noSleep
        })
        assert.equal(readIntent().status, 'conflict')

        const remoteTitle = '别人改过的名字'
        const result = await rebaseConflictRenameIntent({
            intentId,
            refreshFolder: async () => {
                getDatabase().prepare(`
                    UPDATE ${TABLES.sourceFolders} SET title = ? WHERE id = ?
                `).run(remoteTitle, FOLDER_ID)
                return { outcome: 'ok', folderId: FOLDER_ID }
            }
        })

        assert.equal(result.ok, true)
        assert.equal(result.cancelledIntentId, intentId)
        assert.equal(result.remoteTitle, remoteTitle)
        assert.ok(result.newIntentId)

        const rows = getDatabase().prepare(`
            SELECT id, status FROM ${TABLES.syncIntents} ORDER BY created_at ASC
        `).all()
        assert.equal(rows.length, 2)
        assert.equal(rows[0].status, 'cancelled')
        assert.equal(rows[1].status, 'pending')
        assert.equal(rows[1].id, result.newIntentId)
        assert.equal(readFolderTitle(), remoteTitle)

        const pending = listSyncIntents({ status: 'pending' })[0]
        assert.equal(pending.targetTitle, NEW_TITLE)
        assert.equal(pending.baselineTitle, remoteTitle)
    })

    test('非 conflict 不可 rebase；刷新失败时已取消且不建新意图', async () => {
        const { intentId } = createRenameFolderIntent({ folderId: FOLDER_ID, input: { title: NEW_TITLE } })
        assert.equal((await rebaseConflictRenameIntent({ intentId })).error, 'sync_intent_not_actionable')

        await runPendingSyncIntents({
            writer: makeWriter({ info: { title: '外部名', intro: '', attr: 0 } }),
            sleepFn: noSleep
        })

        const conflictId = readIntent().id
        const failed = await rebaseConflictRenameIntent({
            intentId: conflictId,
            refreshFolder: async () => ({ outcome: 'failed', errorMessage: 'network down' })
        })

        assert.equal(failed.error, 'rebase_refresh_failed')
        assert.equal(failed.cancelledIntentId, conflictId)
        assert.equal(countIntents(), 1)
        assert.equal(readIntent().status, 'cancelled')
    })
})

function readIntent() {
    return getDatabase().prepare(`SELECT * FROM ${TABLES.syncIntents} LIMIT 1`).get()
}

function readFolderTitle() {
    return getDatabase().prepare(`SELECT title FROM ${TABLES.sourceFolders} WHERE id = ?`).get(FOLDER_ID).title
}

function countIntents() {
    return getDatabase().prepare(`SELECT COUNT(*) AS total FROM ${TABLES.syncIntents}`).get().total
}

function countAttempts() {
    return getDatabase().prepare(`SELECT COUNT(*) AS total FROM ${TABLES.syncAttempts}`).get().total
}
