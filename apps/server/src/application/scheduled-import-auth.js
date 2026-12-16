import {
    SCHEDULED_IMPORT_NOT_CONFIGURED,
    SCHEDULED_IMPORT_UNAUTHORIZED
} from '../domain/import-schedule.js'

export function authorizeScheduledImport(req) {
    const configuredToken = process.env.SCHEDULED_IMPORT_TOKEN?.trim() || ''
    if (!configuredToken) {
        return { error: SCHEDULED_IMPORT_NOT_CONFIGURED }
    }

    const header = req.headers.authorization
    const token =
        typeof header === 'string' && header.startsWith('Bearer ')
            ? header.slice('Bearer '.length).trim()
            : ''

    if (!token || token !== configuredToken) {
        return { error: SCHEDULED_IMPORT_UNAUTHORIZED }
    }

    return { ok: true }
}