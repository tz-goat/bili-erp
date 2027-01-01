import express from 'express'

import { getDailyRediscovery } from '../application/get-daily-rediscovery.js'
import { searchExploreInventory } from '../application/search-explore-inventory.js'
import {
    confirmPlaybackPreview,
    createPlaybackPreview,
    getPlaybackRunStatus
} from '../application/sync-playback-queue.js'
import {
    EXPLORE_SEARCH_INVALID_RANGE,
    EXPLORE_SEARCH_MISSING_CRITERIA
} from '../domain/explore-search.js'

export function createExploreRoutes() {
    const router = express.Router()

    router.get('/search', async (req, res) => {
        try {
            const result = await searchExploreInventory(req.query)

            if (result.error === 'missing_criteria') {
                res.status(400).json({ error: EXPLORE_SEARCH_MISSING_CRITERIA })
                return
            }

            res.json(result)
        } catch (error) {
            if (error?.code === EXPLORE_SEARCH_INVALID_RANGE) {
                res.status(400).json({ error: EXPLORE_SEARCH_INVALID_RANGE })
                return
            }

            res.status(500).json({ error: error.message })
        }
    })

    router.post('/playback/preview', async (req, res) => {
        try {
            const result = await createPlaybackPreview({ itemIds: req.body?.itemIds })
            if (result.error) {
                res.status(400).json(result)
                return
            }
            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/playback/confirm', async (req, res) => {
        try {
            const result = await confirmPlaybackPreview({ previewId: req.body?.previewId })
            if (result.error) {
                res.status(409).json(result)
                return
            }
            res.status(202).json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.get('/playback/status/:runId', (req, res) => {
        const result = getPlaybackRunStatus(req.params.runId)
        if (result.error) {
            res.status(404).json(result)
            return
        }
        res.json(result)
    })

    router.post('/daily-rediscovery', async (_req, res) => {
        try {
            const view = await getDailyRediscovery()
            res.json(view)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    return router
}