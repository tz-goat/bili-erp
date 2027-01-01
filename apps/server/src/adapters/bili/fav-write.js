import { buildBiliHeaders } from './client.js'
import { getActiveCookieHeader } from './credentials.js'
import {
    BiliAuthRequiredError,
    isAuthLocked,
    isBiliAuthApiCode,
    lockBiliAuth
} from './auth-lock.js'
import { waitForGlobalRequestSlot } from './request-pacing.js'

const FOLDER_ADD_URL = 'https://api.bilibili.com/x/v3/fav/folder/add'
const FOLDER_EDIT_URL = 'https://api.bilibili.com/x/v3/fav/folder/edit'
const RESOURCE_DEAL_URL = 'https://api.bilibili.com/x/v3/fav/resource/deal'
const RESOURCE_MOVE_URL = 'https://api.bilibili.com/x/v3/fav/resource/move'
const RESOURCE_BATCH_DEL_URL = 'https://api.bilibili.com/x/v3/fav/resource/batch-del'
const RESOURCE_SORT_URL = 'https://api.bilibili.com/x/v3/fav/resource/sort'
const BILI_ALREADY_FAV_CODE = 11201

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

export function isBiliAlreadyFavError(error) {
    return error instanceof BiliWriteError && error.code === BILI_ALREADY_FAV_CODE
}

/** 新建收藏夹；data.id 即后续 media_id。 */
export async function addFolder({ title, intro = '', privacy = 1 }) {
    const form = new URLSearchParams({
        title,
        intro,
        privacy: String(privacy),
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(FOLDER_ADD_URL, form)
}

/** 复制式添加：不改变原夹归属。 */
export async function dealAddToFolder({ avid, mediaId }) {
    const form = new URLSearchParams({
        rid: String(avid),
        type: '2',
        add_media_ids: String(mediaId),
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(RESOURCE_DEAL_URL, form)
}

/** 收藏夹内调序；sort 为逗号分隔的操作段。 */
export async function sortFolderResources({ mediaId, sort }) {
    const form = new URLSearchParams({
        media_id: String(mediaId),
        sort,
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(RESOURCE_SORT_URL, form)
}

export async function batchRemoveResources({ mediaId, avids }) {
    if (avids.length === 0) {
        return null
    }

    const form = new URLSearchParams({
        media_id: String(mediaId),
        resources: avids.map((avid) => `${String(avid)}:2`).join(','),
        csrf: requireCsrf(),
        platform: 'web'
    })
    return postBiliWriteForm(RESOURCE_BATCH_DEL_URL, form)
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