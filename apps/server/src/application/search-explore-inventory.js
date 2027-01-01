import { DEFAULT_BILI_MID } from '../config/env.js'
import { migrateDatabase, getDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { WATCH_LATER_STATUS } from '../domain/watch-later.js'
import {
    buildLikePattern,
    hasExploreSearchCriteria,
    parseExploreSearchInput,
} from '../domain/explore-search.js'
import {
    createEmptyExploreSearchView,
    createExplorePagination,
    createExploreSearchItemRow
} from '../domain/explore-view.js'
import { formatDateTime } from './format-datetime.js'
import {
    buildExcludeBindings,
    buildInBindings,
    buildMembershipSql,
    resolveExploreExcludeSourceFolderIds,
    resolveExploreMid
} from './explore-inventory-core.js'

/**
 * 探索全库普通搜索：跨夹去重、空格 AND、只读。
 */
export async function searchExploreInventory(rawFilters = {}, { mid = DEFAULT_BILI_MID } = {}) {
    migrateDatabase()

    const filters = parseExploreSearchInput(rawFilters)
    const normalizedMid = resolveExploreMid(mid)
    const excludeSourceFolderIds = resolveExploreExcludeSourceFolderIds(normalizedMid, filters.excludeSourceFolderIds)

    if (!hasExploreSearchCriteria({ ...filters, excludeSourceFolderIds: [] })) {
        return { ...createEmptyExploreSearchView(), error: 'missing_criteria' }
    }

    const { whereSql, whereParams, orderSql, orderParams } = buildSearchSql(filters, {
        mid: normalizedMid,
        excludeSourceFolderIds
    })

    const { inventoryCte } = buildMembershipSql({ excludeSourceFolderIds })
    const database = getDatabase()
    const whereBindings = buildExploreBindings({
        mid: normalizedMid,
        excludeSourceFolderIds,
        params: whereParams
    })
    const listBindings = buildExploreBindings({
        mid: normalizedMid,
        excludeSourceFolderIds,
        params: { ...whereParams, ...orderParams }
    })

    const countRow = database.prepare(`
        WITH ${inventoryCte}
        SELECT COUNT(*) AS total
        FROM item_inventory AS inv
        JOIN ${TABLES.sourceItems} AS i ON i.id = inv.item_id
        ${whereSql}
    `).get(whereBindings)

    const total = Number(countRow?.total) || 0
    const offset = (filters.page - 1) * filters.pageSize

    const rows = database.prepare(`
        WITH ${inventoryCte}
        SELECT
            i.id,
            i.source_bvid,
            i.title,
            i.upper_name,
            i.duration_seconds,
            inv.earliest_fav_time
        FROM item_inventory AS inv
        JOIN ${TABLES.sourceItems} AS i ON i.id = inv.item_id
        ${whereSql}
        ORDER BY ${orderSql}
        LIMIT $pageSize OFFSET $offset
    `).all({
        ...listBindings,
        pageSize: filters.pageSize,
        offset
    })

    const itemIds = rows.map((row) => row.id)
    const sourcesByItem = loadSourcesByItemIds({
        database,
        itemIds,
        mid: normalizedMid,
        excludeSourceFolderIds
    })

    return {
        items: rows.map((row) => mapRow(row, sourcesByItem.get(row.id) || [])),
        pagination: createExplorePagination({
            page: filters.page,
            pageSize: filters.pageSize,
            total
        })
    }
}

export function listExploreInventoryRowsForDaily({
    mid = DEFAULT_BILI_MID,
    excludeSourceFolderIds = [],
    favBeforeDate
} = {}) {
    migrateDatabase()

    const normalizedMid = resolveExploreMid(mid)
    const excludes = resolveExploreExcludeSourceFolderIds(mid, excludeSourceFolderIds)
    const { inventoryCte } = buildMembershipSql({ excludeSourceFolderIds: excludes })
    const database = getDatabase()

    return database.prepare(`
        WITH ${inventoryCte}
        SELECT
            i.id,
            i.source_bvid,
            i.title,
            i.upper_name,
            i.duration_seconds,
            inv.earliest_fav_time,
            (
                SELECT m.folder_id
                FROM membership AS m
                WHERE m.item_id = i.id AND m.source_type = 'folder'
                ORDER BY m.source_time ASC, m.folder_id ASC
                LIMIT 1
            ) AS primary_folder_id
        FROM item_inventory AS inv
        JOIN ${TABLES.sourceItems} AS i ON i.id = inv.item_id
        WHERE inv.earliest_fav_time IS NOT NULL
          AND substr(inv.earliest_fav_time, 1, 10) <= $favBeforeDate
          AND i.source_bvid IS NOT NULL
          AND TRIM(i.source_bvid) != ''
    `).all(buildExploreBindings({
        mid: normalizedMid,
        excludeSourceFolderIds: excludes,
        params: { favBeforeDate }
    }))
}

function buildSearchSql(filters, { mid, excludeSourceFolderIds }) {
    const clauses = []
    const params = {}

    for (const [index, token] of filters.tokens.entries()) {
        const key = `token_${index}`
        const likeKey = `like_${index}`
        params[likeKey] = buildLikePattern(token)
        clauses.push(`(
            i.title LIKE $${likeKey} ESCAPE '\\'
            OR i.upper_name LIKE $${likeKey} ESCAPE '\\'
            OR IFNULL(i.intro, '') LIKE $${likeKey} ESCAPE '\\'
            OR IFNULL(i.source_bvid, '') LIKE $${likeKey} ESCAPE '\\'
            OR EXISTS (
                SELECT 1
                FROM membership AS m
                WHERE m.item_id = i.id
                  AND m.source_type = 'folder'
                  AND m.folder_title LIKE $${likeKey} ESCAPE '\\'
            )
        )`)
    }

    if (filters.folderId) {
        clauses.push(`
            EXISTS (
                SELECT 1
                FROM membership AS m
                WHERE m.item_id = i.id
                  AND m.source_type = 'folder'
                  AND m.folder_id = $folderId
            )
        `)
        params.folderId = filters.folderId
    }

    if (filters.watchLater) {
        clauses.push('inv.has_watch_later = 1')
    }

    if (filters.upper) {
        clauses.push('i.upper_name LIKE $upperLike ESCAPE \'\\\'')
        params.upperLike = buildLikePattern(filters.upper)
    }

    if (filters.durationMin != null) {
        clauses.push('i.duration_seconds >= $durationMin')
        params.durationMin = filters.durationMin
    }

    if (filters.durationMax != null) {
        clauses.push('i.duration_seconds <= $durationMax')
        params.durationMax = filters.durationMax
    }

    if (filters.favFrom) {
        clauses.push(`inv.earliest_fav_time IS NOT NULL AND substr(inv.earliest_fav_time, 1, 10) >= $favFrom`)
        params.favFrom = filters.favFrom
    }

    if (filters.favTo) {
        clauses.push(`inv.earliest_fav_time IS NOT NULL AND substr(inv.earliest_fav_time, 1, 10) <= $favTo`)
        params.favTo = filters.favTo
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const orderParams = {}
    const orderParts = ['inv.earliest_fav_time DESC', 'i.id ASC']
    const exactBv = guessExactBvid(filters.q)

    if (exactBv) {
        orderParams.exactBv = exactBv.toLowerCase()
        orderParts.unshift('CASE WHEN lower(i.source_bvid) = $exactBv THEN 0 ELSE 1 END')
    }

    if (filters.tokens.length > 0) {
        orderParts.unshift(`CASE
            WHEN i.title LIKE $like_0 ESCAPE '\\' OR i.upper_name LIKE $like_0 ESCAPE '\\' THEN 0
            ELSE 1
           END`)
    }

    const orderSql = orderParts.join(', ')

    return { whereSql, whereParams: params, orderParams, orderSql, mid, excludeSourceFolderIds }
}

function buildExploreBindings({ mid, excludeSourceFolderIds, params }) {
    return {
        sourceMid: mid,
        pendingStatus: WATCH_LATER_STATUS.pending,
        ...params,
        ...buildExcludeBindings(excludeSourceFolderIds)
    }
}

function loadSourcesByItemIds({ database, itemIds, mid, excludeSourceFolderIds }) {
    if (itemIds.length === 0) {
        return new Map()
    }

    const { membershipCte } = buildMembershipSql({ excludeSourceFolderIds })
    const { placeholders, bindings } = buildInBindings(itemIds, 'item')
    const rows = database.prepare(`
        WITH ${membershipCte}
        SELECT
            m.item_id,
            m.source_type,
            m.folder_id,
            m.folder_title,
            m.source_time
        FROM membership AS m
        WHERE m.item_id IN (${placeholders})
        ORDER BY m.item_id, m.source_type DESC, m.source_time ASC
    `).all({
        ...buildExploreBindings({ mid, excludeSourceFolderIds, params: {} }),
        ...bindings
    })

    const map = new Map()

    for (const row of rows) {
        const bucket = map.get(row.item_id) || []
        bucket.push({
            type: row.source_type,
            folderId: row.folder_id,
            folderTitle: row.folder_title,
            favTime: formatDateTime(row.source_time)
        })
        map.set(row.item_id, bucket)
    }

    return map
}

function mapRow(row, sources) {
    const bvid = row.source_bvid?.trim() || null

    return createExploreSearchItemRow({
        id: row.id,
        sourceBvid: bvid,
        title: row.title,
        upperName: row.upper_name,
        durationSeconds: Number(row.duration_seconds) || 0,
        durationLabel: formatDurationLabel(row.duration_seconds),
        favTime: formatDateTime(row.earliest_fav_time),
        sources,
        bilibiliUrl: bvid ? `https://www.bilibili.com/video/${bvid}` : null
    })
}

function guessExactBvid(query) {
    const trimmed = query.trim()
    if (!trimmed || /\s/.test(trimmed)) {
        return null
    }

    if (/^bv[a-zA-Z0-9]+$/i.test(trimmed)) {
        return trimmed.startsWith('bv') ? `BV${trimmed.slice(2)}` : trimmed
    }

    return null
}

function formatDurationLabel(seconds) {
    const totalSeconds = Number(seconds) || 0
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const remainSeconds = totalSeconds % 60

    return hours > 0
        ? `${hours}:${pad2(minutes)}:${pad2(remainSeconds)}`
        : `${pad2(minutes)}:${pad2(remainSeconds)}`
}

function pad2(value) {
    return String(value).padStart(2, '0')
}