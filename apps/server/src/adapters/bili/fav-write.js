import { buildBiliHeaders } from './client.js'
import { getActiveCookieHeader } from './credentials.js'
import {
    BiliAuthRequiredError,
    isAuthLocked,
    isBiliAuthApiCode,
    lockBiliAuth
} from './auth-lock.js'
import { waitForGlobalRequestSlot } from './request-pacing.js'

const FOLDER_EDIT_URL = 'https://api.bilibili.com/x/v3/fav/folder/edit'
const RESOURCE_MOVE_URL = 'https://api.bilibili.com/x/v3/fav/resource/move'
const RESOURCE_BATCH_DEL_URL = 'https://api.bilibili.com/x/v3/fav/resource/batch-del'

const BILI_CONTENT_MISSING_CODE = 11010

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

export function isBiliContentMissingError(error) {
    return error instanceof BiliWriteError && error.code === BILI_CONTENT_MISSING_CODE
}

/**
 * 修改收藏夹标题（set 语义，幂等）。
 * intro / privacy 未传时由调用方从当前快照补全，避免把已有值清空。
 */
export async function editFolder({ mediaId, title, intro = '', privacy }) {
    const form = new URLSearchParams({
        media_id: String(mediaId),
        title,
        intro,
        csrf: requireCsrf(),
        platform: 'web'
    })
    if (privacy !== undefined) {
        form.set('privacy', String(privacy))
    }
    return postBiliWriteForm(FOLDER_EDIT_URL, form)
}

/** 从源夹移动一条视频到目标夹；resources 用 avid + 类型 2。 */
export async function moveResource({ srcMediaId, tarMediaId, mid, avid }) {
    const form = new URLSearchParams({
        src_media_id: String(srcMediaId),
        tar_media_id: String(tarMediaId),
        mid: String(mid),
        resources: `${String(avid)}:2`,
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(RESOURCE_MOVE_URL, form)
}

/** 从单个收藏夹移除一条视频；resources 用 avid + 类型 2。 */
export async function removeResource({ mediaId, avid }) {
    const form = new URLSearchParams({
        media_id: String(mediaId),
        resources: `${String(avid)}:2`,
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(RESOURCE_BATCH_DEL_URL, form)
}

async function postBiliWriteForm(url, form) {
    if (isAuthLocked()) {
        throw new BiliAuthRequiredError()
    }

    await waitForGlobalRequestSlot()

    const cookieHeader = getActiveCookieHeader()
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            ...buildBiliHeaders(cookieHeader),
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form
    })

    if (!response.ok) {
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

function requireCsrf() {
    const cookieHeader = getActiveCookieHeader()
    const csrf = readCookieValue(cookieHeader, 'bili_jct')
    if (!csrf) {
        throw new BiliWriteError('缺少 bili_jct，无法发起写操作')
    }
    return csrf
}

function readCookieValue(cookieHeader, name) {
    if (!cookieHeader) {
        return null
    }

    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
    return match ? decodeURIComponent(match[1]) : null
}