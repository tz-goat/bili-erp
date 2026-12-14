import { Button, message, notification } from 'antd'

import { ApiError } from '../../api/client'
import { runPendingSyncIntents } from '../../api/sync-intents'

export type SyncRunFeedbackKind = 'succeeded' | 'stopped' | 'busy' | 'error'

type TriggerOptions = {
    /** 本轮全部成功时回调（例如刷新侧栏标题） */
    onSucceeded?: () => void
}

/**
 * 产品路径共用：入队后立刻跑整队 FIFO，并用页内反馈报结果。
 * API 仍是「创建只入队」；自动 run 只发生在调用本函数的 UI 路径。
 */
export async function triggerSyncRunWithFeedback(options: TriggerOptions = {}): Promise<SyncRunFeedbackKind> {
    try {
        const result = await runPendingSyncIntents()

        if (result.stopped) {
            if (result.conflict > 0 && result.stopReason === 'move_precondition_failed') {
                notifyGoSyncCenter({
                    title: '同步冲突',
                    description: '源夹和目标夹都没有该视频，请刷新当前收藏夹。'
                })
                return 'stopped'
            }

            const failedOrConflict = result.failed > 0 || result.conflict > 0
            if (failedOrConflict) {
                notifyGoSyncCenter({
                    title: result.conflict > 0 ? '同步冲突' : '同步失败',
                    description:
                        `成功 ${result.succeeded} / 失败 ${result.failed} / 冲突 ${result.conflict}` +
                        (result.stopReason ? `（${result.stopReason}）` : '') +
                        '。可在同步中心重试或刷新基线。'
                })
            } else {
                message.warning(
                    `同步中止：成功 ${result.succeeded}` + (result.stopReason ? `（${result.stopReason}）` : '')
                )
            }
            return 'stopped'
        }

        message.success(result.succeeded > 0 ? `同步成功（${result.succeeded}）` : '没有待同步项')
        options.onSucceeded?.()
        return 'succeeded'
    } catch (error) {
        if (isBusySyncError(error)) {
            message.info('已入队，当前有同步或导入在跑，请稍后到同步中心执行')
            return 'busy'
        }

        notifyGoSyncCenter({
            title: '同步失败',
            description: describeSyncError(error, '写回执行失败')
        })
        return 'error'
    }
}

function isBusySyncError(error: unknown) {
    if (!(error instanceof ApiError) || !error.payload || typeof error.payload !== 'object') {
        return false
    }
    const code = (error.payload as { error?: string }).error
    return code === 'sync_run_already_running' || code === 'import_running'
}

function notifyGoSyncCenter({ title, description }: { title: string; description: string }) {
    notification.warning({
        message: title,
        description,
        btn: (
            <Button type="primary" size="small" href="/sync">
                去同步中心
            </Button>
        ),
        duration: 6
    })
}

export function describeSyncError(error: unknown, fallback: string) {
    if (error instanceof ApiError && error.payload && typeof error.payload === 'object') {
        const payload = error.payload as { error?: string; message?: string }
        return payload.message || payload.error || fallback
    }
    if (error instanceof Error) {
        return error.message
    }
    return fallback
}
