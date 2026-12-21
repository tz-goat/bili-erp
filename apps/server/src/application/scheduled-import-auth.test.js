import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'

import { authorizeScheduledImport } from './scheduled-import-auth.js'

const previous = process.env.SCHEDULED_IMPORT_TOKEN

after(() => {
    if (previous === undefined) {
        delete process.env.SCHEDULED_IMPORT_TOKEN
    } else {
        process.env.SCHEDULED_IMPORT_TOKEN = previous
    }
})

describe('authorizeScheduledImport', () => {
    test('未配置 token 返回 not_configured', () => {
        delete process.env.SCHEDULED_IMPORT_TOKEN
        const result = authorizeScheduledImport({ headers: {} })
        assert.equal(result.error, 'scheduled_import_not_configured')
    })

    test('Bearer 不匹配返回 unauthorized', () => {
        process.env.SCHEDULED_IMPORT_TOKEN = 'secret'
        const result = authorizeScheduledImport({
            headers: { authorization: 'Bearer wrong' }
        })
        assert.equal(result.error, 'scheduled_import_unauthorized')
    })

    test('Bearer 正确通过', () => {
        process.env.SCHEDULED_IMPORT_TOKEN = 'secret'
        const result = authorizeScheduledImport({
            headers: { authorization: 'Bearer secret' }
        })
        assert.equal(result.ok, true)
    })
})