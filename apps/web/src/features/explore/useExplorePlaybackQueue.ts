import { useCallback, useMemo, useState } from 'react'

import type { ExploreItem } from '../../api/explore'

const QUEUE_MAX = 20

export type QueuedExploreItem = ExploreItem

export function formatQueueDuration(totalSeconds: number) {
    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
        return '0:00'
    }

    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }

    return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function isSelectable(item: ExploreItem) {
    return Boolean(item.sourceBvid?.trim()) && item.durationSeconds > 0 && item.title.trim()
}

export function useExplorePlaybackQueue() {
    const [queue, setQueue] = useState<QueuedExploreItem[]>([])

    const queueIds = useMemo(() => new Set(queue.map((item) => item.id)), [queue])
    const totalDurationSeconds = useMemo(
        () => queue.reduce((sum, item) => sum + item.durationSeconds, 0),
        [queue]
    )

    const toggleItem = useCallback((item: ExploreItem) => {
        if (!isSelectable(item)) {
            return { ok: false as const, reason: 'invalid_item' as const }
        }

        let blocked = false

        setQueue((current) => {
            if (current.some((entry) => entry.id === item.id)) {
                return current.filter((entry) => entry.id !== item.id)
            }

            if (current.length >= QUEUE_MAX) {
                blocked = true
                return current
            }

            return [...current, item]
        })

        if (blocked) {
            return { ok: false as const, reason: 'queue_full' as const }
        }

        return { ok: true as const }
    }, [])

    const removeItem = useCallback((itemId: string) => {
        setQueue((current) => current.filter((entry) => entry.id !== itemId))
    }, [])

    const moveItem = useCallback((itemId: string, direction: 'up' | 'down') => {
        setQueue((current) => {
            const index = current.findIndex((entry) => entry.id === itemId)

            if (index < 0) {
                return current
            }

            const target = direction === 'up' ? index - 1 : index + 1

            if (target < 0 || target >= current.length) {
                return current
            }

            const next = [...current]
            const [row] = next.splice(index, 1)
            next.splice(target, 0, row)
            return next
        })
    }, [])

    const clearQueue = useCallback(() => {
        setQueue([])
    }, [])

    return {
        queue,
        queueIds,
        totalDurationSeconds,
        durationLabel: formatQueueDuration(totalDurationSeconds),
        toggleItem,
        removeItem,
        moveItem,
        clearQueue,
        isSelectable,
        queueMax: QUEUE_MAX
    }
}