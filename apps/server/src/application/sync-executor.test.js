import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { BiliAuthRequiredError } from '../adapters/bili/auth-lock.js'
import { BiliWriteError } from '../adapters/bili/fav-write.js'
import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import {
    cancelSyncIntent,
    createMoveIntent,
    createRemoveIntent,
    createRenameFolderIntent,
    MOVE_BOTH_MISSING_MESSAGE,
    createSyncIntent,
    listSyncIntents,
    rebaseConflictRenameIntent,
    retrySyncIntent,
    runPendingSyncIntents
} from './sync-executor.js'

const MID = '39640918'
const NOW = '2026-12-04T02:00:00.000Z'
const FOLDER_ID = 'folder_888'
const SOURCE_FOLDER_ID = '888'
const ORIGINAL_TITLE = '旧标题'
const NEW_TITLE = '新标题'
const TARGET_FOLDER_ID = 'folder_777'
const TARGET_SOURCE_FOLDER_ID = '777'
const TARGET_TITLE = '目标夹'
const ITEM_ID = 'item_12345'
const AVID = '12345'

/** 不真实等待退避，同时记录被调用的次数。 */
const noSleep = () => {
    noSleep.calls += 1
    return Promise.resolve()
}
noSleep.calls = 0

/** 最小写入桩：info 决定读到的远端状态，editFolder 决定写入结果。 */
function makeWriter({ info, editFolder, moveResource, removeResource, folderContainsAvid }) {
    return {
        fetchFolderInfo: async () => (typeof info === 'function' ? info() : info),
        editFolder: editFolder ?? (async () => ({})),
        moveResource: moveResource ?? (async () => ({})),
        removeResource: removeResource ?? (async () => ({})),
        folderContainsAvid: folderContainsAvid ?? (async () => false)
    }
}

function seedMoveFixture() {
    const database = getDatabase()
    database.prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES ($id, $mid, $sourceFolderId, $title, 0, 1, $now, $now)
    `).run({
        id: TARGET_FOLDER_ID,
        mid: MID,
        sourceFolderId: TARGET_SOURCE_FOLDER_ID,
        title: TARGET_TITLE,
        now: NOW
    })

    database.prepare(`
        INSERT INTO ${TABLES.sourceItems} (
            id, source_video_id, source_bvid, title, duration_seconds, created_at, updated_at
        ) VALUES ($id, $avid, 'BVTEST', '测试视频', 60, $now, $now)
    `).run({ id: ITEM_ID, avid: AVID, now: NOW })

    database.prepare(`
        INSERT INTO ${TABLES.sourceFolderItems} (
            id, folder_id, item_id, is_active, created_at, updated_at
        ) VALUES ($relationId, $folderId, $itemId, 1, $now, $now)
    `).run({
        relationId: `folder_item_${FOLDER_ID}_${ITEM_ID}`,
        folderId: FOLDER_ID,
        itemId: ITEM_ID,
        now: NOW
    })
}

beforeEach(() => {
    bootstrapMemoryDatabase()
    getDatabase().prepare(`
        INSERT INTO ${TABLES.sourceFolders} (
            id, source_mid, source_folder_id, title, media_count, sort_order, created_at, updated_at
        ) VALUES ($id, $mid, $sourceFolderId, $title, 0, 0, $now, $now)
    `).run({ id: FOLDER_ID, mid: MID, sourceFolderId: SOURCE_FOLDER_ID, title: ORIGINAL_TITLE, now: NOW })

    noSleep.calls = 0
})

after(() => {
    teardownMemoryDatabase()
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

describe('createMoveIntent / runPendingSyncIntents move', () => {
    test('同夹拒绝入队', () => {
        seedMoveFixture()
        const result = createMoveIntent({
            folderId: FOLDER_ID,
            targetFolderId: FOLDER_ID,
            itemId: ITEM_ID
        })

        assert.equal(result.error, 'same_folder')
        assert.equal(countIntents(), 0)
    })

    test('入队成功且幂等键去重', () => {
        seedMoveFixture()
        const first = createMoveIntent({
            folderId: FOLDER_ID,
            targetFolderId: TARGET_FOLDER_ID,
            itemId: ITEM_ID
        })
        const second = createMoveIntent({
            folderId: FOLDER_ID,
            targetFolderId: TARGET_FOLDER_ID,
            itemId: ITEM_ID
        })

        assert.equal(first.created, true)
        assert.equal(second.created, false)
        assert.equal(second.intentId, first.intentId)
    })

    test('move 成功：先确认仍在源夹，再写 B 站并更新本地归属', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        let probeCalls = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
            },
            folderContainsAvid: async (mediaId, avid) => {
                probeCalls += 1
                return avid === AVID && mediaId === SOURCE_FOLDER_ID
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.succeeded, 1)
        assert.equal(moveCalls, 1)
        assert.equal(probeCalls, 1, '仍在源夹时只探测源夹')
        assert.equal(readIntent().resolution, 'applied')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 0)
        assert.equal(isActiveMembership(TARGET_FOLDER_ID, ITEM_ID), 1)
        assert.ok(membershipFavTime(TARGET_FOLDER_ID, ITEM_ID), '目标夹应写入收藏时间以便默认排序可见')
    })

    test('执行前探测已在目标夹：already_at_target，不 POST', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
            },
            folderContainsAvid: async (mediaId, avid) => {
                if (mediaId === SOURCE_FOLDER_ID) {
                    return false
                }
                return avid === AVID && mediaId === TARGET_SOURCE_FOLDER_ID
            }
        })

        await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(moveCalls, 0)
        assert.equal(readIntent().status, 'succeeded')
        assert.equal(readIntent().resolution, 'already_at_target')
    })

    test('源夹与目标夹均无该视频：conflict，不 POST', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
            },
            folderContainsAvid: async () => false
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.conflict, 1)
        assert.equal(summary.stopReason, 'move_precondition_failed')
        assert.equal(moveCalls, 0)
        assert.equal(readIntent().status, 'conflict')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 1, '冲突不改本地')
        assert.equal(readLastErrorMessage(), MOVE_BOTH_MISSING_MESSAGE)
    })

    test('11010 后再探测两边都没有：conflict', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
                throw new BiliWriteError('content missing', { code: 11010 })
            },
            folderContainsAvid: async (mediaId, avid) => {
                if (moveCalls === 0 && mediaId === SOURCE_FOLDER_ID) {
                    return avid === AVID
                }
                return false
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.conflict, 1)
        assert.equal(moveCalls, 1)
        assert.equal(readIntent().status, 'conflict')
    })

    test('网络失败后重试前先查：已在目标夹则不再 POST', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        let probeRounds = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
                throw new Error('fetch failed')
            },
            folderContainsAvid: async (mediaId, avid) => {
                probeRounds += 1
                if (mediaId === SOURCE_FOLDER_ID) {
                    return probeRounds === 1
                }
                return avid === AVID && mediaId === TARGET_SOURCE_FOLDER_ID
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.succeeded, 1)
        assert.equal(moveCalls, 1, '仅第一次 POST 失败，重试前探测到已在目标夹')
        assert.equal(readIntent().resolution, 'already_at_target')
    })

    test('move 鉴权失败：failed 不重试', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        const writer = makeWriter({
            moveResource: async () => {
                throw new BiliAuthRequiredError()
            },
            folderContainsAvid: async (mediaId, avid) => avid === AVID && mediaId === SOURCE_FOLDER_ID
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.stopReason, 'bili_auth_required')
        assert.equal(readIntent().status, 'failed')
        assert.equal(readIntent().attempt_count, 1)
    })

    test('11010 后探测抛鉴权：failed 非 conflict', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let posted = false
        const writer = makeWriter({
            moveResource: async () => {
                posted = true
                throw new BiliWriteError('content missing', { code: 11010 })
            },
            folderContainsAvid: async (mediaId, avid) => {
                if (!posted && mediaId === SOURCE_FOLDER_ID) {
                    return true
                }
                throw new BiliAuthRequiredError()
            }
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.failed, 1)
        assert.equal(readIntent().status, 'failed')
        assert.equal(summary.stopReason, 'bili_auth_required')
    })

    test('人工重试 failed move：先探测，已在目标夹则不再 POST', async () => {
        seedMoveFixture()
        createMoveIntent({ folderId: FOLDER_ID, targetFolderId: TARGET_FOLDER_ID, itemId: ITEM_ID })
        let moveCalls = 0
        let probeCalls = 0
        const writer = makeWriter({
            moveResource: async () => {
                moveCalls += 1
                throw new BiliAuthRequiredError()
            },
            folderContainsAvid: async (mediaId, avid) => {
                probeCalls += 1
                if (mediaId === SOURCE_FOLDER_ID) {
                    return probeCalls === 1
                }
                return avid === AVID && mediaId === TARGET_SOURCE_FOLDER_ID
            }
        })

        const first = await runPendingSyncIntents({ writer, sleepFn: noSleep })
        assert.equal(first.failed, 1)
        assert.equal(moveCalls, 1)
        assert.equal(probeCalls, 1)

        const intentId = readIntent().id
        retrySyncIntent(intentId)

        const second = await runPendingSyncIntents({ writer, sleepFn: noSleep })
        assert.equal(second.succeeded, 1)
        assert.equal(moveCalls, 1, '重试探测到已在目标夹则不再 POST')
        assert.equal(probeCalls, 3)
        assert.equal(readIntent().resolution, 'already_at_target')
    })
})

describe('createRemoveIntent / runPendingSyncIntents remove', () => {
    test('同一视频重复提交时复用已有 pending 意图', () => {
        seedMoveFixture()
        const first = createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })
        const second = createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })

        assert.equal(first.created, true)
        assert.equal(second.created, false)
        assert.equal(second.intentId, first.intentId)
    })

    test('本地已不在源夹时拒绝入队', () => {
        const result = createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })
        assert.equal(result.error, 'item_not_in_source')
    })

    test('仍在源夹：POST 后关掉本地归属', async () => {
        seedMoveFixture()
        createSyncIntent({ opType: 'remove', folderId: FOLDER_ID, itemId: ITEM_ID })
        let removeCalls = 0
        const writer = makeWriter({
            removeResource: async () => {
                removeCalls += 1
            },
            folderContainsAvid: async (mediaId, avid) => avid === AVID && mediaId === SOURCE_FOLDER_ID
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.succeeded, 1)
        assert.equal(removeCalls, 1)
        assert.equal(readIntent().resolution, 'applied')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 0)
    })

    test('探测时源夹已无该视频：不 POST，仍关掉本地归属', async () => {
        seedMoveFixture()
        createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })
        let removeCalls = 0
        const writer = makeWriter({
            removeResource: async () => {
                removeCalls += 1
            },
            folderContainsAvid: async () => false
        })

        await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(removeCalls, 0)
        assert.equal(readIntent().status, 'succeeded')
        assert.equal(readIntent().resolution, 'already_at_target')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 0)
    })

    test('11010 当作已经不在：不翻夹，关掉本地归属', async () => {
        seedMoveFixture()
        createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })
        let probeCalls = 0
        const writer = makeWriter({
            removeResource: async () => {
                throw new BiliWriteError('missing', { code: 11010 })
            },
            folderContainsAvid: async () => {
                probeCalls += 1
                return true
            }
        })

        await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(probeCalls, 1)
        assert.equal(readIntent().resolution, 'already_at_target')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 0)
    })

    test('其它业务错误：失败且保留本地归属', async () => {
        seedMoveFixture()
        createRemoveIntent({ folderId: FOLDER_ID, itemId: ITEM_ID })
        const writer = makeWriter({
            removeResource: async () => {
                throw new BiliWriteError('bad', { code: -400 })
            },
            folderContainsAvid: async () => true
        })

        const summary = await runPendingSyncIntents({ writer, sleepFn: noSleep })

        assert.equal(summary.failed, 1)
        assert.equal(readIntent().status, 'failed')
        assert.equal(isActiveMembership(FOLDER_ID, ITEM_ID), 1)
    })
})

describe('createSyncIntent', () => {
    test('未知 opType 拒绝入队', () => {
        const result = createSyncIntent({
            opType: 'copy',
            folderId: FOLDER_ID,
            targetFolderId: TARGET_FOLDER_ID,
            itemId: ITEM_ID
        })
        assert.equal(result.error, 'unsupported_op_type')
    })
})

function readIntent() {
    return getDatabase().prepare(`SELECT * FROM ${TABLES.syncIntents} LIMIT 1`).get()
}

function readLastErrorMessage() {
    return getDatabase().prepare(`
        SELECT error_message FROM ${TABLES.syncAttempts}
        WHERE error_message IS NOT NULL
        ORDER BY attempt_no DESC
        LIMIT 1
    `).get().error_message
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

function isActiveMembership(folderId, itemId) {
    return getDatabase().prepare(`
        SELECT is_active FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = ? AND item_id = ?
    `).get(folderId, itemId).is_active
}

function membershipFavTime(folderId, itemId) {
    return getDatabase().prepare(`
        SELECT source_fav_time FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = ? AND item_id = ?
    `).get(folderId, itemId).source_fav_time
}
