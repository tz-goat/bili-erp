export const BILI_AUTH_REQUIRED = 'bili_auth_required'

let locked = false

export function isAuthLocked() {
    return locked
}

export function lockBiliAuth() {
    locked = true
}

export function unlockBiliAuth() {
    locked = false
}

export class BiliAuthRequiredError extends Error {
    constructor(message = 'B站登录已失效，请扫码更新') {
        super(message)
        this.name = 'BiliAuthRequiredError'
        this.code = BILI_AUTH_REQUIRED
    }
}

export function isBiliAuthRequiredError(error) {
    return error?.code === BILI_AUTH_REQUIRED || error instanceof BiliAuthRequiredError
}

export function isBiliAuthApiCode(code) {
    return code === -101 || code === -111
}