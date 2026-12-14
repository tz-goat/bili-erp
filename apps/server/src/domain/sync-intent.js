/**
 * 写回意图模型契约，与 two-way-sync-design.md 对齐。
 */

export const SYNC_INTENT_STATUS = {
    pending: 'pending',
    running: 'running',
    succeeded: 'succeeded',
    failed: 'failed',
    conflict: 'conflict',
    cancelled: 'cancelled'
}

export const SYNC_INTENT_OP_TYPE = {
    renameFolder: 'rename_folder',
    deleteFolder: 'delete_folder',
    move: 'move',
    copy: 'copy',
    add: 'add',
    remove: 'remove'
}

/** 列表只读叠加标记，不改 source_* 事实。 */
export const SYNC_OVERLAY_MARK = {
    pendingMoveOut: 'pending_move_out',
    pendingMoveIn: 'pending_move_in',
    conflict: 'conflict'
}

/** 派生给 workspace view 的同步摘要状态。 */
export const SYNC_DERIVED_STATUS = {
    notSynced: 'not_synced',
    pending: 'pending',
    conflict: 'conflict',
    failed: 'sync_failed',
    succeeded: 'synced'
}

export const ACTIVE_SYNC_INTENT_STATUSES = new Set([
    SYNC_INTENT_STATUS.pending,
    SYNC_INTENT_STATUS.running,
    SYNC_INTENT_STATUS.conflict
])

/** 写入 sync_attempts.error_code 的归类，执行器与前端共用这一套口径。 */
export const SYNC_ERROR_CODE = {
    authRequired: 'bili_auth_required',
    throttled: 'upstream_throttled',
    network: 'network_error',
    baselineMismatch: 'baseline_mismatch',
    movePrecondition: 'move_precondition_failed',
    business: 'upstream_business_error'
}

export const SYNC_RUN_ALREADY_RUNNING = 'sync_run_already_running'
export const SYNC_IMPORT_RUNNING = 'import_running'
export const SYNC_INTENT_NOT_FOUND = 'sync_intent_not_found'
export const SYNC_INTENT_NOT_ACTIONABLE = 'sync_intent_not_actionable'
export const SYNC_FOLDER_NOT_FOUND = 'folder_not_found'
export const SYNC_NOTHING_TO_CHANGE = 'nothing_to_change'
export const SYNC_REBASE_REFRESH_FAILED = 'rebase_refresh_failed'
export const SYNC_TARGET_FOLDER_REQUIRED = 'target_folder_required'
export const SYNC_ITEM_REQUIRED = 'item_required'
export const SYNC_SAME_FOLDER = 'same_folder'
export const SYNC_ITEM_NOT_IN_SOURCE = 'item_not_in_source'
export const SYNC_UNSUPPORTED_OP_TYPE = 'unsupported_op_type'

/** 列表 status 查询别名 → 实际 status 集合。 */
export function resolveSyncIntentStatusFilter(status) {
    if (!status) {
        return null
    }

    if (status === 'pending') {
        return [SYNC_INTENT_STATUS.pending, SYNC_INTENT_STATUS.running]
    }

    if (status === 'history') {
        return [SYNC_INTENT_STATUS.succeeded, SYNC_INTENT_STATUS.cancelled]
    }

    const allowed = new Set(Object.values(SYNC_INTENT_STATUS))
    return allowed.has(status) ? [status] : null
}

/**
 * 校验 rename_folder 的入参。intro / privacy 未传表示「不改」，执行时从当前快照补全。
 */
export function parseRenameFolderInput(input = {}) {
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!title) {
        return { error: 'title_required' }
    }

    const payload = { title }

    if (input.intro !== undefined) {
        payload.intro = String(input.intro)
    }

    if (input.privacy !== undefined) {
        const privacy = Number(input.privacy)
        if (privacy !== 0 && privacy !== 1) {
            return { error: 'invalid_privacy' }
        }
        payload.privacy = privacy
    }

    return { value: payload }
}

/** move 入队：源夹 folderId、目标夹 targetFolderId、收藏项 itemId。 */
export function parseMoveInput(input = {}) {
    const folderId = typeof input.folderId === 'string' ? input.folderId.trim() : ''
    const targetFolderId = typeof input.targetFolderId === 'string' ? input.targetFolderId.trim() : ''
    const itemId = typeof input.itemId === 'string' ? input.itemId.trim() : ''

    if (!folderId || !targetFolderId || !itemId) {
        if (!targetFolderId) {
            return { error: SYNC_TARGET_FOLDER_REQUIRED }
        }

        if (!itemId) {
            return { error: SYNC_ITEM_REQUIRED }
        }

        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    if (folderId === targetFolderId) {
        return { error: SYNC_SAME_FOLDER }
    }

    return { value: { folderId, targetFolderId, itemId } }
}

/** remove 入队：源夹 folderId、收藏项 itemId。 */
export function parseRemoveInput(input = {}) {
    const folderId = typeof input.folderId === 'string' ? input.folderId.trim() : ''
    const itemId = typeof input.itemId === 'string' ? input.itemId.trim() : ''

    if (!itemId) {
        return { error: SYNC_ITEM_REQUIRED }
    }

    if (!folderId) {
        return { error: SYNC_FOLDER_NOT_FOUND }
    }

    return { value: { folderId, itemId } }
}