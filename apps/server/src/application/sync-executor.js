import crypto from 'node:crypto'

import * as favWrite from '../adapters/bili/fav-write.js'
import { isBiliContentMissingError } from '../adapters/bili/fav-write.js'
import { fetchFolderInfo, folderContainsAvid } from '../adapters/bili/folders.js'
import { isBiliAuthRequiredError } from '../adapters/bili/auth-lock.js'
import { getRetryDelayMs, isRetryableBiliError, isThrottledBiliError, sleep } from '../adapters/bili/request-pacing.js'
import { getDatabase, migrateDatabase, withTransaction } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { FOLDER_REFRESH_OUTCOME } from '../domain/folder-refresh.js'
import {
    parseMoveInput,
    parseRemoveInput,
    parseRenameFolderInput,
    resolveSyncIntentStatusFilter,
    SYNC_ERROR_CODE,
    SYNC_FOLDER_NOT_FOUND,
    SYNC_IMPORT_RUNNING,
    SYNC_INTENT_NOT_ACTIONABLE,
    SYNC_INTENT_NOT_FOUND,
    SYNC_INTENT_OP_TYPE,
    SYNC_INTENT_STATUS,
    SYNC_ITEM_NOT_IN_SOURCE,
    SYNC_UNSUPPORTED_OP_TYPE,
    SYNC_NOTHING_TO_CHANGE,
    SYNC_REBASE_REFRESH_FAILED,
    SYNC_RUN_ALREADY_RUNNING
} from '../domain/sync-intent.js'
import { refreshSingleFolder } from './import-all.js'

/** 网络抖动类错误的最大尝试次数；改名是 set 语义，重试安全。 */
const MAX_NETWORK_ATTEMPTS = 3

/** move 两边都没有时的用户可见文案；工作区通知与同步中心「原因」列共用这一句。 */
export const MOVE_BOTH_MISSING_MESSAGE = '源夹和目标夹都没有该视频，请刷新当前收藏夹。'

/** 读走只读适配器，写走写适配器；执行器只看这个接口。 */
const defaultWriter = {
    fetchFolderInfo,
    editFolder: favWrite.editFolder,
    moveResource: favWrite.moveResource,
    removeResource: favWrite.removeResource,
    folderContainsAvid
}

/** 全局单串行：同一进程内同一时刻只允许一轮写回。 */
let activeRun = null

/**
 * 创建一条 rename_folder 意图，只入队，不执行。
 * 同一收藏夹已有 pending / running 意图时直接返回既有记录（幂等键去重）。
 */
export function createRenameFolderIntent({ folderId, input }) {
    migrateDatabase()

    const parsed = parseRenameFolderInput(input)
    if (parsed.error) {
        return { error: parsed.error }
    }

    const database = getDatabase()
    const folder = database.prepare(`
        SELECT id, source_folder_id, title
        FROM ${TABLES.sourceFolders}
        WHERE id = $folderId
    `).get({ folderId })

    if (!folder) {
        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    const payload = {
        folderId,
        mediaId: folder.source_folder_id,
        ...parsed.value
    }

    if (payload.title === folder.title && payload.intro === undefined && payload.privacy === undefined) {
        return { error: SYNC_NOTHING_TO_CHANGE }
    }

    const idempotencyKey = `${SYNC_INTENT_OP_TYPE.renameFolder}:${folderId}`
    const existing = database.prepare(`
        SELECT id, status
        FROM ${TABLES.syncIntents}
        WHERE idempotency_key = $idempotencyKey
          AND status IN ('pending', 'running')
        LIMIT 1
    `).get({ idempotencyKey })

    if (existing) {
        return { created: false, intentId: existing.id }
    }

    const now = nowIsoString()
    const intentId = `intent_${crypto.randomUUID()}`

    database.prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, baseline_json, status, idempotency_key,
            attempt_count, created_at, updated_at
        ) VALUES (
            $id, $opType, $payloadJson, $baselineJson, $status, $idempotencyKey,
            0, $now, $now
        )
    `).run({
        id: intentId,
        opType: SYNC_INTENT_OP_TYPE.renameFolder,
        payloadJson: JSON.stringify(payload),
        baselineJson: JSON.stringify({ title: folder.title }),
        status: SYNC_INTENT_STATUS.pending,
        idempotencyKey,
        now
    })

    return { created: true, intentId }
}

/**
 * 创建一条 move 意图，只入队，不执行。
 * 幂等键 (move, 目标夹, 视频)；payload 含两端 media_id 与 avid 供执行器直调 B 站。
 */
export function createMoveIntent({ folderId, targetFolderId, itemId }) {
    migrateDatabase()

    const parsed = parseMoveInput({ folderId, targetFolderId, itemId })
    if (parsed.error) {
        return { error: parsed.error }
    }

    const database = getDatabase()
    const sourceFolder = database.prepare(`
        SELECT id, source_folder_id, source_mid, title
        FROM ${TABLES.sourceFolders}
        WHERE id = $folderId
    `).get({ folderId: parsed.value.folderId })

    if (!sourceFolder) {
        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    const targetFolder = database.prepare(`
        SELECT id, source_folder_id, title
        FROM ${TABLES.sourceFolders}
        WHERE id = $targetFolderId
    `).get({ targetFolderId: parsed.value.targetFolderId })

    if (!targetFolder) {
        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    const membership = database.prepare(`
        SELECT 1 AS hit
        FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = $folderId AND item_id = $itemId AND is_active = 1
        LIMIT 1
    `).get({ folderId: parsed.value.folderId, itemId: parsed.value.itemId })

    if (!membership) {
        return { error: SYNC_ITEM_NOT_IN_SOURCE }
    }

    const item = database.prepare(`
        SELECT id, source_video_id, title
        FROM ${TABLES.sourceItems}
        WHERE id = $itemId
    `).get({ itemId: parsed.value.itemId })

    if (!item) {
        return { error: SYNC_ITEM_NOT_IN_SOURCE }
    }

    const payload = {
        folderId: parsed.value.folderId,
        targetFolderId: parsed.value.targetFolderId,
        itemId: parsed.value.itemId,
        srcMediaId: sourceFolder.source_folder_id,
        tarMediaId: targetFolder.source_folder_id,
        mid: sourceFolder.source_mid,
        avid: item.source_video_id
    }

    const idempotencyKey = `${SYNC_INTENT_OP_TYPE.move}:${parsed.value.targetFolderId}:${parsed.value.itemId}`
    const existing = database.prepare(`
        SELECT id, status
        FROM ${TABLES.syncIntents}
        WHERE idempotency_key = $idempotencyKey
          AND status IN ('pending', 'running')
        LIMIT 1
    `).get({ idempotencyKey })

    if (existing) {
        return { created: false, intentId: existing.id }
    }

    const now = nowIsoString()
    const intentId = `intent_${crypto.randomUUID()}`

    database.prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, baseline_json, status, idempotency_key,
            attempt_count, created_at, updated_at
        ) VALUES (
            $id, $opType, $payloadJson, $baselineJson, $status, $idempotencyKey,
            0, $now, $now
        )
    `).run({
        id: intentId,
        opType: SYNC_INTENT_OP_TYPE.move,
        payloadJson: JSON.stringify(payload),
        baselineJson: JSON.stringify({
            sourceFolderTitle: sourceFolder.title,
            targetFolderTitle: targetFolder.title,
            itemTitle: item.title
        }),
        status: SYNC_INTENT_STATUS.pending,
        idempotencyKey,
        now
    })

    return { created: true, intentId }
}

/**
 * 创建一条 remove 意图，只入队，不执行。
 * 幂等键 (remove, 源夹, 视频)。
 */
export function createRemoveIntent({ folderId, itemId }) {
    migrateDatabase()

    const parsed = parseRemoveInput({ folderId, itemId })
    if (parsed.error) {
        return { error: parsed.error }
    }

    const database = getDatabase()
    const sourceFolder = database.prepare(`
        SELECT id, source_folder_id, source_mid, title
        FROM ${TABLES.sourceFolders}
        WHERE id = $folderId
    `).get({ folderId: parsed.value.folderId })

    if (!sourceFolder) {
        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    const membership = database.prepare(`
        SELECT 1 AS hit
        FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = $folderId AND item_id = $itemId AND is_active = 1
        LIMIT 1
    `).get({ folderId: parsed.value.folderId, itemId: parsed.value.itemId })

    if (!membership) {
        return { error: SYNC_ITEM_NOT_IN_SOURCE }
    }

    const item = database.prepare(`
        SELECT id, source_video_id, title
        FROM ${TABLES.sourceItems}
        WHERE id = $itemId
    `).get({ itemId: parsed.value.itemId })

    if (!item) {
        return { error: SYNC_ITEM_NOT_IN_SOURCE }
    }

    const payload = {
        folderId: parsed.value.folderId,
        itemId: parsed.value.itemId,
        srcMediaId: sourceFolder.source_folder_id,
        mid: sourceFolder.source_mid,
        avid: item.source_video_id
    }

    const idempotencyKey = `${SYNC_INTENT_OP_TYPE.remove}:${parsed.value.folderId}:${parsed.value.itemId}`
    const existing = database.prepare(`
        SELECT id, status
        FROM ${TABLES.syncIntents}
        WHERE idempotency_key = $idempotencyKey
          AND status IN ('pending', 'running')
        LIMIT 1
    `).get({ idempotencyKey })

    if (existing) {
        return { created: false, intentId: existing.id }
    }

    const now = nowIsoString()
    const intentId = `intent_${crypto.randomUUID()}`

    database.prepare(`
        INSERT INTO ${TABLES.syncIntents} (
            id, op_type, payload_json, baseline_json, status, idempotency_key,
            attempt_count, created_at, updated_at
        ) VALUES (
            $id, $opType, $payloadJson, $baselineJson, $status, $idempotencyKey,
            0, $now, $now
        )
    `).run({
        id: intentId,
        opType: SYNC_INTENT_OP_TYPE.remove,
        payloadJson: JSON.stringify(payload),
        baselineJson: JSON.stringify({
            sourceFolderTitle: sourceFolder.title,
            itemTitle: item.title
        }),
        status: SYNC_INTENT_STATUS.pending,
        idempotencyKey,
        now
    })

    return { created: true, intentId }
}

/** Route 入队统一入口；缺省 opType 仍走 rename_folder，兼容现有前端。 */
export function createSyncIntent(body = {}) {
    const opType = body.opType ?? SYNC_INTENT_OP_TYPE.renameFolder

    if (opType === SYNC_INTENT_OP_TYPE.move) {
        return createMoveIntent({
            folderId: body.folderId,
            targetFolderId: body.targetFolderId,
            itemId: body.itemId
        })
    }

    if (opType === SYNC_INTENT_OP_TYPE.remove) {
        return createRemoveIntent({
            folderId: body.folderId,
            itemId: body.itemId
        })
    }

    if (opType === SYNC_INTENT_OP_TYPE.renameFolder) {
        return createRenameFolderIntent({
            folderId: body.folderId,
            input: body
        })
    }

    return { error: SYNC_UNSUPPORTED_OP_TYPE }
}

/**
 * 显式触发：按创建时间 FIFO 串行执行所有 pending 意图。
 * 失败 / 冲突 / 限流 / 鉴权任一出现即停止本轮，剩余 pending 保持原样等待人工再次触发。
 */
export async function runPendingSyncIntents({ writer = defaultWriter, sleepFn = sleep } = {}) {
    migrateDatabase()

    if (activeRun) {
        return { error: SYNC_RUN_ALREADY_RUNNING }
    }

    if (hasRunningImport()) {
        return { error: SYNC_IMPORT_RUNNING }
    }

    activeRun = executeQueue({ writer, sleepFn })

    try {
        return await activeRun
    } finally {
        activeRun = null
    }
}

async function executeQueue({ writer, sleepFn }) {
    const summary = { succeeded: 0, failed: 0, conflict: 0, stopped: false, stopReason: null }
    const pendingIntents = getDatabase().prepare(`
        SELECT id, op_type, payload_json, baseline_json, attempt_count
        FROM ${TABLES.syncIntents}
        WHERE status = $status
        ORDER BY created_at ASC, id ASC
    `).all({ status: SYNC_INTENT_STATUS.pending })

    for (const intent of pendingIntents) {
        const outcome = await executeIntent({ intent, writer, sleepFn })

        if (outcome.status === SYNC_INTENT_STATUS.succeeded) {
            summary.succeeded += 1
            continue
        }

        if (outcome.status === SYNC_INTENT_STATUS.conflict) {
            summary.conflict += 1
        } else {
            summary.failed += 1
        }

        summary.stopped = true
        summary.stopReason = outcome.errorCode
        break
    }

    return summary
}

async function executeIntent({ intent, writer, sleepFn }) {
    if (intent.op_type === SYNC_INTENT_OP_TYPE.move) {
        return executeMoveIntent({ intent, writer, sleepFn })
    }

    if (intent.op_type === SYNC_INTENT_OP_TYPE.remove) {
        return executeRemoveIntent({ intent, writer, sleepFn })
    }

    if (intent.op_type === SYNC_INTENT_OP_TYPE.renameFolder) {
        return executeRenameIntent({ intent, writer, sleepFn })
    }

    markIntentRunning(intent.id)
    const attemptNo = bumpAttemptCount(intent.id)
    const attemptId = startAttempt({ intentId: intent.id, attemptNo })
    finishAttempt(attemptId, {
        status: 'failed',
        errorCode: SYNC_UNSUPPORTED_OP_TYPE,
        errorMessage: `unsupported op_type: ${intent.op_type}`
    })
    finishIntent(intent.id, { status: SYNC_INTENT_STATUS.failed, resolution: null })
    return { status: SYNC_INTENT_STATUS.failed, errorCode: SYNC_UNSUPPORTED_OP_TYPE }
}

async function executeRenameIntent({ intent, writer, sleepFn }) {
    const payload = JSON.parse(intent.payload_json)
    const baseline = JSON.parse(intent.baseline_json)

    markIntentRunning(intent.id)

    for (let networkAttempt = 1; ; networkAttempt += 1) {
        const attemptNo = bumpAttemptCount(intent.id)
        const attemptId = startAttempt({ intentId: intent.id, attemptNo })

        try {
            const outcome = await performRenameFolder({ payload, baseline, writer })

            if (outcome.conflict) {
                finishAttempt(attemptId, {
                    status: 'conflict',
                    errorCode: SYNC_ERROR_CODE.baselineMismatch,
                    errorMessage: `远端标题「${outcome.remoteTitle}」与基线「${baseline.title}」不一致，已停手`
                })
                finishIntent(intent.id, {
                    status: SYNC_INTENT_STATUS.conflict,
                    resolution: null
                })
                return { status: SYNC_INTENT_STATUS.conflict, errorCode: SYNC_ERROR_CODE.baselineMismatch }
            }

            finishAttempt(attemptId, { status: 'succeeded' })
            applyRenameSuccessToSource({ payload })
            finishIntent(intent.id, {
                status: SYNC_INTENT_STATUS.succeeded,
                resolution: outcome.resolution
            })
            return { status: SYNC_INTENT_STATUS.succeeded }
        } catch (error) {
            const errorCode = classifyError(error)
            finishAttempt(attemptId, { status: 'failed', errorCode, errorMessage: error.message })

            if (errorCode === SYNC_ERROR_CODE.network && networkAttempt < MAX_NETWORK_ATTEMPTS) {
                await sleepFn(getRetryDelayMs(networkAttempt))
                continue
            }

            finishIntent(intent.id, { status: SYNC_INTENT_STATUS.failed, resolution: null })
            return { status: SYNC_INTENT_STATUS.failed, errorCode }
        }
    }
}

async function executeMoveIntent({ intent, writer, sleepFn }) {
    const payload = JSON.parse(intent.payload_json)

    markIntentRunning(intent.id)

    for (let networkAttempt = 1; ; networkAttempt += 1) {
        const attemptNo = bumpAttemptCount(intent.id)
        const attemptId = startAttempt({ intentId: intent.id, attemptNo })

        try {
            const precondition = await resolveMovePrecondition({ payload, writer })

            if (precondition !== 'can_move') {
                return finishMoveFromPrecondition({
                    intentId: intent.id,
                    attemptId,
                    payload,
                    precondition
                })
            }

            await writer.moveResource({
                srcMediaId: payload.srcMediaId,
                tarMediaId: payload.tarMediaId,
                mid: payload.mid,
                avid: payload.avid
            })

            finishAttempt(attemptId, { status: 'succeeded' })
            applyMoveSuccessToSource({ payload })
            finishIntent(intent.id, {
                status: SYNC_INTENT_STATUS.succeeded,
                resolution: 'applied'
            })
            return { status: SYNC_INTENT_STATUS.succeeded }
        } catch (error) {
            if (isBiliContentMissingError(error)) {
                try {
                    const precondition = await resolveMovePrecondition({ payload, writer })
                    return finishMoveFromPrecondition({
                        intentId: intent.id,
                        attemptId,
                        payload,
                        precondition
                    })
                } catch (probeError) {
                    error = probeError
                }
            }

            const errorCode = classifyError(error)
            finishAttempt(attemptId, { status: 'failed', errorCode, errorMessage: error.message })

            if (errorCode === SYNC_ERROR_CODE.network && networkAttempt < MAX_NETWORK_ATTEMPTS) {
                await sleepFn(getRetryDelayMs(networkAttempt))
                continue
            }

            finishIntent(intent.id, { status: SYNC_INTENT_STATUS.failed, resolution: null })
            return { status: SYNC_INTENT_STATUS.failed, errorCode }
        }
    }
}

async function executeRemoveIntent({ intent, writer, sleepFn }) {
    const payload = JSON.parse(intent.payload_json)

    markIntentRunning(intent.id)

    for (let networkAttempt = 1; ; networkAttempt += 1) {
        const attemptNo = bumpAttemptCount(intent.id)
        const attemptId = startAttempt({ intentId: intent.id, attemptNo })

        try {
            const inSource = await writer.folderContainsAvid(payload.srcMediaId, payload.avid)

            if (!inSource) {
                return finishRemoveSucceeded({
                    intentId: intent.id,
                    attemptId,
                    payload,
                    resolution: 'already_at_target'
                })
            }

            await writer.removeResource({
                mediaId: payload.srcMediaId,
                avid: payload.avid
            })

            return finishRemoveSucceeded({
                intentId: intent.id,
                attemptId,
                payload,
                resolution: 'applied'
            })
        } catch (error) {
            if (isBiliContentMissingError(error)) {
                return finishRemoveSucceeded({
                    intentId: intent.id,
                    attemptId,
                    payload,
                    resolution: 'already_at_target'
                })
            }

            const errorCode = classifyError(error)
            finishAttempt(attemptId, { status: 'failed', errorCode, errorMessage: error.message })

            if (errorCode === SYNC_ERROR_CODE.network && networkAttempt < MAX_NETWORK_ATTEMPTS) {
                await sleepFn(getRetryDelayMs(networkAttempt))
                continue
            }

            finishIntent(intent.id, { status: SYNC_INTENT_STATUS.failed, resolution: null })
            return { status: SYNC_INTENT_STATUS.failed, errorCode }
        }
    }
}

function finishRemoveSucceeded({ intentId, attemptId, payload, resolution }) {
    finishAttempt(attemptId, { status: 'succeeded' })
    applyRemoveSuccessToSource({ payload })
    finishIntent(intentId, {
        status: SYNC_INTENT_STATUS.succeeded,
        resolution
    })
    return { status: SYNC_INTENT_STATUS.succeeded }
}

function finishMoveFromPrecondition({ intentId, attemptId, payload, precondition }) {
    if (precondition === 'already_at_target') {
        finishAttempt(attemptId, { status: 'succeeded' })
        applyMoveSuccessToSource({ payload })
        finishIntent(intentId, {
            status: SYNC_INTENT_STATUS.succeeded,
            resolution: 'already_at_target'
        })
        return { status: SYNC_INTENT_STATUS.succeeded }
    }

    if (precondition === 'conflict') {
        finishAttempt(attemptId, {
            status: 'conflict',
            errorCode: SYNC_ERROR_CODE.movePrecondition,
            errorMessage: MOVE_BOTH_MISSING_MESSAGE
        })
        finishIntent(intentId, {
            status: SYNC_INTENT_STATUS.conflict,
            resolution: null
        })
        return { status: SYNC_INTENT_STATUS.conflict, errorCode: SYNC_ERROR_CODE.movePrecondition }
    }

    finishAttempt(attemptId, {
        status: 'failed',
        errorCode: SYNC_ERROR_CODE.business,
        errorMessage: 'B 站返回内容不存在，但源夹仍含该视频'
    })
    finishIntent(intentId, { status: SYNC_INTENT_STATUS.failed, resolution: null })
    return { status: SYNC_INTENT_STATUS.failed, errorCode: SYNC_ERROR_CODE.business }
}

/** @returns {'can_move' | 'already_at_target' | 'conflict'} */
async function resolveMovePrecondition({ payload, writer }) {
    const inSource = await writer.folderContainsAvid(payload.srcMediaId, payload.avid)

    if (inSource) {
        return 'can_move'
    }

    const inTarget = await writer.folderContainsAvid(payload.tarMediaId, payload.avid)

    if (inTarget) {
        return 'already_at_target'
    }

    return 'conflict'
}

/**
 * 执行前先重读远端：
 * 1. 远端已是目标标题 → 目标态已达成，不写，判 already_at_target；
 * 2. 远端标题与基线不一致 → 外部已改动，判冲突，停手；
 * 3. 否则发起写入，intro 未指定时沿用远端当前值，避免被清空。
 */
async function performRenameFolder({ payload, baseline, writer }) {
    const info = await writer.fetchFolderInfo(payload.mediaId)

    if (info.title === payload.title) {
        return { resolution: 'already_at_target' }
    }

    if (info.title !== baseline.title) {
        return { conflict: true, remoteTitle: info.title }
    }

    await writer.editFolder({
        mediaId: payload.mediaId,
        title: payload.title,
        intro: payload.intro ?? info.intro ?? '',
        privacy: payload.privacy
    })

    return { resolution: 'applied' }
}

function applyRenameSuccessToSource({ payload }) {
    withTransaction((database) => {
        database.prepare(`
            UPDATE ${TABLES.sourceFolders}
            SET title = $title, updated_at = $now
            WHERE id = $folderId
        `).run({
            title: payload.title,
            now: nowIsoString(),
            folderId: payload.folderId
        })
    })
}

function applyMoveSuccessToSource({ payload }) {
    const now = nowIsoString()
    const targetRelationId = `folder_item_${payload.targetFolderId}_${payload.itemId}`

    withTransaction((database) => {
        database.prepare(`
            UPDATE ${TABLES.sourceFolderItems}
            SET is_active = 0, updated_at = $now
            WHERE folder_id = $folderId AND item_id = $itemId
        `).run({
            now,
            folderId: payload.folderId,
            itemId: payload.itemId
        })

        database.prepare(`
            INSERT INTO ${TABLES.sourceFolderItems} (
                id, folder_id, item_id, source_fav_time, is_active, created_at, updated_at
            ) VALUES (
                $id, $targetFolderId, $itemId, $now, 1, $now, $now
            )
            ON CONFLICT(folder_id, item_id) DO UPDATE SET
                source_fav_time = excluded.source_fav_time,
                is_active = 1,
                updated_at = excluded.updated_at
        `).run({
            id: targetRelationId,
            targetFolderId: payload.targetFolderId,
            itemId: payload.itemId,
            now
        })
    })
}

function applyRemoveSuccessToSource({ payload }) {
    withTransaction((database) => {
        database.prepare(`
            UPDATE ${TABLES.sourceFolderItems}
            SET is_active = 0, updated_at = $now
            WHERE folder_id = $folderId AND item_id = $itemId
        `).run({
            now: nowIsoString(),
            folderId: payload.folderId,
            itemId: payload.itemId
        })
    })
}

export function retrySyncIntent(intentId) {
    migrateDatabase()

    const result = getDatabase().prepare(`
        UPDATE ${TABLES.syncIntents}
        SET status = 'pending', updated_at = $now
        WHERE id = $intentId AND status = 'failed'
    `).run({ intentId, now: nowIsoString() })

    return resolveMutationResult(intentId, result.changes)
}

export function cancelSyncIntent(intentId) {
    migrateDatabase()

    const result = getDatabase().prepare(`
        UPDATE ${TABLES.syncIntents}
        SET status = 'cancelled', finished_at = $now, updated_at = $now
        WHERE id = $intentId AND status IN ('pending', 'conflict')
    `).run({ intentId, now: nowIsoString() })

    return resolveMutationResult(intentId, result.changes)
}

export function listSyncIntents({ status = null, limit = 100 } = {}) {
    migrateDatabase()

    const statuses = resolveSyncIntentStatusFilter(status)
    const statusClause = statuses
        ? `WHERE i.status IN (${statuses.map(() => '?').join(', ')})`
        : ''

    const rows = getDatabase().prepare(`
        SELECT
            i.id,
            i.op_type,
            i.status,
            i.resolution,
            i.payload_json,
            i.baseline_json,
            i.attempt_count,
            i.created_at,
            i.updated_at,
            i.finished_at,
            f.title AS folder_title,
            (
                SELECT a.error_message
                FROM ${TABLES.syncAttempts} AS a
                WHERE a.intent_id = i.id AND a.error_code IS NOT NULL
                ORDER BY a.attempt_no DESC
                LIMIT 1
            ) AS last_error_message
        FROM ${TABLES.syncIntents} AS i
        LEFT JOIN ${TABLES.sourceFolders} AS f
          ON f.id = json_extract(i.payload_json, '$.folderId')
        ${statusClause}
        ORDER BY i.created_at DESC, i.id DESC
        LIMIT ?
    `).all(...(statuses ?? []), limit)

    return rows.map(mapIntentDto)
}

export function listSyncAttempts(intentId) {
    migrateDatabase()

    const intent = getDatabase().prepare(`
        SELECT id FROM ${TABLES.syncIntents} WHERE id = $intentId
    `).get({ intentId })

    if (!intent) {
        return { error: SYNC_INTENT_NOT_FOUND, intentId }
    }

    const items = getDatabase().prepare(`
        SELECT id, attempt_no, status, error_code, error_message, started_at, finished_at
        FROM ${TABLES.syncAttempts}
        WHERE intent_id = $intentId
        ORDER BY attempt_no ASC
    `).all({ intentId }).map((row) => ({
        id: row.id,
        attemptNo: row.attempt_no,
        status: row.status,
        errorCode: row.error_code,
        errorMessage: row.error_message,
        startedAt: row.started_at,
        finishedAt: row.finished_at
    }))

    return { items }
}

/**
 * 冲突恢复：取消 → 单夹刷新拉远端标题 → 用原目标 title 重建 pending。不自动执行。
 */
export async function rebaseConflictRenameIntent({
    intentId,
    refreshFolder = refreshSingleFolder
} = {}) {
    migrateDatabase()

    const intent = getDatabase().prepare(`
        SELECT id, op_type, status, payload_json
        FROM ${TABLES.syncIntents}
        WHERE id = $intentId
    `).get({ intentId })

    if (!intent) {
        return { error: SYNC_INTENT_NOT_FOUND, intentId }
    }

    if (intent.status !== SYNC_INTENT_STATUS.conflict || intent.op_type !== SYNC_INTENT_OP_TYPE.renameFolder) {
        return { error: SYNC_INTENT_NOT_ACTIONABLE, intentId }
    }

    let payload
    try {
        payload = JSON.parse(intent.payload_json)
    } catch {
        return { error: SYNC_INTENT_NOT_ACTIONABLE, intentId }
    }

    const folderId = payload.folderId
    const targetTitle = payload.title
    if (!folderId || !targetTitle) {
        return { error: SYNC_INTENT_NOT_ACTIONABLE, intentId }
    }

    const folder = getDatabase().prepare(`
        SELECT id, source_mid FROM ${TABLES.sourceFolders} WHERE id = $folderId
    `).get({ folderId })

    if (!folder) {
        return { error: SYNC_FOLDER_NOT_FOUND, intentId }
    }

    const cancelled = cancelSyncIntent(intentId)
    if (cancelled.error) {
        return cancelled
    }

    const refresh = await refreshFolder({ mid: folder.source_mid, folderId })
    if (refresh?.error || refresh?.outcome === FOLDER_REFRESH_OUTCOME.failed) {
        return {
            error: SYNC_REBASE_REFRESH_FAILED,
            cancelledIntentId: intentId,
            refresh
        }
    }

    const created = createRenameFolderIntent({
        folderId,
        input: {
            title: targetTitle,
            ...(payload.intro !== undefined ? { intro: payload.intro } : {}),
            ...(payload.privacy !== undefined ? { privacy: payload.privacy } : {})
        }
    })

    if (created.error) {
        return {
            error: created.error,
            cancelledIntentId: intentId,
            refresh
        }
    }

    const remoteTitle = getDatabase().prepare(`
        SELECT title FROM ${TABLES.sourceFolders} WHERE id = $folderId
    `).get({ folderId })?.title ?? null

    return {
        ok: true,
        cancelledIntentId: intentId,
        newIntentId: created.intentId,
        remoteTitle
    }
}

function mapIntentDto(row) {
    let payload = {}
    let baseline = {}
    try {
        payload = JSON.parse(row.payload_json || '{}')
    } catch {
        payload = {}
    }
    try {
        baseline = JSON.parse(row.baseline_json || '{}')
    } catch {
        baseline = {}
    }

    const isItemOp = row.op_type === SYNC_INTENT_OP_TYPE.move || row.op_type === SYNC_INTENT_OP_TYPE.remove
    const baselineTitle = isItemOp ? (baseline.sourceFolderTitle ?? null) : (baseline.title ?? null)
    const targetTitle = row.op_type === SYNC_INTENT_OP_TYPE.move
        ? (baseline.targetFolderTitle ?? null)
        : (isItemOp ? null : (payload.title ?? null))

    return {
        id: row.id,
        opType: row.op_type,
        status: row.status,
        resolution: row.resolution,
        folderId: payload.folderId ?? null,
        itemId: isItemOp ? (payload.itemId ?? null) : null,
        itemTitle: isItemOp ? (baseline.itemTitle ?? null) : null,
        folderTitle: baselineTitle ?? row.folder_title ?? null,
        currentFolderTitle: row.folder_title ?? null,
        targetTitle,
        baselineTitle,
        attemptCount: row.attempt_count,
        lastErrorMessage: row.last_error_message,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        finishedAt: row.finished_at
    }
}

function resolveMutationResult(intentId, changes) {
    if (changes > 0) {
        return { ok: true, intentId }
    }

    const row = getDatabase().prepare(`
        SELECT id FROM ${TABLES.syncIntents} WHERE id = $intentId
    `).get({ intentId })

    return row
        ? { error: SYNC_INTENT_NOT_ACTIONABLE, intentId }
        : { error: SYNC_INTENT_NOT_FOUND, intentId }
}

function classifyError(error) {
    if (isBiliAuthRequiredError(error)) {
        return SYNC_ERROR_CODE.authRequired
    }

    if (isThrottledBiliError(error)) {
        return SYNC_ERROR_CODE.throttled
    }

    if (isRetryableBiliError(error)) {
        return SYNC_ERROR_CODE.network
    }

    return SYNC_ERROR_CODE.business
}

function hasRunningImport() {
    const row = getDatabase().prepare(`
        SELECT 1 AS hit FROM ${TABLES.importRuns}
        WHERE status = 'running'
        LIMIT 1
    `).get()

    return Boolean(row)
}

function markIntentRunning(intentId) {
    getDatabase().prepare(`
        UPDATE ${TABLES.syncIntents}
        SET status = 'running', updated_at = $now
        WHERE id = $intentId
    `).run({ intentId, now: nowIsoString() })
}

function bumpAttemptCount(intentId) {
    getDatabase().prepare(`
        UPDATE ${TABLES.syncIntents}
        SET attempt_count = attempt_count + 1, updated_at = $now
        WHERE id = $intentId
    `).run({ intentId, now: nowIsoString() })

    const row = getDatabase().prepare(`
        SELECT attempt_count FROM ${TABLES.syncIntents} WHERE id = $intentId
    `).get({ intentId })

    return row.attempt_count
}

function startAttempt({ intentId, attemptNo }) {
    const attemptId = `attempt_${crypto.randomUUID()}`

    getDatabase().prepare(`
        INSERT INTO ${TABLES.syncAttempts} (id, intent_id, attempt_no, status, started_at)
        VALUES ($id, $intentId, $attemptNo, 'running', $now)
    `).run({ id: attemptId, intentId, attemptNo, now: nowIsoString() })

    return attemptId
}

function finishAttempt(attemptId, { status, errorCode = null, errorMessage = null }) {
    getDatabase().prepare(`
        UPDATE ${TABLES.syncAttempts}
        SET status = $status, error_code = $errorCode, error_message = $errorMessage, finished_at = $now
        WHERE id = $attemptId
    `).run({ attemptId, status, errorCode, errorMessage, now: nowIsoString() })
}

function finishIntent(intentId, { status, resolution }) {
    const now = nowIsoString()

    getDatabase().prepare(`
        UPDATE ${TABLES.syncIntents}
        SET status = $status, resolution = $resolution, finished_at = $now, updated_at = $now
        WHERE id = $intentId
    `).run({ intentId, status, resolution, now })
}

function nowIsoString() {
    return new Date().toISOString()
}
