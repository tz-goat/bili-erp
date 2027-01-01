import { TABLES } from '../adapters/db/schema.js'
import { DEFAULT_BILI_MID } from '../config/env.js'
import { getDatabase } from '../adapters/db/sqlite.js'

/**
 * 探索库存的成员关系：有效收藏夹归属 + 待处理稍后再看。
 * excludeSourceFolderIds 为平台 media_id（source_folder_id）。
 */
export function buildMembershipSql({ excludeSourceFolderIds = [] } = {}) {
    const excludePlaceholders = excludeSourceFolderIds.map((_, index) => `$exclude_${index}`).join(', ')
    const excludeClause = excludeSourceFolderIds.length > 0
        ? ` AND f.source_folder_id NOT IN (${excludePlaceholders})`
        : ''

    const folderSql = `
        SELECT
            i.id AS item_id,
            'folder' AS source_type,
            f.id AS folder_id,
            f.title AS folder_title,
            f.source_folder_id,
            sfi.source_fav_time AS source_time,
            CASE WHEN sfi.source_fav_time IS NULL OR sfi.source_fav_time = '' THEN 1 ELSE 0 END AS missing_time
        FROM ${TABLES.sourceFolderItems} AS sfi
        JOIN ${TABLES.sourceFolders} AS f ON f.id = sfi.folder_id
        JOIN ${TABLES.sourceItems} AS i ON i.id = sfi.item_id
        WHERE f.source_mid = $sourceMid
          AND sfi.is_active = 1
          ${excludeClause}
    `

    const watchLaterSql = `
        SELECT
            i.id AS item_id,
            'watch_later' AS source_type,
            NULL AS folder_id,
            '稍后再看' AS folder_title,
            NULL AS source_folder_id,
            swl.source_added_at AS source_time,
            CASE WHEN swl.source_added_at IS NULL OR swl.source_added_at = '' THEN 1 ELSE 0 END AS missing_time
        FROM ${TABLES.sourceWatchLaterItems} AS swl
        JOIN ${TABLES.sourceItems} AS i ON i.id = swl.item_id
        LEFT JOIN ${TABLES.watchLaterState} AS wls ON wls.item_id = swl.item_id
        WHERE swl.is_active = 1
          AND (wls.status IS NULL OR wls.status = $pendingStatus)
    `

    return {
        membershipCte: `
            membership AS (
                ${folderSql}
                UNION ALL
                ${watchLaterSql}
            )
        `,
        inventoryCte: `
            membership AS (
                ${folderSql}
                UNION ALL
                ${watchLaterSql}
            ),
            item_inventory AS (
                SELECT
                    item_id,
                    MIN(CASE WHEN missing_time = 1 THEN NULL ELSE source_time END) AS earliest_fav_time,
                    MAX(CASE WHEN source_type = 'watch_later' THEN 1 ELSE 0 END) AS has_watch_later
                FROM membership
                GROUP BY item_id
            )
        `,
        excludeSourceFolderIds
    }
}

export function buildExcludeBindings(excludeSourceFolderIds = []) {
    const bindings = {}

    for (const [index, folderId] of excludeSourceFolderIds.entries()) {
        bindings[`exclude_${index}`] = folderId
    }

    return bindings
}

export function buildInBindings(values, prefix) {
    const placeholders = values.map((_, index) => `$${prefix}_${index}`).join(', ')
    const bindings = {}

    for (const [index, value] of values.entries()) {
        bindings[`${prefix}_${index}`] = value
    }

    return { placeholders, bindings }
}

export function getPlaybackBindingMediaId(mid = DEFAULT_BILI_MID) {
    const row = getDatabase().prepare(`
        SELECT source_media_id
        FROM ${TABLES.explorePlaybackBindings}
        WHERE source_mid = ?
    `).get(resolveExploreMid(mid))

    return row?.source_media_id ? String(row.source_media_id) : null
}

export function getPlaybackBinding(mid = DEFAULT_BILI_MID) {
    return getDatabase().prepare(`
        SELECT source_mid, source_media_id, local_folder_id, title, bind_state
        FROM ${TABLES.explorePlaybackBindings}
        WHERE source_mid = ?
    `).get(resolveExploreMid(mid)) || null
}

export function resolveExploreExcludeSourceFolderIds(mid = DEFAULT_BILI_MID, extra = []) {
    const bindingMediaId = getPlaybackBindingMediaId(mid)
    const merged = [...extra]

    if (bindingMediaId) {
        merged.push(bindingMediaId)
    }

    return resolveDefaultExcludeSourceFolderIds(merged)
}

export function resolveDefaultExcludeSourceFolderIds(extra = []) {
    const fromEnv = (process.env.EXPLORE_EXCLUDE_SOURCE_FOLDER_IDS || '')
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)

    return [...new Set([...fromEnv, ...extra])]
}

export function resolveExploreMid(mid) {
    return (mid || DEFAULT_BILI_MID).trim()
}