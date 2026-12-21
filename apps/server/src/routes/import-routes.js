import express from 'express'

import { DEFAULT_BILI_MID } from '../config/env.js'
import {
    getImportRun,
    getLatestImportRun,
    refreshSingleFolder,
    startImport
} from '../application/import-all.js'
import { getImportSchedule } from '../application/get-import-schedule.js'
import { authorizeScheduledImport } from '../application/scheduled-import-auth.js'
import { FOLDER_NOT_FOUND } from '../domain/folder-refresh.js'
import { IMPORT_ALREADY_RUNNING } from '../domain/import.js'
import { DEFAULT_IMPORT_SCOPE } from '../domain/import.js'
import {
    SCHEDULED_IMPORT_NOT_CONFIGURED,
    SCHEDULED_IMPORT_UNAUTHORIZED
} from '../domain/import-schedule.js'

/**
 * 一期先把导入 run 的三个接口接出来，满足初始化和冷启动判断。
 */
const SCHEDULED_ERROR_STATUS = {
    [SCHEDULED_IMPORT_NOT_CONFIGURED]: 503,
    [SCHEDULED_IMPORT_UNAUTHORIZED]: 401
}

/**
 * crontab 专用：只认 Bearer。必须挂在 Basic Auth 之前，
 * 因为浏览器闸门和 Bearer 抢同一个 Authorization 头。
 */
export async function handleScheduledImport(req, res) {
    try {
        const auth = authorizeScheduledImport(req)
        if (auth.error) {
            res.status(SCHEDULED_ERROR_STATUS[auth.error] || 401).json({ error: auth.error })
            return
        }

        const mid = typeof req.body?.mid === 'string' && req.body.mid.trim()
            ? req.body.mid.trim()
            : DEFAULT_BILI_MID

        const result = await startImport({ mid, scope: DEFAULT_IMPORT_SCOPE })

        if (result?.error === IMPORT_ALREADY_RUNNING) {
            res.status(409).json(result)
            return
        }

        res.status(202).json(result)
    } catch (error) {
        res.status(400).json({ error: error.message })
    }
}

export function createImportRoutes() {
    const router = express.Router()

    router.get('/schedule', async (req, res) => {
        try {
            const mid = typeof req.query.mid === 'string' && req.query.mid.trim()
                ? req.query.mid.trim()
                : DEFAULT_BILI_MID
            res.json(getImportSchedule({ mid }))
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.get('/latest', async (req, res) => {
        try {
            const mid = typeof req.query.mid === 'string' && req.query.mid.trim()
                ? req.query.mid.trim()
                : DEFAULT_BILI_MID

            const latestRun = await getLatestImportRun(mid)

            if (!latestRun) {
                res.status(404).json({ error: 'import_run_not_found' })
                return
            }

            res.json(latestRun)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/folders/:folderId/refresh', async (req, res) => {
        try {
            const mid = typeof req.body?.mid === 'string' && req.body.mid.trim()
                ? req.body.mid.trim()
                : DEFAULT_BILI_MID
            const folderId = req.params.folderId

            const result = await refreshSingleFolder({ mid, folderId })

            if (result?.error === FOLDER_NOT_FOUND) {
                res.status(404).json({ error: FOLDER_NOT_FOUND, folderId })
                return
            }

            if (result?.error) {
                res.status(409).json(result)
                return
            }

            res.json(result)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.get('/:runId', async (req, res) => {
        try {
            const run = await getImportRun(req.params.runId)

            if (!run) {
                res.status(404).json({ error: 'import_run_not_found', runId: req.params.runId })
                return
            }

            res.json(run)
        } catch (error) {
            res.status(500).json({ error: error.message })
        }
    })

    router.post('/', async (req, res) => {
        try {
            const mid = typeof req.body?.mid === 'string' && req.body.mid.trim()
                ? req.body.mid.trim()
                : DEFAULT_BILI_MID
            const scope = typeof req.body?.scope === 'string' && req.body.scope.trim()
                ? req.body.scope.trim()
                : undefined

            const result = await startImport({ mid, scope })

            if (result?.error) {
                res.status(409).json(result)
                return
            }

            res.status(202).json(result)
        } catch (error) {
            res.status(400).json({ error: error.message })
        }
    })

    return router
}
