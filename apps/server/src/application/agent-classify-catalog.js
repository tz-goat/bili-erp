import { getDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { AGENT_FOLDER_SAMPLE_LIMIT, INVALID_SAMPLE_TITLE } from '../domain/agent-classify.js'
import { getPlaybackBinding } from './explore-inventory-core.js'
import { DEFAULT_BILI_MID } from '../config/env.js'

/**
 * 从本地快照组装 Agent 分类目录：全夹 + 样本 + 关键夹词表。
 */
export function loadAgentClassifyCatalog(database = getDatabase()) {
    const folders = database.prepare(`
        SELECT
            f.id AS folder_id,
            f.source_folder_id,
            f.title AS folder_title,
            f.attr,
            CASE WHEN k.folder_id IS NOT NULL THEN 1 ELSE 0 END AS is_key_folder,
            p.include_topics,
            p.exclude_topics
        FROM ${TABLES.sourceFolders} AS f
        LEFT JOIN ${TABLES.keyFolders} AS k ON k.folder_id = f.id
        LEFT JOIN ${TABLES.folderProfiles} AS p ON p.folder_id = f.id
        ORDER BY f.sort_order ASC, f.id ASC
    `).all()

    const samplesByFolder = loadSampleTitlesByFolder(
        database,
        folders.map((row) => row.folder_id)
    )

    const playbackBinding = getPlaybackBinding(DEFAULT_BILI_MID)

    return folders
        .filter((row) => {
            if (!playbackBinding) {
                return true
            }

            if (playbackBinding.local_folder_id && row.folder_id === playbackBinding.local_folder_id) {
                return false
            }

            return String(row.source_folder_id) !== String(playbackBinding.source_media_id)
        })
        .map((row) => ({
        folderId: row.folder_id,
        folderTitle: row.folder_title,
        attr: row.attr,
        isKeyFolder: row.is_key_folder === 1,
        includeTopics: row.include_topics || '',
        excludeTopics: row.exclude_topics || '',
        sampleTitles: samplesByFolder.get(row.folder_id) || []
    }))
}

/** 按夹取最近 N 条标题；走 idx_source_folder_items_folder，避免全表 membership 扫进内存。 */
function loadSampleTitlesByFolder(database, folderIds) {
    const map = new Map()
    if (folderIds.length === 0) {
        return map
    }

    const statement = database.prepare(`
        SELECT i.title
        FROM ${TABLES.sourceFolderItems} AS sfi
        JOIN ${TABLES.sourceItems} AS i ON i.id = sfi.item_id
        WHERE sfi.folder_id = ? AND sfi.is_active = 1
            AND TRIM(i.title) != ''
            AND i.title != ?
        ORDER BY sfi.source_fav_time DESC, i.id ASC
        LIMIT ?
    `)

    for (const folderId of folderIds) {
        const rows = statement.all(folderId, INVALID_SAMPLE_TITLE, AGENT_FOLDER_SAMPLE_LIMIT)
        map.set(
            folderId,
            rows.map((row) => row.title || '')
        )
    }

    return map
}

export function findFolderTitleInCatalog(catalog, folderId) {
    return catalog.find((folder) => folder.folderId === folderId)?.folderTitle || ''
}