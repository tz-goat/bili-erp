import express from 'express'

import {
    cancelSyncIntent,
    createMoveIntent,
    createRenameFolderIntent,
    listSyncAttempts,
    listSyncIntents,
    rebaseConflictRenameIntent,
    retrySyncIntent,
    runPendingSyncIntents
} from '../application/sync-executor.js'
import {
    SYNC_FOLDER_NOT_FOUND,
    SYNC_IMPORT_RUNNING,
    SYNC_INTENT_NOT_ACTIONABLE,
    SYNC_INTENT_NOT_FOUND,
    SYNC_INTENT_OP_TYPE,
    SYNC_ITEM_NOT_IN_SOURCE,
    SYNC_ITEM_REQUIRED,
    SYNC_NOTHING_TO_CHANGE,
    SYNC_REBASE_REFRESH_FAILED,
    SYNC_RUN_ALREADY_RUNNING,
    SYNC_SAME_FOLDER,
    SYNC_TARGET_FOLDER_REQUIRED
} from '../domain/sync-intent.js'

const ERROR_STATUS = {
    title_required: 400,
    invalid_privacy: 400,
    [SYNC_FOLDER_NOT_FOUND]: 404,
    [SYNC_NOTHING_TO_CHANGE]: 400,
    [SYNC_TARGET_FOLDER_REQUIRED]: 400,
    [SYNC_ITEM_REQUIRED]: 400,
    [SYNC_SAME_FOLDER]: 400,
    [SYNC_ITEM_NOT_IN_SOURCE]: 400,
    [SYNC_INTENT_NOT_FOUND]: 404,
    [SYNC_INTENT_NOT_ACTIONABLE]: 409,
    [SYNC_RUN_ALREADY_RUNNING]: 409,
    [SYNC_IMPORT_RUNNING]: 409,
    [SYNC_REBASE_REFRESH_FAILED]: 502
}

/**
 * 写回意图路由。只负责入队、触发、重试、取消、冲突重建、列表，不直接调用 B 站。
 */
export function createSyncIntentRoutes() {
    const router = express.Router()

    router.get('/', (req, res) => {
        try {
            const status = typeof req.query.status === 'string' ? req.query.status.trim() : null
            const limitRaw = Number(req.query.limit)
            const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 100
            res.json({ items: listSyncIntents({ status, limit }) })
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/', (req, res) => {
        try {
            const opType = req.body?.opType
            const result = opType === SYNC_INTENT_OP_TYPE.move
                ? createMoveIntent({
                    folderId: req.body?.folderId,
                    targetFolderId: req.body?.targetFolderId,
                    itemId: req.body?.itemId
                })
                : createRenameFolderIntent({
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

    router.get('/:intentId/attempts', (req, res) => {
        const result = listSyncAttempts(req.params.intentId)
        if (result.error) {
            res.status(ERROR_STATUS[result.error] || 400).json(result)
            return
        }
        res.json(result)
    })

    router.post('/:intentId/rebase', async (req, res) => {
        try {
            const result = await rebaseConflictRenameIntent({ intentId: req.params.intentId })
            if (result.error) {
                res.status(ERROR_STATUS[result.error] || 400).json(result)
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
