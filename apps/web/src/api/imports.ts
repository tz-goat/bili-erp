import { ApiError, request } from './client'
import type { ImportRunDetail, ImportRunSummary } from './types'

/**
 * 冷启动判定直接复用最近一次导入 run：
 * 404 表示从未导入过，调用方据此进入初始化提示；
 * 其余非 2xx 仍按真正错误抛出，避免把网络故障误判成冷启动。
 */
export async function fetchLatestImportRun() {
    try {
        return await request<ImportRunDetail>('/api/imports/latest')
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
            return null
        }

        throw error
    }
}

export type ImportScope = 'folders' | 'watch_later' | 'all'

/** 触发一次来源导入，默认拉收藏夹 + 稍后再看；成功后立刻回 runId 给前端进入轮询。 */
export function startImport(scope: ImportScope = 'all') {
    return request<ImportRunSummary>('/api/imports', {
        method: 'POST',
        body: JSON.stringify({ scope })
    })
}

/** 导入进度轮询直接读 run 资源，不额外发明一套专用状态接口。 */
export function fetchImportRun(runId: string) {
    return request<ImportRunDetail>(`/api/imports/${encodeURIComponent(runId)}`)
}

export type ImportScheduleInfo = {
    at: string
    timeZone: string
    running: boolean
    last: {
        runId: string
        status: 'succeeded' | 'failed'
        startedAt: string | null
        finishedAt: string | null
        errorMessage: string | null
    } | null
    nextAt: string | null
}

export function fetchImportSchedule() {
    return request<ImportScheduleInfo>('/api/imports/schedule')
}

export type FolderRefreshOutcome = 'ok' | 'ok_empty' | 'gone' | 'failed'

export type FolderRefreshResult = {
    runId: string
    folderId: string
    outcome: FolderRefreshOutcome
    itemCount: number
    startedAt: string
    finishedAt: string
    errorMessage: string | null
}

/** 单收藏夹刷新：同步执行，只读上游。 */
export function refreshFolder(folderId: string) {
    return request<FolderRefreshResult>(
        `/api/imports/folders/${encodeURIComponent(folderId)}/refresh`,
        { method: 'POST', body: JSON.stringify({}) }
    )
}
