import { TABLES } from '../adapters/db/schema.js'
import {
    ACTIVE_SYNC_INTENT_STATUSES,
    SYNC_DERIVED_STATUS,
    SYNC_INTENT_OP_TYPE,
    SYNC_INTENT_STATUS,
    SYNC_OVERLAY_MARK
} from '../domain/sync-intent.js'
import { createEmptySyncState } from '../domain/workspace-view.js'

/**
 * 按容器 + 收藏项 id 列表，从 sync_intents 派生只读叠加与 sync 摘要。
 * pending 意图永不写进 source_*，只影响标记列。
 */
export function deriveItemSyncMap({ database, containerId, itemIds }) {
    const map = new Map()

    for (const itemId of itemIds) {
        map.set(itemId, createDerivedSyncState())
    }

    if (itemIds.length === 0) {
        return map
    }

    const intentRows = database.prepare(`
        SELECT id, op_type, status, payload_json, updated_at
        FROM ${TABLES.syncIntents}
        WHERE status IN ('pending', 'running', 'conflict')
    `).all()

    for (const intent of intentRows) {
        const payload = parsePayload(intent.payload_json)
        if (!payload?.itemId || !itemIds.includes(payload.itemId)) {
            continue
        }

        const marks = resolveOverlayMarks({
            opType: intent.op_type,
            intentStatus: intent.status,
            containerId,
            payload
        })

        if (marks.length === 0) {
            continue
        }

        const current = map.get(payload.itemId) || createDerivedSyncState()
        current.overlayMarks = uniqueMarks([...current.overlayMarks, ...marks])
        current.status = pickDerivedStatus(current.status, intent.status, current.overlayMarks)
        current.targetFolderId = current.targetFolderId || pickTargetFolderId(intent.op_type, payload)
        current.lastAttemptedAt = pickLaterTimestamp(current.lastAttemptedAt, intent.updated_at)
        map.set(payload.itemId, current)
    }

    return map
}

function resolveOverlayMarks({ opType, intentStatus, containerId, payload }) {
    const conflict = intentStatus === SYNC_INTENT_STATUS.conflict
    const sourceFolderId = payload.folderId || payload.sourceFolderId || null
    const targetFolderId = payload.targetFolderId || null

    if (conflict) {
        if (containerId === sourceFolderId || containerId === targetFolderId) {
            return [SYNC_OVERLAY_MARK.conflict]
        }

        return []
    }

    switch (opType) {
        case SYNC_INTENT_OP_TYPE.move:
        case SYNC_INTENT_OP_TYPE.remove:
            if (containerId === sourceFolderId) {
                return [SYNC_OVERLAY_MARK.pendingMoveOut]
            }

            if (opType === SYNC_INTENT_OP_TYPE.move && containerId === targetFolderId) {
                return [SYNC_OVERLAY_MARK.pendingMoveIn]
            }

            return []
        case SYNC_INTENT_OP_TYPE.add:
        case SYNC_INTENT_OP_TYPE.copy:
            if (containerId === targetFolderId) {
                return [SYNC_OVERLAY_MARK.pendingMoveIn]
            }

            return []
        default:
            return []
    }
}

function pickDerivedStatus(currentStatus, intentStatus, overlayMarks) {
    if (intentStatus === SYNC_INTENT_STATUS.conflict || overlayMarks.includes(SYNC_OVERLAY_MARK.conflict)) {
        return SYNC_DERIVED_STATUS.conflict
    }

    if (currentStatus === SYNC_DERIVED_STATUS.conflict) {
        return currentStatus
    }

    if (ACTIVE_SYNC_INTENT_STATUSES.has(intentStatus)) {
        return SYNC_DERIVED_STATUS.pending
    }

    return currentStatus
}

function pickTargetFolderId(opType, payload) {
    if (opType === SYNC_INTENT_OP_TYPE.add || opType === SYNC_INTENT_OP_TYPE.copy || opType === SYNC_INTENT_OP_TYPE.move) {
        return payload.targetFolderId || null
    }

    return null
}

function pickLaterTimestamp(current, candidate) {
    if (!candidate) {
        return current
    }

    if (!current) {
        return candidate
    }

    return String(candidate) > String(current) ? candidate : current
}

function parsePayload(rawJson) {
    if (!rawJson) {
        return null
    }

    try {
        const parsed = JSON.parse(rawJson)
        return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
        return null
    }
}

function uniqueMarks(marks) {
    return [...new Set(marks)]
}

function createDerivedSyncState() {
    return {
        ...createEmptySyncState(),
        overlayMarks: []
    }
}