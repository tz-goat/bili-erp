import express from 'express'

import {
    cancelSyncIntent,
    createRenameFolderIntent,
    listSyncIntents,
    retrySyncIntent,
    runPendingSyncIntents
} from '../application/sync-executor.js'
import {
    SYNC_FOLDER_NOT_FOUND,
    SYNC_IMPORT_RUNNING,
    SYNC_INTENT_NOT_ACTIONABLE,
    SYNC_INTENT_NOT_FOUND,
    SYNC_NOTHING_TO_CHANGE,
    SYNC_RUN_ALREADY_RUNNING
} from '../domain/sync-intent.js'

const ERROR_STATUS = {
    title_required: 400,
    invalid_privacy: 400,
    [SYNC_FOLDER_NOT_FOUND]: 404,
    [SYNC_NOTHING_TO_CHANGE]: 400,
    [SYNC_INTENT_NOT_FOUND]: 404,
    [SYNC_INTENT_NOT_ACTIONABLE]: 409,
    [SYNC_RUN_ALREADY_RUNNING]: 409,
    [SYNC_IMPORT_RUNNING]: 409
}

/**
 * 写回意图路由。只负责入队、触发、重试、取消、列表，不直接调用 B 站。
 */
export function createSyncIntentRoutes() {
    const router = express.Router()

    router.get('/', (_req, res) => {
        try {
            res.json({ items: listSyncIntents() })
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/', (req, res) => {
        try {
            const result = createRenameFolderIntent({
                folderId: req.body?.folderId,
                input: req.body
            })

            if (result.error) {
                res.status(ERROR_STATUS[result.error] || 400).json(result)
                return
            }

            res.status(result.created ? 201 : 200).json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/run', async (_req, res) => {
        try {
            const result = await runPendingSyncIntents()

            if (result.error) {
                res.status(ERROR_STATUS[result.error] || 409).json(result)
                return
            }

            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/:intentId/retry', (req, res) => {
        const result = retrySyncIntent(req.params.intentId)
        if (result.error) {
            res.status(ERROR_STATUS[result.error] || 400).json(result)
            return
        }
        res.json(result)
    })

    router.post('/:intentId/cancel', (req, res) => {
        const result = cancelSyncIntent(req.params.intentId)
        if (result.error) {
            res.status(ERROR_STATUS[result.error] || 400).json(result)
            return
        }
        res.json(result)
    })

    return router
}
