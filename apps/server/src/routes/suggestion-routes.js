import express from 'express'

import { suggestItemTarget } from '../application/suggest-item-target.js'
import { suggestItemsBatch } from '../application/suggest-items-batch.js'
import {
    INVALID_CLASSIFY_RESPONSE,
    LLM_NOT_CONFIGURED,
    LLM_REQUEST_FAILED
} from '../domain/agent-classify.js'

const ERROR_STATUS = {
    [LLM_NOT_CONFIGURED]: 503,
    [LLM_REQUEST_FAILED]: 502,
    [INVALID_CLASSIFY_RESPONSE]: 502,
    invalid_batch_payload: 400,
    batch_limit_exceeded: 400,
    item_not_found: 404
}

/**
 * 归位建议路由。POST 而非 GET，因为一次调用会写入一组新的候选记录。
 */
export function createSuggestionRoutes() {
    const router = express.Router()

    router.post('/suggestions/batch', async (req, res) => {
        try {
            const result = await suggestItemsBatch({ payload: req.body })

            if (result.error) {
                res.status(ERROR_STATUS[result.error] || 400).json(result)
                return
            }

            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/:itemId/suggestions', async (req, res) => {
        try {
            const result = await suggestItemTarget({ itemId: req.params.itemId, payload: req.body })

            if (result.error) {
                res.status(ERROR_STATUS[result.error] || 400).json(result)
                return
            }

            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    return router
}