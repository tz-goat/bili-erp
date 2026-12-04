/**
 * Passport 扫码登录：不走 fetchBiliJson，避免与认证锁互相干扰。
 */

const PASSPORT_ORIGIN = 'https://passport.bilibili.com'
const QR_GENERATE_URL = `${PASSPORT_ORIGIN}/x/passport-login/web/qrcode/generate?source=main-fe-header`
const QR_POLL_URL = `${PASSPORT_ORIGIN}/x/passport-login/web/qrcode/poll`
const NAV_URL = 'https://api.bilibili.com/x/web-interface/nav'

/**
 * B 站 qrcode/poll 业务状态码（位于 response JSON 的 data.code，不是外层 code）。
 */
export const QR_POLL_CODE = {
    success: 0,
    expired: 86038,
    scanned: 86090,
    waiting: 86101
}

function passportHeaders() {
    return {
        Accept: 'application/json',
        'User-Agent': process.env.BILI_USER_AGENT?.trim()
            || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        Referer: 'https://www.bilibili.com/'
    }
}

export async function generateLoginQrcode() {
    const response = await fetch(QR_GENERATE_URL, { headers: passportHeaders() })
    const body = await response.json()

    if (body.code !== 0 || !body.data?.url || !body.data?.qrcode_key) {
        throw new Error(`passport generate failed code=${body.code} message=${body.message}`)
    }

    return {
        url: body.data.url,
        qrcodeKey: body.data.qrcode_key
    }
}

export async function pollLoginQrcode(qrcodeKey) {
    const url = `${QR_POLL_URL}?qrcode_key=${encodeURIComponent(qrcodeKey)}`
    const response = await fetch(url, { headers: passportHeaders() })
    const body = await response.json()

    if (body.code !== 0 || !body.data || typeof body.data.code !== 'number') {
        throw new Error(`passport poll failed code=${body.code} message=${body.message}`)
    }

    const cookieHeader = mergeSetCookieHeader(response.headers)

    return {
        code: body.data.code,
        message: body.data.message || '',
        cookieHeader
    }
}

export async function fetchLoginMid(cookieHeader) {
    const response = await fetch(NAV_URL, {
        headers: {
            ...passportHeaders(),
            Cookie: cookieHeader,
            Referer: 'https://space.bilibili.com/'
        }
    })

    const body = await response.json()

    if (body.code !== 0 || !body.data?.isLogin || body.data?.mid == null) {
        throw new Error(`nav login check failed code=${body.code}`)
    }

    return String(body.data.mid)
}

export function mergeSetCookieHeader(headers) {
    const setCookies = typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : []

    if (setCookies.length === 0) {
        const single = headers.get('set-cookie')
        if (single) {
            setCookies.push(single)
        }
    }

    return setCookies
        .map((entry) => entry.split(';')[0].trim())
        .filter(Boolean)
        .join('; ')
}
