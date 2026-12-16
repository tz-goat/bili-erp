import { getDatabase, migrateDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { DEFAULT_BILI_MID, SCHEDULED_IMPORT_AT } from '../config/env.js'
import { IMPORT_STATUS } from '../domain/import.js'
import {
    computeNextScheduledImportAt,
    formatInstantInTimeZone,
    parseScheduledImportAt,
    resolveScheduleTimeZone
} from '../domain/import-schedule.js'
import { formatDateTime } from './format-datetime.js'
import { findRunningImportByMid } from './import-run-queries.js'

/**
 * 顶栏调度信息：上次已结束的导入、是否在跑、下一次计划时刻。
 */
export function getImportSchedule({ mid = DEFAULT_BILI_MID, now = new Date() } = {}) {
    migrateDatabase()

    const atParsed = parseScheduledImportAt(SCHEDULED_IMPORT_AT)
    const at = atParsed.error ? '03:00' : atParsed.value
    const timeZone = resolveScheduleTimeZone(process.env.TZ)

    const running = Boolean(findRunningImportByMid(mid))
    const lastEnded = getDatabase().prepare(`
        SELECT id, status, started_at, finished_at, error_message
        FROM ${TABLES.importRuns}
        WHERE source_mid = $sourceMid
          AND target_folder_id IS NULL
          AND status IN ($completed, $failed)
        ORDER BY COALESCE(finished_at, started_at) DESC, id DESC
        LIMIT 1
    `).get({
        sourceMid: mid,
        completed: IMPORT_STATUS.completed,
        failed: IMPORT_STATUS.failed
    })

    const last = lastEnded
        ? {
              runId: lastEnded.id,
              status: lastEnded.status === IMPORT_STATUS.completed ? 'succeeded' : 'failed',
              startedAt: formatDateTime(lastEnded.started_at),
              finishedAt: formatDateTime(lastEnded.finished_at),
              errorMessage: lastEnded.status === IMPORT_STATUS.failed ? (lastEnded.error_message || null) : null
          }
        : null

    const nextInstant = computeNextScheduledImportAt({ at, timeZone, now })
    // 用调度时区格式化墙钟；不用 formatDateTime，否则会跟进程 TZ（CI 常是 UTC）跑版
    const nextAt = formatInstantInTimeZone(nextInstant, timeZone)

    return {
        at,
        timeZone,
        running,
        last,
        nextAt
    }
}