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