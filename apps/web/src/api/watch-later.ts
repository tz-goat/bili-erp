import { request } from './client'

export type WatchLaterTransferResult = {
    itemId: string
    watchLater: {
        status: 'pending' | 'transferred' | 'deferred' | 'removed'
        targetFolderId: string | null
        targetFolderTitle: string | null
        note: string
        processedAt: string | null
        updatedAt: string | null
    }
}

/** 本地转存：只写 watch_later_state，不写回 B 站。 */
/** 本地删除：只写 watch_later_state，不写回 B 站。 */
export function removeWatchLaterItem(itemId: string) {
    return request<WatchLaterTransferResult>(`/api/watch-later/${encodeURIComponent(itemId)}/remove`, {
        method: 'PUT'
    })
}

export function transferWatchLaterItem(itemId: string, payload: { targetFolderId: string }) {
    return request<WatchLaterTransferResult>(
        `/api/watch-later/${encodeURIComponent(itemId)}/transfer`,
        {
            method: 'PUT',
            body: JSON.stringify(payload)
        }
    )
}
