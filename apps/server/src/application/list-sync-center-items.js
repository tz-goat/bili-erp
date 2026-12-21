import { getDatabase, migrateDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { DEFAULT_BILI_MID } from '../config/env.js'
import { IMPORT_STATUS } from '../domain/import.js'
import { resolveSyncIntentStatusFilter } from '../domain/sync-intent.js'
import { listSyncIntents } from './sync-executor.js'

const IMPORT_CONTENT_LABEL = '收藏夹 + 稍后再看'

/**
 * 同步中心统一列表：写回意图 + 全量导入 run，按 started_at 倒序。
 */
export function listSyncCenterItems({ status = null, limit = 100, mid = DEFAULT_BILI_MID } = {}) {
    migrateDatabase()

    const importStatuses = resolveImportRunsStatusFilter(status)
    const intentLimit = Math.min(Math.max(limit * 3, limit), 500)
    const intents = listSyncIntents({ status, limit: intentLimit }).map((item) => ({
        ...item,
        kind: 'intent'
    }))

    const imports =
        importStatuses === 'exclude'
            ? []
            : listFullImportRuns({ mid, statuses: importStatuses, limit: Math.max(limit, 50) }).map(
                  mapImportRunToCenterItem
              )

    return [...intents, ...imports]
        .sort((left, right) => {
            const byTime = String(right.createdAt).localeCompare(String(left.createdAt))
            return byTime !== 0 ? byTime : String(right.id).localeCompare(String(left.id))
        })
        .slice(0, limit)
}

function resolveImportRunsStatusFilter(status) {
    if (!status) {
        return null
    }

    if (status === 'pending' || status === 'conflict') {
        return 'exclude'
    }

    if (status === 'history') {
        return [IMPORT_STATUS.completed]
    }

    if (status === 'failed') {
        return [IMPORT_STATUS.failed]
    }

    if (status === 'running') {
        return [IMPORT_STATUS.running]
    }

    if (status === 'succeeded') {
        return [IMPORT_STATUS.completed]
    }

    // 与 intent 筛选一致时，仅当状态字面量能对应导入 run
    const intentStatuses = resolveSyncIntentStatusFilter(status)
    if (!intentStatuses) {
        return 'exclude'
    }

    return 'exclude'
}

function listFullImportRuns({ mid, statuses, limit }) {
    const statusClause = statuses
        ? `AND status IN (${statuses.map(() => '?').join(', ')})`
        : ''
    const params = statuses ? [mid, ...statuses] : [mid]

    return getDatabase().prepare(`
        SELECT id, status, started_at, finished_at, error_message
        FROM ${TABLES.importRuns}
        WHERE source_mid = ?
          AND target_folder_id IS NULL
          ${statusClause}
        ORDER BY started_at DESC, id DESC
        LIMIT ?
    `).all(...params, limit)
}

function mapImportRunToCenterItem(row) {
    const displayStatus =
        row.status === IMPORT_STATUS.completed ? 'succeeded' : row.status

    return {
        kind: 'import',
        id: row.id,
        opType: 'import_all',
        status: displayStatus,
        resolution: null,
        folderId: null,
        itemId: null,
        itemTitle: null,
        folderTitle: '全量导入',
        currentFolderTitle: null,
        targetTitle: IMPORT_CONTENT_LABEL,
        baselineTitle: null,
        attemptCount: 0,
        lastErrorMessage: readImportErrorMessage(row),
        createdAt: row.started_at,
        updatedAt: row.finished_at || row.started_at,
        finishedAt: row.finished_at
    }
}

function readImportErrorMessage(row) {
    if (row.status !== IMPORT_STATUS.failed) {
        return null
    }

    if (!row.error_message) {
        return null
    }

    try {
        const parsed = JSON.parse(row.error_message)
        if (parsed && typeof parsed.message === 'string') {
            return parsed.message
        }
    } catch {
        // plain text
    }

    return row.error_message
}