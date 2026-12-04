import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const credentialsPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bili-cred-')), 'credentials.json')
const previousPath = process.env.BILI_CREDENTIALS_PATH
process.env.BILI_CREDENTIALS_PATH = credentialsPath

const {
    getActiveCookieHeader,
    readCredentialsFile,
    writeCredentialsFile,
    assertRequiredLoginCookies
} = await import('./credentials.js')

test.after(() => {
    if (previousPath === undefined) {
        delete process.env.BILI_CREDENTIALS_PATH
    } else {
        process.env.BILI_CREDENTIALS_PATH = previousPath
    }
})

test('存在凭据文件时优先使用文件 Cookie', () => {
    writeCredentialsFile({
        cookie: 'SESSDATA=file-sess; DedeUserID=1; bili_jct=jct',
        mid: '39640918'
    })

    assert.equal(getActiveCookieHeader(), 'SESSDATA=file-sess; DedeUserID=1; bili_jct=jct')
    assert.equal(readCredentialsFile()?.mid, '39640918')
})

test('整段 Cookie 必须包含登录三件套', () => {
    assert.equal(assertRequiredLoginCookies('SESSDATA=a; bili_jct=b; DedeUserID=1'), true)
    assert.equal(assertRequiredLoginCookies('SESSDATA=a; bili_jct=b'), false)
})