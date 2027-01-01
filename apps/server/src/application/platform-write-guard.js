import { getDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { SYNC_RUN_ALREADY_RUNNING, SYNC_IMPORT_RUNNING } from '../domain/sync-intent.js'

let playbackSyncActive = false
let syncExecutorActive = false

export function setSyncExecutorActive(active) {
    syncExecutorActive = Boolean(active)
}

export function isSyncExecutorActive() {
    return syncExecutorActive
}

export function setPlaybackSyncActive(active) {
    playbackSyncActive = Boolean(active)
}

export function isPlaybackSyncActive() {
    return playbackSyncActive
}

function hasRunningImport() {
    const row = getDatabase().prepare(`
        SELECT 1 AS hit FROM ${TABLES.importRuns}
        WHERE status = 'running'
        LIMIT 1
    `).get()

    return Boolean(row)
}

export function assertPlatformWriteAvailable() {
    if (playbackSyncActive) {
        return { error: 'playback_sync_running' }
    }

    if (syncExecutorActive) {
        return { error: SYNC_RUN_ALREADY_RUNNING }
    }

    if (hasRunningImport()) {
        return { error: SYNC_IMPORT_RUNNING }
    }

    return { ok: true }
}