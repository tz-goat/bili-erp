/**
 * PROTOTYPE ONLY — 内存假数据，用来看同步中心长什么样。
 * Question: 单列表（无 Tab）的三种信息架构，哪种更贴「待同步 / 冲突 / 失败 / 历史」？
 */

export type PrototypeIntentStatus =
    | 'pending'
    | 'running'
    | 'conflict'
    | 'failed'
    | 'succeeded'
    | 'cancelled'

export type PrototypeIntent = {
    id: string
    opType: 'rename_folder'
    status: PrototypeIntentStatus
    folderTitle: string
    targetTitle: string
    baselineTitle: string
    attemptCount: number
    lastErrorMessage: string | null
    createdAt: string
    finishedAt: string | null
}

export const MOCK_INTENTS: PrototypeIntent[] = [
    {
        id: 'intent_pending_1',
        opType: 'rename_folder',
        status: 'pending',
        folderTitle: 'Progress6-测试收藏夹',
        targetTitle: 'Progress6-测试收藏夹-改名验证',
        baselineTitle: 'Progress6-测试收藏夹',
        attemptCount: 0,
        lastErrorMessage: null,
        createdAt: '2026-12-07 10:01:00',
        finishedAt: null
    },
    {
        id: 'intent_running_1',
        opType: 'rename_folder',
        status: 'running',
        folderTitle: '稍后再看转存夹',
        targetTitle: '稍后再看-归档',
        baselineTitle: '稍后再看转存夹',
        attemptCount: 1,
        lastErrorMessage: null,
        createdAt: '2026-12-07 09:58:00',
        finishedAt: null
    },
    {
        id: 'intent_conflict_1',
        opType: 'rename_folder',
        status: 'conflict',
        folderTitle: 'Progress6-外部改名',
        targetTitle: 'Progress6-测试收藏夹-冲突验证',
        baselineTitle: 'Progress6-测试收藏夹',
        attemptCount: 1,
        lastErrorMessage: '远端标题「Progress6-外部改名」与基线「Progress6-测试收藏夹」不一致，已停手',
        createdAt: '2026-12-07 09:40:00',
        finishedAt: '2026-12-07 09:40:12'
    },
    {
        id: 'intent_failed_1',
        opType: 'rename_folder',
        status: 'failed',
        folderTitle: '算法专题',
        targetTitle: '算法·精选',
        baselineTitle: '算法专题',
        attemptCount: 1,
        lastErrorMessage: '上游限流，请稍后再试',
        createdAt: '2026-12-06 22:10:00',
        finishedAt: '2026-12-06 22:10:05'
    },
    {
        id: 'intent_ok_1',
        opType: 'rename_folder',
        status: 'succeeded',
        folderTitle: 'Progress6-测试收藏夹',
        targetTitle: 'Progress6-测试收藏夹',
        baselineTitle: 'Progress6-测试收藏夹-改名验证',
        attemptCount: 1,
        lastErrorMessage: null,
        createdAt: '2026-12-04 14:30:00',
        finishedAt: '2026-12-04 14:30:04'
    },
    {
        id: 'intent_cancel_1',
        opType: 'rename_folder',
        status: 'cancelled',
        folderTitle: '临时夹',
        targetTitle: '临时夹-废弃名',
        baselineTitle: '临时夹',
        attemptCount: 0,
        lastErrorMessage: null,
        createdAt: '2026-12-03 18:00:00',
        finishedAt: '2026-12-03 18:05:00'
    }
]

export const STATUS_LABEL: Record<PrototypeIntentStatus, string> = {
    pending: '待同步',
    running: '执行中',
    conflict: '冲突',
    failed: '失败',
    succeeded: '成功',
    cancelled: '已取消'
}

export const STATUS_COLOR: Record<PrototypeIntentStatus, string> = {
    pending: 'processing',
    running: 'blue',
    conflict: 'warning',
    failed: 'error',
    succeeded: 'success',
    cancelled: 'default'
}
