import assert from 'node:assert/strict'
import test from 'node:test'

import { pollLoginQrcode, QR_POLL_CODE } from './passport-client.js'

const originalFetch = globalThis.fetch

test.after(() => {
    globalThis.fetch = originalFetch
})

test('pollLoginQrcode 读取 data.code 而不是外层 code', async () => {
    globalThis.fetch = async () => ({
        headers: new Headers(),
        async json() {
            return {
                code: 0,
                message: '0',
                data: {
                    code: QR_POLL_CODE.waiting,
                    message: '未扫码'
                }
            }
        }
    })

    const res = await pollLoginQrcode('key-1')
    assert.equal(res.code, 86101)
    assert.equal(res.message, '未扫码')
})

test('QR_POLL_CODE 常量与 B 站 passport 语义一致', () => {
    assert.equal(QR_POLL_CODE.success, 0)
    assert.equal(QR_POLL_CODE.expired, 86038)
    assert.equal(QR_POLL_CODE.scanned, 86090)
    assert.equal(QR_POLL_CODE.waiting, 86101)
})

test('pollLoginQrcode 成功时合并多条 Set-Cookie', async () => {
    const headers = new Headers()
    headers.append('set-cookie', 'SESSDATA=s1; Path=/; HttpOnly')
    headers.append('set-cookie', 'bili_jct=j1; Path=/')
    headers.append('set-cookie', 'DedeUserID=39640918; Path=/')

    globalThis.fetch = async () => ({
        headers,
        async json() {
            return {
                code: 0,
                message: '0',
                data: {
                    code: QR_POLL_CODE.success,
                    message: ''
                }
            }
        }
    })

    const res = await pollLoginQrcode('key-2')
    assert.equal(res.code, 0)
    assert.equal(res.cookieHeader, 'SESSDATA=s1; bili_jct=j1; DedeUserID=39640918')
})
