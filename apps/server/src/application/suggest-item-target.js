import crypto from 'node:crypto'

import { completeChatJson as defaultCompleteChatJson } from '../adapters/llm/deepseek.js'
import { getDatabase, migrateDatabase, withTransaction } from '../adapters/db/sqlite.js'
import { ENUMS, TABLES } from '../adapters/db/schema.js'
import {
    AGENT_CLASSIFY_OUTCOMES,
    createAgentClassifyError,
    INVALID_CLASSIFY_RESPONSE,
    LLM_NOT_CONFIGURED,
    LLM_REQUEST_FAILED
} from '../domain/agent-classify.js'
import { listAgentTargetFoldersForItem, isFolderIdAllowedForItem } from '../domain/agent-classify-policy.js'
import { parseSingleClassifyPayload } from '../domain/agent-classify-parse.js'
import { buildSingleUserPrompt, SINGLE_CLASSIFY_SYSTEM_PROMPT } from '../domain/agent-classify-prompt.js'
import {
    createSuggestionCandidate,
    createSuggestionResult,
    createSkippedSuggestionResult,
    DEFAULT_CANDIDATE_LIMIT,
    SUGGESTION_GENERATED_BY,
    SUGGESTION_SKIP_REASONS
} from '../domain/suggestion.js'
import { formatDateTime } from './format-datetime.js'
import { findFolderTitleInCatalog, loadAgentClassifyCatalog } from './agent-classify-catalog.js'

const SKIP_MESSAGES = {
    [SUGGESTION_SKIP_REASONS.itemNotFound]: '收藏项不存在，无法生成归位建议',
    [SUGGESTION_SKIP_REASONS.noCandidateMatched]: '未找到合适收藏夹',
    [SUGGESTION_SKIP_REASONS.alreadyInFolder]: '建议留在当前收藏夹'
}

/**
 * 按需为单条收藏项生成归位候选（Agent），并落一份新的建议分组。
 */
export async function suggestItemTarget({ itemId, payload, completeChatJson = defaultCompleteChatJson } = {}) {
    migrateDatabase()

    const database = getDatabase()
    const generatedAt = new Date().toISOString()
    const context = normalizeContext(database, payload)

    const item = findItem(database, itemId)
    if (!item) {
        return createSkippedResult({ itemId, generatedAt, reason: SUGGESTION_SKIP_REASONS.itemNotFound })
    }

    const catalog = loadAgentClassifyCatalog(database)
    const excludeFolderId = context.contextType === 'folder' ? context.contextFolderId : null
    const eligibleFolders = listAgentTargetFoldersForItem({ catalog, item, excludeFolderId })

    const contextFolderTitle = excludeFolderId ? findFolderTitleInCatalog(catalog, excludeFolderId) : ''
    const userPrompt = buildSingleUserPrompt({
        item,
        contextFolderId: excludeFolderId,
        contextFolderTitle,
        eligibleFolders
    })

    let parsed
    try {
        const rawJson = await completeChatJson({ system: SINGLE_CLASSIFY_SYSTEM_PROMPT, user: userPrompt })
        parsed = parseSingleClassifyPayload(rawJson)
    } catch (error) {
        return mapLlmError(error)
    }

    if (parsed.outcome === AGENT_CLASSIFY_OUTCOMES.stay) {
        return createSkippedResult({
            itemId,
            generatedAt,
            reason: SUGGESTION_SKIP_REASONS.alreadyInFolder
        })
    }

    if (parsed.outcome === AGENT_CLASSIFY_OUTCOMES.noMatch || eligibleFolders.length === 0) {
        return createSkippedResult({
            itemId,
            generatedAt,
            reason: SUGGESTION_SKIP_REASONS.noCandidateMatched
        })
    }

    const candidates = parsed.candidates
        .filter((entry) =>
            isFolderIdAllowedForItem({
                folderId: entry.folderId,
                catalog,
                item,
                excludeFolderId
            }))
        .slice(0, context.limit)
        .map((entry, index) =>
            createSuggestionCandidate({
                folderId: entry.folderId,
                folderTitle: findFolderTitleInCatalog(catalog, entry.folderId),
                rank: index + 1,
                reason: entry.reason || 'Agent 推荐',
                evidenceTags: entry.evidenceTags
            }))

    if (candidates.length === 0) {
        return createSkippedResult({
            itemId,
            generatedAt,
            reason: SUGGESTION_SKIP_REASONS.noCandidateMatched
        })
    }

    const suggestionGroupId = createSuggestionGroupId(generatedAt)
    persistCandidates(database, {
        suggestionGroupId,
        itemId,
        context,
        candidates,
        generatedAt
    })

    return createSuggestionResult({
        itemId,
        suggestionGroupId,
        generatedAt: formatDateTime(generatedAt),
        generatedBy: SUGGESTION_GENERATED_BY.ai,
        candidates,
        skipped: null
    })
}

function normalizeContext(database, payload) {
    const body = payload ?? {}
    const contextType = ENUMS.suggestionContextType.includes(body.contextType)
        ? body.contextType
        : ENUMS.suggestionContextType[0]
    const limit = Number.isInteger(body.limit) && body.limit > 0 ? body.limit : DEFAULT_CANDIDATE_LIMIT

    return {
        contextType,
        contextFolderId: findFolderId(database, body.contextContainerId),
        limit
    }
}

function createSkippedResult({ itemId, generatedAt, reason }) {
    return createSkippedSuggestionResult(reason, SKIP_MESSAGES[reason], {
        itemId,
        generatedAt: formatDateTime(generatedAt),
        generatedBy: SUGGESTION_GENERATED_BY.ai
    })
}

function mapLlmError(error) {
    if (error?.code === 'llm_not_configured') {
        return createAgentClassifyError(LLM_NOT_CONFIGURED)
    }

    if (error?.code === 'invalid_classify_response') {
        return createAgentClassifyError(INVALID_CLASSIFY_RESPONSE, { message: error.message })
    }

    return createAgentClassifyError(LLM_REQUEST_FAILED, {
        message: error instanceof Error ? error.message : 'unknown'
    })
}

function findItem(database, itemId) {
    if (typeof itemId !== 'string' || itemId.trim() === '') {
        return null
    }

    return database.prepare(`
        SELECT id, title, intro
        FROM ${TABLES.sourceItems}
        WHERE id = ?
    `).get(itemId.trim()) || null
}

function findFolderId(database, folderId) {
    if (typeof folderId !== 'string' || folderId.trim() === '') {
        return null
    }

    const row = database.prepare(`SELECT id FROM ${TABLES.sourceFolders} WHERE id = ?`).get(folderId.trim())
    return row?.id || null
}

function persistCandidates(database, { suggestionGroupId, itemId, context, candidates, generatedAt }) {
    withTransaction((transaction) => {
        const insertStatement = transaction.prepare(`
            INSERT INTO ${TABLES.itemSuggestions} (
                id,
                suggestion_group_id,
                item_id,
                context_type,
                context_folder_id,
                candidate_folder_id,
                rank,
                reason,
                evidence_tags_json,
                generated_by,
                generated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)

        for (const candidate of candidates) {
            insertStatement.run(
                createSuggestionId(generatedAt),
                suggestionGroupId,
                itemId,
                context.contextType,
                context.contextFolderId,
                candidate.folderId,
                candidate.rank,
                candidate.reason,
                JSON.stringify(candidate.evidenceTags),
                SUGGESTION_GENERATED_BY.ai,
                generatedAt
            )
        }
    })
}

function createSuggestionGroupId(isoString) {
    return `sg_${toCompactTimestamp(isoString)}_${crypto.randomUUID().slice(0, 6)}`
}

function createSuggestionId(isoString) {
    return `sug_${toCompactTimestamp(isoString)}_${crypto.randomUUID().slice(0, 6)}`
}

function toCompactTimestamp(isoString) {
    return isoString.slice(0, 19).replace(/[-:T]/g, '')
}