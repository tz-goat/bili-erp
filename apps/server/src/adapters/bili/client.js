import { IMPORT_RETRY_MAX_ATTEMPTS } from '../../config/env.js'
import {
    BiliAuthRequiredError,
    isAuthLocked,
    isBiliAuthApiCode,
    isBiliAuthRequiredError,
    lockBiliAuth
} from './auth-lock.js'
import { getActiveCookieHeader } from './credentials.js'
import { getRetryDelayMs, isRetryableBiliError, sleep, waitForGlobalRequestSlot } from './request-pacing.js'

/**
 * 私密收藏夹能否访问主要取决于 Cookie，这里尽量贴近浏览器真实请求头。
 */
export function buildBiliHeaders(cookieHeader = getActiveCookieHeader()) {
    const headers = {
        Accept: process.env.BILI_ACCEPT?.trim() || '*/*',
        'Accept-Encoding': process.env.BILI_ACCEPT_ENCODING?.trim() || 'gzip, deflate, br',
        Connection: process.env.BILI_CONNECTION?.trim() || 'keep-alive',
        'User-Agent': process.env.BILI_USER_AGENT?.trim() || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        Referer: process.env.BILI_REFERER?.trim() || 'https://space.bilibili.com/'
    }

    const acceptLanguage = process.env.BILI_ACCEPT_LANGUAGE?.trim()
    if (acceptLanguage) {
        headers['Accept-Language'] = acceptLanguage
    }

    if (cookieHeader) {
        headers.Cookie = cookieHeader
    }

    return headers
}

/**
 * adapter 层统一拦截 HTTP 和业务错误，application 只面对干净的上游数据。
 * 每次请求前先过全局节奏控制；命中风控或网络抖动时按配置退避重试，
 * 重试耗尽后仍抛出原错误，失败语义与改造前保持一致。
 */
export async function fetchBiliJson(url) {
    if (isAuthLocked()) {
        throw new BiliAuthRequiredError()
    }

    for (let attempt = 0; ; attempt += 1) {
        await waitForGlobalRequestSlot()

        try {
            return await requestBiliJson(url)
        } catch (error) {
            if (isBiliAuthRequiredError(error)) {
                throw error
            }

            // 已用满重试次数或错误不可重试时，直接把原错误交给上层判定
            if (attempt >= IMPORT_RETRY_MAX_ATTEMPTS || !isRetryableBiliError(error)) {
                throw error
            }

            await sleep(getRetryDelayMs(attempt + 1))
        }
    }
}

async function requestBiliJson(url) {
    const response = await fetch(url, { headers: buildBiliHeaders() })

    if (!response.ok) {
        throw new Error(`upstream http ${response.status}`)
    }

    const body = await response.json()

    if (body.code !== 0) {
        if (isBiliAuthApiCode(body.code)) {
            lockBiliAuth()
            throw new BiliAuthRequiredError(body.message || 'B站登录已失效，请扫码更新')
        }

        throw new Error(`upstream code=${body.code} message=${body.message}`)
    }

    return body
}

/** B 站业务码：资源不存在（已删除收藏夹 / 视频等）。 */
export const BILI_CONTENT_MISSING_CODE = 11010

export function isUpstreamContentMissingError(error) {
    const message = error?.message
    return typeof message === 'string' && message.includes(`code=${BILI_CONTENT_MISSING_CODE}`)
}