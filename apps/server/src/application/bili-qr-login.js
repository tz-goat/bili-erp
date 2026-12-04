import QRCode from 'qrcode'

import { lockBiliAuth, unlockBiliAuth, isAuthLocked } from '../adapters/bili/auth-lock.js'
import {
    assertRequiredLoginCookies,
    getStoredMid,
    readCredentialsFile,
    writeCredentialsFile
} from '../adapters/bili/credentials.js'
import {
    fetchLoginMid,
    generateLoginQrcode,
    pollLoginQrcode,
    QR_POLL_CODE
} from '../adapters/bili/passport-client.js'
import { DEFAULT_BILI_MID } from '../config/env.js'

/** @type {'idle' | 'waiting' | 'scanned' | 'expired' | 'mismatch' | 'confirmed'} */
let phase = 'idle'
let pollTimer = null
let pollGeneration = 0

const POLL_INTERVAL_MS = 2000
const POLL_MAX_MS = 180_000

export function getBiliAuthStatus() {
    const stored = readCredentialsFile()
    return {
        locked: isAuthLocked(),
        phase,
        mid: getStoredMid(),
        updatedAt: stored?.updatedAt || null
    }
}

/**
 * 换一张二维码并在后台轮询；主动唤起不置锁。
 */
export async function startBiliQrLogin() {
    stopPolling()
    pollGeneration += 1
    const generation = pollGeneration

    const { url, qrcodeKey } = await generateLoginQrcode()
    const imageDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 220 })

    phase = 'waiting'
    schedulePoll({ qrcodeKey, generation })

    return { imageDataUrl }
}

function schedulePoll({ qrcodeKey, generation }) {
    const startedAt = Date.now()

    const tick = async () => {
        if (generation !== pollGeneration) {
            return
        }

        if (Date.now() - startedAt > POLL_MAX_MS) {
            phase = 'expired'
            stopPolling()
            return
        }

        try {
            const result = await pollLoginQrcode(qrcodeKey)

            if (generation !== pollGeneration) {
                return
            }

            if (result.code === QR_POLL_CODE.waiting) {
                return
            }

            if (result.code === QR_POLL_CODE.scanned) {
                phase = 'scanned'
                return
            }

            if (result.code === QR_POLL_CODE.expired) {
                phase = 'expired'
                stopPolling()
                return
            }

            if (result.code === QR_POLL_CODE.success) {
                stopPolling()
                await finalizeSuccessfulLogin(result.cookieHeader)
                return
            }

            phase = 'expired'
            stopPolling()
        } catch {
            // 单次网络抖动不立刻判过期，留给后续轮询或总超时处理
        }
    }

    pollTimer = setInterval(() => {
        void tick()
    }, POLL_INTERVAL_MS)
}

async function finalizeSuccessfulLogin(cookieHeader) {
    if (!assertRequiredLoginCookies(cookieHeader)) {
        phase = 'expired'
        return
    }

    let loginMid

    try {
        loginMid = await fetchLoginMid(cookieHeader)
    } catch {
        phase = 'expired'
        return
    }

    const configuredMid = process.env.BILI_MID?.trim() || DEFAULT_BILI_MID
    const hasConfiguredMid = Boolean(process.env.BILI_MID?.trim())

    if (hasConfiguredMid && loginMid !== configuredMid) {
        phase = 'mismatch'
        return
    }

    writeCredentialsFile({ cookie: cookieHeader, mid: loginMid })
    unlockBiliAuth()
    phase = 'confirmed'
}

function stopPolling() {
    if (pollTimer != null) {
        clearInterval(pollTimer)
        pollTimer = null
    }
}

/** 测试与进程退出时清理轮询。 */
export function resetBiliQrLoginSession() {
    stopPolling()
    pollGeneration += 1
    phase = 'idle'
}

export function markAuthLockedForTests() {
    lockBiliAuth()
    phase = 'idle'
}
