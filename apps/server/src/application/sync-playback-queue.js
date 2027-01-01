import crypto from 'node:crypto'

import {
    addFolder,
    batchRemoveResources,
    dealAddToFolder,
    isBiliAlreadyFavError,
    sortFolderResources
} from '../adapters/bili/fav-write.js'
import {
    fetchAllFolderItems,
    fetchAllMedialistFolderItems,
    fetchFolderInfo
} from '../adapters/bili/folders.js'
import { WATCH_LATER_STATUS } from '../domain/watch-later.js'
import { fetchLoginMid } from '../adapters/bili/passport-client.js'
import { getActiveCookieHeader } from '../adapters/bili/credentials.js'
import { migrateDatabase, getDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { INVALID_SAMPLE_TITLE } from '../domain/agent-classify.js'
import { avidListsMatch, computeMemberDiff, computeSortSegments } from '../domain/playback-diff.js'
import {
    PLAYBACK_BASELINE_CHANGED,
    PLAYBACK_BIND_CONFLICT,
    PLAYBACK_FOLDER_TITLE,
    PLAYBACK_PLATFORM_BUSY,
    PLAYBACK_PREVIEW_EXPIRED,
    PLAYBACK_PREVIEW_NOT_FOUND,
    PLAYBACK_PREVIEW_TTL_MS,
    PLAYBACK_QUEUE_INVALID,
    PLAYBACK_QUEUE_MAX_ITEMS,
    PLAYBACK_RUN_NOT_FOUND,
    PLAYBACK_RUN_STATUS
} from '../domain/playback-queue.js'
import {
    assertPlatformWriteAvailable,
    isPlaybackSyncActive,
    setPlaybackSyncActive
} from './platform-write-guard.js'
import {
    buildExcludeBindings,
    buildInBindings,
    buildMembershipSql,
    getPlaybackBinding,
    resolveExploreMid
} from './explore-inventory-core.js'

const defaultWriter = {
    addFolder,
    dealAddToFolder,
    batchRemoveResources,
    sortFolderResources,
    fetchFolderInfo,
    readFolderAvids: async (mediaId) => readFolderAvidsInOrder(mediaId),
    readMedialistAvids: fetchAllMedialistFolderItems,
    fetchLoginMid
}

export async function createPlaybackPreview({ itemIds = [], mid } = {}) {
    migrateDatabase()

    const sourceMid = resolveExploreMid(mid)
    const validation = validateQueueItemIds(itemIds, sourceMid)

    if (validation.error) {
        return validation
    }

    const snapshot = validation.items
    const binding = getPlaybackBinding(sourceMid)
    const remoteAvids = binding
        ? await defaultWriter.readFolderAvids(binding.source_media_id)
        : []
    const targetAvids = snapshot.map((item) => item.avid)
    const diff = buildDiffView(remoteAvids, targetAvids)
    const previewId = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + PLAYBACK_PREVIEW_TTL_MS).toISOString()
    const now = new Date().toISOString()

    getDatabase().prepare(`
        INSERT INTO ${TABLES.explorePlaybackPreviews} (
            id, source_mid, item_ids_json, snapshot_json, remote_baseline_json, diff_json, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        previewId,
        sourceMid,
        JSON.stringify(snapshot.map((item) => item.id)),
        JSON.stringify(snapshot),
        JSON.stringify(remoteAvids),
        JSON.stringify(diff),
        expiresAt,
        now
    )

    return {
        previewId,
        expiresAt,
        isFirstBind: !binding,
        folderTitle: PLAYBACK_FOLDER_TITLE,
        totalDurationSeconds: snapshot.reduce((sum, item) => sum + item.durationSeconds, 0),
        items: snapshot,
        diff
    }
}

export async function confirmPlaybackPreview({ previewId } = {}, { writer = defaultWriter } = {}) {
    migrateDatabase()

    const preview = loadPreview(previewId)

    if (!preview) {
        return { error: PLAYBACK_PREVIEW_NOT_FOUND }
    }

    if (new Date(preview.expires_at).getTime() < Date.now()) {
        return { error: PLAYBACK_PREVIEW_EXPIRED }
    }

    const busy = assertPlatformWriteAvailable()

    if (busy.error) {
        return { error: PLAYBACK_PLATFORM_BUSY, reason: busy.error }
    }

    const existingRun = getDatabase().prepare(`
        SELECT id, status FROM ${TABLES.explorePlaybackRuns} WHERE preview_id = ?
    `).get(previewId)

    if (existingRun) {
        return { runId: existingRun.id, status: existingRun.status, reused: true }
    }

    const runId = crypto.randomUUID()
    const now = new Date().toISOString()

    getDatabase().prepare(`
        INSERT INTO ${TABLES.explorePlaybackRuns} (
            id, preview_id, source_mid, status, phase, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(runId, previewId, preview.source_mid, PLAYBACK_RUN_STATUS.pending, 'queued', now, now)

    void executePlaybackRun({ runId, previewId, writer }).catch(() => {})

    return { runId, status: PLAYBACK_RUN_STATUS.pending, accepted: true }
}

export function getPlaybackRunStatus(runId) {
    migrateDatabase()

    const row = getDatabase().prepare(`
        SELECT id, preview_id, source_mid, status, phase, playlist_url, error_message, writes_json, updated_at
        FROM ${TABLES.explorePlaybackRuns}
        WHERE id = ?
    `).get(runId)

    if (!row) {
        return { error: PLAYBACK_RUN_NOT_FOUND }
    }

    return {
        runId: row.id,
        previewId: row.preview_id,
        status: row.status,
        phase: row.phase,
        playlistUrl: row.playlist_url,
        errorMessage: row.error_message,
        writes: row.writes_json ? JSON.parse(row.writes_json) : [],
        updatedAt: row.updated_at
    }
}

async function executePlaybackRun({ runId, previewId, writer }) {
    if (isPlaybackSyncActive()) {
        markRunFailed(runId, 'playback_sync_running', PLAYBACK_RUN_STATUS.needsReview)
        return
    }

    setPlaybackSyncActive(true)

    try {
        updateRun(runId, { status: PLAYBACK_RUN_STATUS.running, phase: 'validating' })

        const preview = loadPreview(previewId)

        if (!preview || new Date(preview.expires_at).getTime() < Date.now()) {
            markRunFailed(runId, PLAYBACK_PREVIEW_EXPIRED)
            return
        }

        const snapshot = JSON.parse(preview.snapshot_json)
        const baseline = JSON.parse(preview.remote_baseline_json)
        const loginMid = await writer.fetchLoginMid(getActiveCookieHeader())

        if (String(loginMid) !== String(preview.source_mid)) {
            markRunFailed(runId, PLAYBACK_BIND_CONFLICT, PLAYBACK_RUN_STATUS.needsReview)
            return
        }

        let binding = getPlaybackBinding(preview.source_mid)
        const writes = []

        if (!binding) {
            updateRun(runId, { phase: 'creating_folder' })
            const created = await writer.addFolder({ title: PLAYBACK_FOLDER_TITLE, privacy: 1, intro: '' })
            const mediaId = String(created.id)
            const info = await writer.fetchFolderInfo(mediaId)
            assertPlaybackFolder(info, preview.source_mid)

            const now = new Date().toISOString()
            getDatabase().prepare(`
                INSERT INTO ${TABLES.explorePlaybackBindings} (
                    source_mid, source_media_id, local_folder_id, title, bind_state, created_at, updated_at
                ) VALUES (?, ?, NULL, ?, 'bound', ?, ?)
            `).run(preview.source_mid, mediaId, PLAYBACK_FOLDER_TITLE, now, now)
            writes.push({ action: 'folder/add', mediaId })
            binding = getPlaybackBinding(preview.source_mid)
        }

        const mediaId = binding.source_media_id
        const currentRemote = await writer.readFolderAvids(mediaId)

        if (!avidListsMatch(currentRemote, baseline) && baseline.length > 0) {
            markRunFailed(runId, PLAYBACK_BASELINE_CHANGED, PLAYBACK_RUN_STATUS.needsReview)
            return
        }

        const targetAvids = snapshot.map((item) => item.avid)
        const diff = computeMemberDiff(currentRemote, targetAvids)

        if (diff.add.length > 0) {
            updateRun(runId, { phase: 'adding' })

            for (const avid of diff.add) {
                try {
                    await writer.dealAddToFolder({ avid, mediaId })
                    writes.push({ action: 'deal', avid })
                } catch (error) {
                    if (!isBiliAlreadyFavError(error)) {
                        throw error
                    }

                    writes.push({ action: 'deal', avid, skipped: 'already_fav' })
                }
            }
        }

        let afterAdd = await writer.readFolderAvids(mediaId)

        if (diff.remove.length > 0) {
            updateRun(runId, { phase: 'removing' })
            await writer.batchRemoveResources({ mediaId, avids: diff.remove })
            writes.push({ action: 'batch-del', avids: diff.remove })
            afterAdd = await writer.readFolderAvids(mediaId)
        }

        if (!avidListsMatch(afterAdd, targetAvids)) {
            updateRun(runId, { phase: 'sorting' })
            const segments = computeSortSegments(afterAdd, targetAvids)

            if (segments.length > 0) {
                await writer.sortFolderResources({ mediaId, sort: segments.join(',') })
                writes.push({ action: 'sort', segments })
            }
        }

        const folderOrder = await writer.readFolderAvids(mediaId)
        const playlistOrder = await writer.readMedialistAvids(mediaId)

        if (!avidListsMatch(folderOrder, targetAvids) || !avidListsMatch(playlistOrder, targetAvids)) {
            markRunFailed(runId, 'verification_failed', PLAYBACK_RUN_STATUS.needsReview, { writes })
            return
        }

        const playlistUrl = `https://www.bilibili.com/list/ml${mediaId}`
        updateRun(runId, {
            status: PLAYBACK_RUN_STATUS.succeeded,
            phase: 'done',
            playlistUrl,
            writes
        })
    } catch (error) {
        markRunFailed(runId, error.message, PLAYBACK_RUN_STATUS.failed)
    } finally {
        setPlaybackSyncActive(false)
    }
}

function validateQueueItemIds(itemIds, sourceMid) {
    const normalizedIds = []

    for (const rawId of itemIds) {
        if (typeof rawId !== 'string' || !rawId.trim()) {
            return { error: PLAYBACK_QUEUE_INVALID, reason: 'empty_item_id' }
        }

        if (normalizedIds.includes(rawId)) {
            continue
        }

        normalizedIds.push(rawId)
    }

    if (normalizedIds.length === 0) {
        return { error: PLAYBACK_QUEUE_INVALID, reason: 'empty_queue' }
    }

    if (normalizedIds.length > PLAYBACK_QUEUE_MAX_ITEMS) {
        return { error: PLAYBACK_QUEUE_INVALID, reason: 'too_many_items' }
    }

    const items = loadQueueItems(normalizedIds, sourceMid)

    if (items.length !== normalizedIds.length) {
        return { error: PLAYBACK_QUEUE_INVALID, reason: 'item_out_of_scope' }
    }

    return { items }
}

function loadQueueItems(itemIds, sourceMid) {
    const { inventoryCte } = buildMembershipSql({ excludeSourceFolderIds: [] })
    const { placeholders, bindings } = buildInBindings(itemIds, 'item')
    const database = getDatabase()

    const rows = database.prepare(`
        WITH ${inventoryCte}
        SELECT
            i.id,
            i.source_video_id,
            i.source_bvid,
            i.title,
            i.upper_name,
            i.duration_seconds
        FROM item_inventory AS inv
        JOIN ${TABLES.sourceItems} AS i ON i.id = inv.item_id
        WHERE i.id IN (${placeholders})
          AND TRIM(i.title) != ''
          AND i.title != $invalidTitle
          AND i.source_bvid IS NOT NULL
          AND TRIM(i.source_bvid) != ''
          AND i.duration_seconds > 0
    `).all({
        sourceMid,
        pendingStatus: WATCH_LATER_STATUS.pending,
        ...buildExcludeBindings([]),
        ...bindings,
        invalidTitle: INVALID_SAMPLE_TITLE
    })

    const byId = new Map(rows.map((row) => [row.id, row]))

    return itemIds.flatMap((id) => {
        const row = byId.get(id)

        if (!row) {
            return []
        }

        return [{
            id: row.id,
            avid: String(row.source_video_id),
            sourceBvid: row.source_bvid,
            title: row.title,
            upperName: row.upper_name,
            durationSeconds: Number(row.duration_seconds) || 0
        }]
    })
}

async function readFolderAvidsInOrder(mediaId) {
    const medias = await fetchAllFolderItems(mediaId)
    return medias.map((media) => String(media.id))
}

function loadPreview(previewId) {
    return getDatabase().prepare(`
        SELECT *
        FROM ${TABLES.explorePlaybackPreviews}
        WHERE id = ?
    `).get(previewId)
}

function buildDiffView(remoteAvids, targetAvids) {
    const diff = computeMemberDiff(remoteAvids, targetAvids)
    return {
        addAvids: diff.add,
        removeAvids: diff.remove,
        willSort: !diff.sameMembers || !avidListsMatch(remoteAvids, targetAvids),
        zeroWrite: diff.sameMembers && avidListsMatch(remoteAvids, targetAvids)
    }
}

function assertPlaybackFolder(info, sourceMid) {
    if (String(info.mid) !== String(sourceMid)) {
        throw new Error(PLAYBACK_BIND_CONFLICT)
    }

    if ((Number(info.attr) & 1) !== 1) {
        throw new Error(PLAYBACK_BIND_CONFLICT)
    }
}

function updateRun(runId, { status, phase, playlistUrl, writes, errorMessage }) {
    const now = new Date().toISOString()
    const current = getDatabase().prepare(`SELECT * FROM ${TABLES.explorePlaybackRuns} WHERE id = ?`).get(runId)

    getDatabase().prepare(`
        UPDATE ${TABLES.explorePlaybackRuns}
        SET status = $status,
            phase = $phase,
            playlist_url = $playlistUrl,
            error_message = $errorMessage,
            writes_json = $writesJson,
            updated_at = $updatedAt
        WHERE id = $runId
    `).run({
        runId,
        status: status ?? current.status,
        phase: phase ?? current.phase,
        playlistUrl: playlistUrl ?? current.playlist_url,
        errorMessage: errorMessage ?? current.error_message,
        writesJson: writes ? JSON.stringify(writes) : current.writes_json,
        updatedAt: now
    })
}

function markRunFailed(runId, message, status = PLAYBACK_RUN_STATUS.failed, { writes } = {}) {
    updateRun(runId, {
        status,
        phase: 'failed',
        errorMessage: message,
        writes
    })
}

export { executePlaybackRun, validateQueueItemIds, buildDiffView }