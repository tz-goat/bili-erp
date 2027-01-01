export const PLAYBACK_QUEUE_MAX_ITEMS = 20
export const PLAYBACK_PREVIEW_TTL_MS = 5 * 60 * 1000
export const PLAYBACK_FOLDER_TITLE = '今日放映'

export const PLAYBACK_PREVIEW_EXPIRED = 'playback_preview_expired'
export const PLAYBACK_PREVIEW_NOT_FOUND = 'playback_preview_not_found'
export const PLAYBACK_QUEUE_INVALID = 'playback_queue_invalid'
export const PLAYBACK_RUN_NOT_FOUND = 'playback_run_not_found'
export const PLAYBACK_PLATFORM_BUSY = 'playback_platform_busy'
export const PLAYBACK_BASELINE_CHANGED = 'playback_baseline_changed'
export const PLAYBACK_BIND_CONFLICT = 'playback_bind_conflict'

export const PLAYBACK_RUN_STATUS = {
    pending: 'pending',
    running: 'running',
    succeeded: 'succeeded',
    failed: 'failed',
    needsReview: 'needs_review'
}