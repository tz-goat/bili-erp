import { request } from './client'

export type SyncIntentStatus = 'pending' | 'running' | 'conflict' | 'failed' | 'succeeded' | 'cancelled'

export type SyncIntentOpType = 'rename_folder' | 'move' | 'remove' | 'import_all'

export type SyncCenterItemKind = 'intent' | 'import'

export type SyncIntentItem = {
    kind?: SyncCenterItemKind
    id: string
    opType: SyncIntentOpType | (string & {})
    status: SyncIntentStatus
    resolution: string | null
    folderId: string | null
    itemId?: string | null
    itemTitle?: string | null
    /** 意图创建时的基线名（历史展示用，不随活数据变） */
    folderTitle: string | null
    /** 当前 source_folders.title（活数据，可选） */
    currentFolderTitle?: string | null
    targetTitle: string | null
    baselineTitle: string | null
    attemptCount: number
    lastErrorMessage: string | null
    createdAt: string
    updatedAt: string
    finishedAt: string | null
}

export function listSyncIntents(params?: { status?: string; limit?: number }) {
    const query = new URLSearchParams()
    if (params?.status) {
        query.set('status', params.status)
    }
    if (params?.limit != null) {
        query.set('limit', String(params.limit))
    }
    const suffix = query.toString() ? `?${query}` : ''
    return request<{ items: SyncIntentItem[] }>(`/api/sync-intents${suffix}`)
}

export function createRenameFolderIntent(body: { folderId: string; title: string }) {
    return request<{ created: boolean; intentId: string }>('/api/sync-intents', {
        method: 'POST',
        body: JSON.stringify(body)
    })
}

export function createMoveIntent(body: { folderId: string; targetFolderId: string; itemId: string }) {
    return request<{ created: boolean; intentId: string }>('/api/sync-intents', {
        method: 'POST',
        body: JSON.stringify({ ...body, opType: 'move' })
    })
}

export function createRemoveIntent(body: { folderId: string; itemId: string }) {
    return request<{ created: boolean; intentId: string }>('/api/sync-intents', {
        method: 'POST',
        body: JSON.stringify({ ...body, opType: 'remove' })
    })
}

export function runPendingSyncIntents() {
    return request<{
        succeeded: number
        failed: number
        conflict: number
        stopped: boolean
        stopReason: string | null
    }>('/api/sync-intents/run', { method: 'POST' })
}

export function retrySyncIntent(intentId: string) {
    return request<{ ok: boolean; intentId: string }>(`/api/sync-intents/${intentId}/retry`, {
        method: 'POST'
    })
}

export function cancelSyncIntent(intentId: string) {
    return request<{ ok: boolean; intentId: string }>(`/api/sync-intents/${intentId}/cancel`, {
        method: 'POST'
    })
}

export function rebaseSyncIntent(intentId: string) {
    return request<{
        ok: boolean
        cancelledIntentId: string
        newIntentId: string
        remoteTitle: string | null
    }>(`/api/sync-intents/${intentId}/rebase`, { method: 'POST' })
}
