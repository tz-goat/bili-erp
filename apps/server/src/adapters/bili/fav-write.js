import { fetchBiliJson, buildBiliHeaders } from './client.js'
import { getActiveCookieHeader } from './credentials.js'
import {
    BiliAuthRequiredError,
    isAuthLocked,
    isBiliAuthApiCode,
    lockBiliAuth
} from './auth-lock.js'
import { waitForGlobalRequestSlot } from './request-pacing.js'

const FOLDER_INFO_URL = 'https://api.bilibili.com/x/v3/fav/folder/info'
const FOLDER_EDIT_URL = 'https://api.bilibili.com/x/v3/fav/folder/edit'

/**
 * 写路径的上游错误。与只读 client 的「非 0 即抛 Error」不同，这里保留业务码，
 * 交给执行器判定是否属于「已达目标态」或需要人工处理。
 */
export class BiliWriteError extends Error {
    constructor(message, { code = null } = {}) {
        super(message)
        this.name = 'BiliWriteError'
        this.code = code
    }
}

/** 读取收藏夹当前元数据，用于执行前的基线比对与补全不可省略的字段。 */
export async function fetchFolderInfo(mediaId) {
    const body = await fetchBiliJson(`${FOLDER_INFO_URL}?media_id=${encodeURIComponent(mediaId)}`)
    return body.data
}

/**
 * 修改收藏夹标题（set 语义，幂等）。
 * intro / privacy 未传时由调用方从当前快照补全，避免把已有值清空。
 */
export async function editFolder({ mediaId, title, intro = '', privacy }) {
    if (isAuthLocked()) {
        throw new BiliAuthRequiredError()
    }

    const cookieHeader = getActiveCookieHeader()
    const csrf = readCookieValue(cookieHeader, 'bili_jct')
    if (!csrf) {
        throw new BiliWriteError('缺少 bili_jct，无法发起写操作')
    }

    const form = new URLSearchParams({
        media_id: String(mediaId),
        title,
        intro,
        csrf,
        platform: 'web'
    })
    if (privacy !== undefined) {
        form.set('privacy', String(privacy))
    }

    await waitForGlobalRequestSlot()

    const response = await fetch(FOLDER_EDIT_URL, {
        method: 'POST',
        headers: {
            ...buildBiliHeaders(cookieHeader),
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form
    })

    if (!response.ok) {
        // 412 / 429 与只读路径保持同一语义，交给执行器中止整轮
        throw new Error(`upstream http ${response.status}`)
    }

    const body = await response.json()

    if (body.code === 0) {
        return body.data
    }

    if (isBiliAuthApiCode(body.code)) {
        lockBiliAuth()
        throw new BiliAuthRequiredError(body.message || 'B站登录已失效，请扫码更新')
    }

    throw new BiliWriteError(`upstream code=${body.code} message=${body.message}`, { code: body.code })
}

function readCookieValue(cookieHeader, name) {
    if (!cookieHeader) {
        return null
    }

    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
    return match ? decodeURIComponent(match[1]) : null
}
