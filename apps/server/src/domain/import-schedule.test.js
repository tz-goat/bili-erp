import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { computeNextScheduledImportAt, parseScheduledImportAt } from './import-schedule.js'

describe('import-schedule', () => {
    test('解析 HH:mm', () => {
        assert.equal(parseScheduledImportAt('03:00').value, '03:00')
        assert.equal(parseScheduledImportAt('bad').error, 'invalid_scheduled_import_at')
    })

    test('nextAt 在 03:00 前落在当天', () => {
        const now = new Date('2026-12-16T01:00:00+08:00')
        const next = computeNextScheduledImportAt({
            at: '03:00',
            timeZone: 'Asia/Shanghai',
            now
        })
        assert.equal(next, '2026-12-15T19:00:00.000Z')
    })

    test('nextAt 在 03:00 后落在次日', () => {
        const now = new Date('2026-12-16T04:00:00+08:00')
        const next = computeNextScheduledImportAt({
            at: '03:00',
            timeZone: 'Asia/Shanghai',
            now
        })
        assert.equal(next, '2026-12-16T19:00:00.000Z')
    })
})