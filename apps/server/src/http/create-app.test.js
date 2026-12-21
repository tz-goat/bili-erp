import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

process.env.AUTH_USER = 'admin'
process.env.AUTH_PASSWORD = 'gate-secret'

const { bootstrapMemoryDatabase, teardownMemoryDatabase } = await import('../adapters/db/memory-test-db.js')
const { createApp } = await import('./create-app.js')

describe('createApp scheduled import vs Basic Auth', () => {
    /** @type {import('node:http').Server} */
    let server
    let baseUrl
    const previousToken = process.env.SCHEDULED_IMPORT_TOKEN

    before(async () => {
        bootstrapMemoryDatabase()
        const app = createApp()
        server = await new Promise((resolve) => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
        })
        const address = server.address()
        baseUrl = `http://127.0.0.1:${address.port}`
    })

    after(async () => {
        if (previousToken === undefined) {
            delete process.env.SCHEDULED_IMPORT_TOKEN
        } else {
            process.env.SCHEDULED_IMPORT_TOKEN = previousToken
        }

        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()))
        })
        teardownMemoryDatabase()
    })

    test('开启 Basic 时，scheduled 只带 Bearer 不会被 Authentication required 挡住', async () => {
        delete process.env.SCHEDULED_IMPORT_TOKEN

        const response = await fetch(`${baseUrl}/api/imports/scheduled`, {
            method: 'POST',
            headers: { Authorization: 'Bearer cron-secret' }
        })
        const body = await response.json()

        assert.equal(response.status, 503)
        assert.equal(body.error, 'scheduled_import_not_configured')
    })

    test('开启 Basic 时，错误 Bearer 返回 scheduled_import_unauthorized', async () => {
        process.env.SCHEDULED_IMPORT_TOKEN = 'cron-secret'

        const response = await fetch(`${baseUrl}/api/imports/scheduled`, {
            method: 'POST',
            headers: { Authorization: 'Bearer wrong' }
        })
        const body = await response.json()

        assert.equal(response.status, 401)
        assert.equal(body.error, 'scheduled_import_unauthorized')
        assert.equal(response.headers.get('www-authenticate'), null)
    })

    test('其它导入接口仍要 Basic', async () => {
        const response = await fetch(`${baseUrl}/api/imports/schedule`)
        const text = await response.text()

        assert.equal(response.status, 401)
        assert.equal(text, 'Authentication required')
        assert.match(response.headers.get('www-authenticate') ?? '', /Basic/)
    })
})
