import fs from 'node:fs'
import path from 'node:path'

import { DATA_DIRECTORY, ensureDataDirectory } from '../../config/env.js'

export const BILI_CREDENTIALS_PATH = process.env.BILI_CREDENTIALS_PATH?.trim()
    || path.join(DATA_DIRECTORY, 'bili-credentials.json')

const REQUIRED_COOKIE_NAMES = ['SESSDATA', 'bili_jct', 'DedeUserID']

/**
 * 扫码落盘的凭据；有非空 cookie 时优先于 .env 分字段拼装。
 */
export function readCredentialsFile() {
    try {
        const raw = fs.readFileSync(BILI_CREDENTIALS_PATH, 'utf8')
        const parsed = JSON.parse(raw)

        if (!parsed || typeof parsed !== 'object') {
            return null
        }

        return parsed
    } catch (error) {
        if (error?.code === 'ENOENT') {
            return null
        }

        throw error
    }
}

export function writeCredentialsFile({ cookie, mid }) {
    ensureDataDirectory()

    const payload = {
        cookie: cookie.trim(),
        mid: mid == null ? null : String(mid),
        updatedAt: new Date().toISOString()
    }

    fs.writeFileSync(BILI_CREDENTIALS_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

export function getStoredMid() {
    const file = readCredentialsFile()
    return file?.mid?.trim() || null
}

export function buildCookieHeaderFromEnv() {
    const rawCookie = process.env.BILI_COOKIE?.trim()

    if (rawCookie) {
        return rawCookie
    }

    const cookieEntries = [
        ['SESSDATA', process.env.BILI_SESSDATA],
        ['DedeUserID', process.env.BILI_DEDE_USER_ID],
        ['bili_jct', process.env.BILI_BILI_JCT],
        ['sid', process.env.BILI_SID],
        ['buvid3', process.env.BILI_BUVID3],
        ['buvid4', process.env.BILI_BUVID4],
        ['b_nut', process.env.BILI_B_NUT],
        ['_uuid', process.env.BILI_UUID],
        ['b_lsid', process.env.BILI_B_LSID]
    ]

    return cookieEntries
        .filter(([, value]) => value && value.trim())
        .map(([name, value]) => `${name}=${value.trim()}`)
        .join('; ')
}

export function getActiveCookieHeader() {
    const file = readCredentialsFile()
    const fromFile = file?.cookie?.trim()

    if (fromFile) {
        return fromFile
    }

    return buildCookieHeaderFromEnv() || ''
}

export function assertRequiredLoginCookies(cookieHeader) {
    if (!cookieHeader?.trim()) {
        return false
    }

    return REQUIRED_COOKIE_NAMES.every((name) => {
        const pattern = new RegExp(`(?:^|;\\s*)${escapeRegExp(name)}=`)
        return pattern.test(cookieHeader)
    })
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}