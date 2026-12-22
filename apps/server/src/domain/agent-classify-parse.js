import { AGENT_CLASSIFY_OUTCOMES } from './agent-classify.js'

function stripJsonFence(text) {
    const trimmed = text.trim()
    if (trimmed.startsWith('```')) {
        return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    }

    return trimmed
}

export function parseJsonObject(rawJson) {
    try {
        const parsed = JSON.parse(stripJsonFence(rawJson))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed
        }
    } catch {
        // fall through
    }

    const error = new Error('json_parse_failed')
    error.code = 'invalid_classify_response'
    throw error
}

/**
 * 单条：最多 3 个候选；也接受 stay / no_match 顶层 outcome。
 */
export function parseSingleClassifyPayload(rawJson) {
    const parsed = parseJsonObject(rawJson)
    const outcome = normalizeOutcome(parsed.outcome)

    if (outcome === AGENT_CLASSIFY_OUTCOMES.stay || outcome === AGENT_CLASSIFY_OUTCOMES.noMatch) {
        return { outcome, candidates: [] }
    }

    const rawCandidates = Array.isArray(parsed.candidates) ? parsed.candidates : []
    const candidates = rawCandidates
        .map((entry) => ({
            folderId: typeof entry?.folderId === 'string' ? entry.folderId.trim() : '',
            reason: typeof entry?.reason === 'string' ? entry.reason.trim() : '',
            evidenceTags: normalizeEvidenceTags(entry?.evidenceTags)
        }))
        .filter((entry) => entry.folderId !== '')

    if (candidates.length === 0 && outcome === AGENT_CLASSIFY_OUTCOMES.noMatch) {
        return { outcome: AGENT_CLASSIFY_OUTCOMES.noMatch, candidates: [] }
    }

    if (candidates.length === 0 && outcome === AGENT_CLASSIFY_OUTCOMES.stay) {
        return { outcome: AGENT_CLASSIFY_OUTCOMES.stay, candidates: [] }
    }

    return { outcome: AGENT_CLASSIFY_OUTCOMES.folder, candidates }
}

/**
 * 批量：每条一条结果；缺项或坏项在 application 层标 no_result。
 */
export function parseBatchClassifyPayload(rawJson) {
    const parsed = parseJsonObject(rawJson)
    const results = Array.isArray(parsed.results) ? parsed.results : null

    if (!results) {
        const error = new Error('missing_results')
        error.code = 'invalid_classify_response'
        throw error
    }

    return results.map((entry) => ({
        itemId: typeof entry?.itemId === 'string' ? entry.itemId.trim() : '',
        outcome: normalizeOutcome(entry?.outcome),
        folderId: typeof entry?.folderId === 'string' ? entry.folderId.trim() : '',
        reason: typeof entry?.reason === 'string' ? entry.reason.trim() : ''
    }))
}

function normalizeOutcome(raw) {
    if (raw === AGENT_CLASSIFY_OUTCOMES.stay || raw === 'stay_in_current') {
        return AGENT_CLASSIFY_OUTCOMES.stay
    }

    if (raw === AGENT_CLASSIFY_OUTCOMES.noMatch || raw === 'no_match') {
        return AGENT_CLASSIFY_OUTCOMES.noMatch
    }

    if (raw === AGENT_CLASSIFY_OUTCOMES.folder || raw === 'target_folder' || raw === 'folder') {
        return AGENT_CLASSIFY_OUTCOMES.folder
    }

    return AGENT_CLASSIFY_OUTCOMES.noResult
}

function normalizeEvidenceTags(raw) {
    if (!Array.isArray(raw)) {
        return []
    }

    return raw.filter((tag) => typeof tag === 'string' && tag.trim() !== '').map((tag) => tag.trim())
}