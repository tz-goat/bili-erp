import { getDatabase, migrateDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { SYNC_INTENT_OP_TYPE, SYNC_INTENT_STATUS } from '../domain/sync-intent.js'

/**
 * 导入 / 单夹刷新成功后，用刚写入的 source_* 复核 pending 意图（设计 §9）。
 * 不请求 B 站、不写 sync_attempts、不自动执行。
 *
 * @param {{ folderId?: string }} [options] 单夹刷新时只复核触及该夹的 pending
 * @returns {{ conflicted: number }}
 */
export function reconcilePendingIntents({ folderId } = {}) {
    migrateDatabase()
    const database = getDatabase()

    const intents = database.prepare(`
        SELECT id, op_type, payload_json, baseline_json
        FROM ${TABLES.syncIntents}
        WHERE status = $status
    `).all({ status: SYNC_INTENT_STATUS.pending })

    let conflicted = 0
    const now = new Date().toISOString()

    for (const intent of intents) {
        const payload = JSON.parse(intent.payload_json || '{}')

        if (folderId !== undefined && folderId !== null && !intentTouchesFolder(intent.op_type, payload, folderId)) {
            continue
        }

        if (!shouldMarkConflict(intent, database)) {
            continue
        }

        database.prepare(`
            UPDATE ${TABLES.syncIntents}
            SET status = $status, finished_at = $now, updated_at = $now
            WHERE id = $id
        `).run({
            id: intent.id,
            status: SYNC_INTENT_STATUS.conflict,
            now
        })
        conflicted += 1
    }

    return { conflicted }
}

function intentTouchesFolder(opType, payload, folderId) {
    if (opType === SYNC_INTENT_OP_TYPE.renameFolder) {
        return payload.folderId === folderId
    }

    if (opType === SYNC_INTENT_OP_TYPE.move) {
        return payload.folderId === folderId || payload.targetFolderId === folderId
    }

    return false
}

function shouldMarkConflict(intent, database) {
    const payload = JSON.parse(intent.payload_json || '{}')
    const baseline = JSON.parse(intent.baseline_json || '{}')

    if (intent.op_type === SYNC_INTENT_OP_TYPE.renameFolder) {
        return isRenameStale(payload, baseline, database)
    }

    if (intent.op_type === SYNC_INTENT_OP_TYPE.move) {
        return isMoveStale(payload, database)
    }

    return false
}

/**
 * rename 的 pending 是否已过期（应标 conflict）。
 * 与执行器 rename 前置条件一致：基线仍成立或目标标题已达成 → 仍可执行；否则视为外部已变。
 */
function isRenameStale(payload, baseline, database) {
    const folder = database.prepare(`
        SELECT title FROM ${TABLES.sourceFolders}
        WHERE id = $folderId
    `).get({ folderId: payload.folderId })

    if (!folder) {
        return true
    }

    const { title } = folder
    // 快照仍等于入队时基线：前提未变，/run 仍可按 payload 改名
    if (title === baseline.title) {
        return false
    }

    // 快照已是目标名：/run 会判 already_at_target，不算过期
    if (title === payload.title) {
        return false
    }

    // 第三方改过名，baseline 失效
    return true
}

/**
 * move 的 pending 是否已过期。
 * 仍在源夹可移；只在目标夹则执行会 already_at_target；两边都没有则无法执行。
 */
function isMoveStale(payload, database) {
    const inSource = hasActiveMembership(database, payload.folderId, payload.itemId)
    const inTarget = hasActiveMembership(database, payload.targetFolderId, payload.itemId)

    if (inSource) {
        return false
    }

    if (inTarget) {
        return false
    }

    return true
}

function hasActiveMembership(database, folderId, itemId) {
    const row = database.prepare(`
        SELECT 1 AS hit
        FROM ${TABLES.sourceFolderItems}
        WHERE folder_id = $folderId AND item_id = $itemId AND is_active = 1
        LIMIT 1
    `).get({ folderId, itemId })

    return Boolean(row)
}