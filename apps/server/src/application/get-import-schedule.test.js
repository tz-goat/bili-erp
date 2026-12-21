import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'

import { bootstrapMemoryDatabase, teardownMemoryDatabase } from '../adapters/db/memory-test-db.js'
import { TABLES } from '../adapters/db/schema.js'
import { getDatabase } from '../adapters/db/sqlite.js'
import { getImportSchedule } from './get-import-schedule.js'

const MID = '39640918'

beforeEach(() => {
    bootstrapMemoryDatabase()
})

after(() => {
    teardownMemoryDatabase()
})

describe('getImportSchedule', () => {
    test('返回 at、nextAt 与最近结束的导入', () => {
        const previousTz = process.env.TZ
        process.env.TZ = 'Asia/Shanghai'
        try {
            getDatabase().prepare(`
                INSERT INTO ${TABLES.importRuns} (
                    id, source_mid, status, started_at, finished_at, target_folder_id
                ) VALUES ('run_done', ?, 'completed', '2026-12-15T19:00:00.000Z', '2026-12-15T19:02:00.000Z', NULL)
            `).run(MID)

            const result = getImportSchedule({
                mid: MID,
                now: new Date('2026-12-16T01:00:00+08:00')
            })

            assert.equal(result.at, '03:00')
            assert.equal(result.timeZone, 'Asia/Shanghai')
            assert.equal(result.running, false)
            assert.equal(result.last?.status, 'succeeded')
            assert.equal(result.nextAt, '2026-12-16 03:00:00')
        } finally {
            if (previousTz === undefined) {
                delete process.env.TZ
            } else {
                process.env.TZ = previousTz
            }
        }
    })
})