import { getDatabase, migrateDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { IMPORT_STATUS } from '../domain/import.js'

/** 进程内 + DB 双查，避免重启后漏掉 running 行。 */
export function findRunningImportByMid(mid, runningImports = null) {
    if (runningImports) {
        for (const run of runningImports.values()) {
            if (run.mid === mid) {
                return run
            }
        }
    }

    migrateDatabase()
    const row = getDatabase().prepare(`
        SELECT id
        FROM ${TABLES.importRuns}
        WHERE source_mid = $sourceMid
          AND status = $status
        ORDER BY started_at DESC
        LIMIT 1
    `).get({
        sourceMid: mid,
        status: IMPORT_STATUS.running
    })

    return row ? { runId: row.id, mid } : null
}