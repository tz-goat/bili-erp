import assert from 'node:assert/strict'
import test from 'node:test'

import {
    BILI_AUTH_REQUIRED,
    isAuthLocked,
    lockBiliAuth,
    unlockBiliAuth
} from './auth-lock.js'

const originalFetch = globalThis.fetch

test('命中 -101 会锁定且后续请求不再发出', async () => {
    unlockBiliAuth()

    let fetchCount = 0
    globalThis.fetch = async () => {
        fetchCount += 1
        return {
            ok: true,
            async json() {
                return { code: -101, message: '账号未登录' }
            }
        }
    }

    const { fetchBiliJson } = await import('./client.js')

    await assert.rejects(
        () => fetchBiliJson('https://api.bilibili.com/x/v2/history/toview'),
        (error) => error.code === BILI_AUTH_REQUIRED
    )

    assert.equal(isAuthLocked(), true)
    assert.equal(fetchCount, 1)

    await assert.rejects(
        () => fetchBiliJson('https://api.bilibili.com/x/v2/history/toview'),
        (error) => error.code === BILI_AUTH_REQUIRED
    )

    assert.equal(fetchCount, 1)

    unlockBiliAuth()
    globalThis.fetch = originalFetch
})

test('锁定状态下不发请求', async () => {
    lockBiliAuth()

    let fetchCount = 0
    globalThis.fetch = async () => {
        fetchCount += 1
        return { ok: true, async json() { return { code: 0 } } }
    }

    const { fetchBiliJson } = await import('./client.js')

    await assert.rejects(() => fetchBiliJson('https://example.com'))

    assert.equal(fetchCount, 0)
    unlockBiliAuth()
    globalThis.fetch = originalFetch
})