import { request } from './client'

export type ExploreSource = {
    type: 'folder' | 'watch_later'
    folderId: string | null
    folderTitle: string
    favTime: string | null
}

export type ExploreItem = {
    id: string
    sourceBvid: string | null
    title: string
    upper: { name: string | null }
    durationSeconds: number
    durationLabel: string
    favTime: string | null
    sources: ExploreSource[]
    bilibiliUrl: string | null
}

export type ExplorePagination = {
    page: number
    pageSize: number
    total: number
    totalPages: number
    hasNextPage: boolean
    hasPreviousPage: boolean
}

export type ExploreSearchResponse = {
    items: ExploreItem[]
    pagination: ExplorePagination
}

export type ExploreDailyRediscoveryResponse = {
    dayKey: string
    items: ExploreItem[]
}

export type ExploreSearchParams = {
    q?: string
    page?: number
    pageSize?: number
    folderId?: string
    watchLater?: boolean
    upper?: string
    durationMin?: number
    durationMax?: number
    favFrom?: string
    favTo?: string
}

function toQuery(params: ExploreSearchParams) {
    const query = new URLSearchParams()

    if (params.q?.trim()) {
        query.set('q', params.q.trim())
    }

    if (params.page != null) {
        query.set('page', String(params.page))
    }

    if (params.pageSize != null) {
        query.set('pageSize', String(params.pageSize))
    }

    if (params.folderId) {
        query.set('folderId', params.folderId)
    }

    if (params.watchLater) {
        query.set('watchLater', 'true')
    }

    if (params.upper?.trim()) {
        query.set('upper', params.upper.trim())
    }

    if (params.durationMin != null) {
        query.set('durationMin', String(params.durationMin))
    }

    if (params.durationMax != null) {
        query.set('durationMax', String(params.durationMax))
    }

    if (params.favFrom) {
        query.set('favFrom', params.favFrom)
    }

    if (params.favTo) {
        query.set('favTo', params.favTo)
    }

    return query.toString()
}

export function fetchExploreSearch(params: ExploreSearchParams) {
    const suffix = toQuery(params)
    return request<ExploreSearchResponse>(`/api/explore/search${suffix ? `?${suffix}` : ''}`)
}

export function fetchDailyRediscovery() {
    return request<ExploreDailyRediscoveryResponse>('/api/explore/daily-rediscovery', { method: 'POST' })
}

export type PlaybackDiff = {
    addAvids: string[]
    removeAvids: string[]
    willSort: boolean
    zeroWrite: boolean
}

export type PlaybackQueueItem = {
    id: string
    avid: string
    sourceBvid: string
    title: string
    upperName: string
    durationSeconds: number
}

export type PlaybackPreviewResponse = {
    previewId: string
    expiresAt: string
    isFirstBind: boolean
    folderTitle: string
    totalDurationSeconds: number
    items: PlaybackQueueItem[]
    diff: PlaybackDiff
    error?: string
    reason?: string
}

export type PlaybackConfirmResponse = {
    runId: string
    status: string
    accepted?: boolean
    reused?: boolean
    error?: string
    reason?: string
}

export type PlaybackStatusResponse = {
    runId: string
    status: string
    phase: string | null
    playlistUrl: string | null
    errorMessage: string | null
    writes: unknown[]
    updatedAt: string
    error?: string
}

export function postPlaybackPreview(itemIds: string[]) {
    return request<PlaybackPreviewResponse>('/api/explore/playback/preview', {
        method: 'POST',
        body: JSON.stringify({ itemIds })
    })
}

export function postPlaybackConfirm(previewId: string) {
    return request<PlaybackConfirmResponse>('/api/explore/playback/confirm', {
        method: 'POST',
        body: JSON.stringify({ previewId })
    })
}

export function fetchPlaybackStatus(runId: string) {
    return request<PlaybackStatusResponse>(`/api/explore/playback/status/${runId}`)
}