import crypto from 'node:crypto'

import { completeChatJson as defaultCompleteChatJson } from '../adapters/llm/deepseek.js'
import { getDatabase, migrateDatabase, withTransaction } from '../adapters/db/sqlite.js'
import { ENUMS, TABLES } from '../adapters/db/schema.js'
import {
    AGENT_BATCH_ITEM_LIMIT,
    AGENT_CLASSIFY_OUTCOMES,
    createAgentClassifyError,
    INVALID_CLASSIFY_RESPONSE,
    LLM_NOT_CONFIGURED,
    LLM_REQUEST_FAILED
} from '../domain/agent-classify.js'
import { isFolderIdAllowedForItem, listAgentTargetFoldersForItem } from '../domain/agent-classify-policy.js'
import { parseBatchClassifyPayload } from '../domain/agent-classify-parse.js'
import { BATCH_CLASSIFY_SYSTEM_PROMPT, buildBatchUserPrompt } from '../domain/agent-classify-prompt.js'
import { SUGGESTION_GENERATED_BY } from '../domain/suggestion.js'
import { formatDateTime } from './format-datetime.js'
import { findFolderTitleInCatalog, loadAgentClassifyCatalog } from './agent-classify-catalog.js'

/**
 * 最多 20 条视频的 Agent 批量分类；一次 LLM 调用，落库仅有目标夹的结果。
 */
export async function suggestItemsBatch({ payload, completeChatJson = defaultCompleteChatJson } = {}) {
    migrateDatabase()

    const database = getDatabase()
    const generatedAt = new Date().toISOString()
    const context = normalizeContext(database, payload)
    const itemIds = normalizeItemIds(payload?.itemIds)

    if (itemIds.length === 0) {
        return createAgentClassifyError('invalid_batch_payload', { message: 'itemIds 不能为空' })
    }

    if (itemIds.length > AGENT_BATCH_ITEM_LIMIT) {
        return createAgentClassifyError('batch_limit_exceeded', {
            message: `一次最多 ${AGENT_BATCH_ITEM_LIMIT} 条`,
            limit: AGENT_BATCH_ITEM_LIMIT
        })
    }

    const items = findItems(database, itemIds)
    const missingIds = itemIds.filter((id) => !items.some((item) => item.id === id))
    if (missingIds.length > 0) {
        return createAgentClassifyError('item_not_found', { itemIds: missingIds })
    }

    const catalog = loadAgentClassifyCatalog(database)
    const excludeFolderId = context.contextType === 'folder' ? context.contextFolderId : null
    const contextFolderTitle = excludeFolderId ? findFolderTitleInCatalog(catalog, excludeFolderId) : ''

    const perItemAllowedIds = new Map()
    for (const item of items) {
        const allowed = listAgentTargetFoldersForItem({ catalog, item, excludeFolderId })
        perItemAllowedIds.set(item.id, allowed.map((folder) => folder.folderId))
    }

    const userPrompt = buildBatchUserPrompt({
        items,
        contextFolderId: excludeFolderId,
        contextFolderTitle,
        catalog,
        perItemAllowedIds
    })

    let rawResults
    try {
        const rawJson = await completeChatJson({ system: BATCH_CLASSIFY_SYSTEM_PROMPT, user: userPrompt })
        rawResults = parseBatchClassifyPayload(rawJson)
    } catch (error) {
        return mapLlmError(error)
    }

    const byItemId = new Map(rawResults.filter((row) => row.itemId).map((row) => [row.itemId, row]))
    const results = []

    for (const item of items) {
        const row = byItemId.get(item.id)
        const normalized = normalizeBatchRow({
            item,
            row,
            catalog,
            excludeFolderId,
            context,
            generatedAt,
            database
        })
        results.push(normalized)
    }

    return {
        generatedAt: formatDateTime(generatedAt),
        generatedBy: SUGGESTION_GENERATED_BY.ai,
        contextFolderId: context.contextFolderId,
        results
    }
}

function normalizeBatchRow({ item, row, catalog, excludeFolderId, context, generatedAt, database }) {
    const base = {
        itemId: item.id,
        itemTitle: item.title || '',
        outcome: AGENT_CLASSIFY_OUTCOMES.noResult,
        targetFolderId: null,
        targetFolderTitle: null,
        reason: '',
        suggestionGroupId: null
    }

    if (!row) {
        return base
    }

    base.reason = row.reason

    if (row.outcome === AGENT_CLASSIFY_OUTCOMES.stay) {
        return { ...base, outcome: AGENT_CLASSIFY_OUTCOMES.stay }
    }

    if (row.outcome === AGENT_CLASSIFY_OUTCOMES.noMatch) {
        return { ...base, outcome: AGENT_CLASSIFY_OUTCOMES.noMatch }
    }

    if (row.outcome === AGENT_CLASSIFY_OUTCOMES.folder && row.folderId) {
        const allowed = isFolderIdAllowedForItem({
            folderId: row.folderId,
            catalog,
            item,
            excludeFolderId
        })

        if (!allowed) {
            return base
        }

        const suggestionGroupId = createSuggestionGroupId(generatedAt)
        persistSingleCandidate(database, {
            suggestionGroupId,
            itemId: item.id,
            context,
            folderId: row.folderId,
            reason: row.reason || 'Agent 推荐',
            generatedAt
        })

        return {
            ...base,
            outcome: AGENT_CLASSIFY_OUTCOMES.folder,
            targetFolderId: row.folderId,
            targetFolderTitle: findFolderTitleInCatalog(catalog, row.folderId),
            suggestionGroupId
        }
    }

    return base
}

function normalizeContext(database, payload) {
    const body = payload ?? {}
    const contextType = ENUMS.suggestionContextType.includes(body.contextType)
        ? body.contextType
        : ENUMS.suggestionContextType[0]

    return {
        contextType,
        contextFolderId: findFolderId(database, body.contextContainerId)
    }
}

function normalizeItemIds(raw) {
    if (!Array.isArray(raw)) {
        return []
    }

    const seen = new Set()
    const ids = []

    for (const entry of raw) {
        if (typeof entry !== 'string') {
            continue
        }

        const id = entry.trim()
        if (!id || seen.has(id)) {
            continue
        }

        seen.add(id)
        ids.push(id)
    }

    return ids
}

function findItems(database, itemIds) {
    if (itemIds.length === 0) {
        return []
    }

    const placeholders = itemIds.map(() => '?').join(', ')
    return database.prepare(`
        SELECT id, title, intro
        FROM ${TABLES.sourceItems}
        WHERE id IN (${placeholders})
    `).all(...itemIds)
}

function findFolderId(database, folderId) {
    if (typeof folderId !== 'string' || folderId.trim() === '') {
        return null
    }

    const row = database.prepare(`SELECT id FROM ${TABLES.sourceFolders} WHERE id = ?`).get(folderId.trim())
    return row?.id || null
}

function persistSingleCandidate(database, { suggestionGroupId, itemId, context, folderId, reason, generatedAt }) {
    withTransaction((transaction) => {
        transaction.prepare(`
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
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, '[]', ?, ?)
        `).run(
            createSuggestionId(generatedAt),
            suggestionGroupId,
            itemId,
            context.contextType,
            context.contextFolderId,
            folderId,
            reason,
            SUGGESTION_GENERATED_BY.ai,
            generatedAt
        )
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

function createSuggestionGroupId(isoString) {
    return `sg_${toCompactTimestamp(isoString)}_${crypto.randomUUID().slice(0, 6)}`
}

function createSuggestionId(isoString) {
    return `sug_${toCompactTimestamp(isoString)}_${crypto.randomUUID().slice(0, 6)}`
}

function toCompactTimestamp(isoString) {
    return isoString.slice(0, 19).replace(/[-:T]/g, '')
}