import { Router } from 'express'

import { BILI_AUTH_REQUIRED, isBiliAuthRequiredError } from '../adapters/bili/auth-lock.js'
import { getBiliAuthStatus, startBiliQrLogin } from '../application/bili-qr-login.js'

export function createBiliAuthRoutes() {
    const router = Router()

    router.get('/', (_req, res) => {
        res.json(getBiliAuthStatus())
    })

    router.post('/qrcode', async (_req, res) => {
        try {
            const result = await startBiliQrLogin()
            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    return router
}

/**
 * 挂在各业务路由之后，把同步路径上的 BiliAuthRequiredError 收成稳定错误码。
 */
export function createBiliAuthErrorMiddleware() {
    return (error, _req, res, next) => {
        if (isBiliAuthRequiredError(error)) {
            res.status(401).json({ error: BILI_AUTH_REQUIRED, message: error.message })
            return
        }

        next(error)
    }
}