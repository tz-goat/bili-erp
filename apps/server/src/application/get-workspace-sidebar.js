import { DEFAULT_BILI_MID } from '../config/env.js'
import { getDatabase, migrateDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { ITEM_DECISION_STATUS } from '../domain/item-decision.js'
import { WATCH_LATER_STATUS } from '../domain/watch-later.js'
import { WORKSPACE_CONTAINER_TYPES } from '../domain/workspace-view.js'
import {
    createEmptyWorkspaceSidebar,
    createSidebarContainerItem,
    createSidebarSection,
    WORKSPACE_SIDEBAR_SECTION_IDS
} from '../domain/workspace-sidebar.js'

/**
 * 工作区左栏的唯一数据来源。
 * 一次查完稍后再看待处理、收藏夹、关键标记、说明完成态与条目计数，
 * 让前端不用再打多次接口自己拼分区和默认选中项。
 */
export async function getWorkspaceSidebar({ mid = DEFAULT_BILI_MID } = {}) {
    migrateDatabase()

    const folderItems = listFolderRows(mid).map(mapFolderRowToSidebarItem)
    const keyFolderItems = folderItems.filter((item) => item.isKeyFolder)
    const normalFolderItems = folderItems.filter((item) => !item.isKeyFolder)
    const watchLaterItem = buildWatchLaterSidebarItem(countPendingWatchLater())

    return createEmptyWorkspaceSidebar({
        sections: [
            createSidebarSection({
                id: WORKSPACE_SIDEBAR_SECTION_IDS.watchLater,
                title: '稍后再看池',
                enabled: true,
                items: [watchLaterItem]
            }),
            createSidebarSection({
                id: WORKSPACE_SIDEBAR_SECTION_IDS.keyFolders,
                title: '关键收藏夹',
                items: keyFolderItems
            }),
            createSidebarSection({
                id: WORKSPACE_SIDEBAR_SECTION_IDS.folders,
                title: '普通收藏夹',
                items: normalFolderItems
            })
        ],
        defaultContainerId: resolveDefaultContainerId(watchLaterItem, keyFolderItems, normalFolderItems)
    })
}

/**
 * 左栏只需要「可见条目数」和「待处理数」，所以聚合直接在这条查询里算好，
 * 避免把 source_folder_items × item_decisions 的 join 细节漏到路由层。
 * 排序以导入时记下的 sort_order 为准，保证与平台顺序一致；
 * 失效收藏夹（is_active = 0）不进入左栏；sort_order 仅对仍有效的夹排序。
 */
function listFolderRows(mid) {
    return getDatabase().prepare(`
        SELECT
            f.id,
            f.source_folder_id,
            f.source_fid,
            f.title,
            CASE WHEN k.folder_id IS NULL THEN 0 ELSE 1 END AS is_key_folder,
            p.completed_at,
            COUNT(sfi.id) AS item_count,
            SUM(
                CASE
                    WHEN sfi.id IS NOT NULL
                        AND (d.status IS NULL OR d.status = $pendingStatus)
                    THEN 1
                    ELSE 0
                END
            ) AS pending_count
        FROM ${TABLES.sourceFolders} AS f
        LEFT JOIN ${TABLES.keyFolders} AS k ON k.folder_id = f.id
        LEFT JOIN ${TABLES.folderProfiles} AS p ON p.folder_id = f.id
        LEFT JOIN ${TABLES.sourceFolderItems} AS sfi
            ON sfi.folder_id = f.id AND sfi.is_active = 1
        LEFT JOIN ${TABLES.itemDecisions} AS d ON d.item_id = sfi.item_id
        WHERE f.source_mid = $sourceMid AND f.is_active = 1
        GROUP BY f.id
        ORDER BY f.sort_order IS NULL, f.sort_order ASC, f.rowid ASC
    `).all({
        sourceMid: mid,
        pendingStatus: ITEM_DECISION_STATUS.pending
    })
}

function mapFolderRowToSidebarItem(row) {
    const itemCount = Number(row.item_count) || 0

    return createSidebarContainerItem({
        id: row.id,
        type: WORKSPACE_CONTAINER_TYPES.folder,
        title: row.title,
        sourceFolderId: row.source_folder_id,
        sourceFid: row.source_fid,
        isKeyFolder: Boolean(row.is_key_folder),
        profileCompleted: Boolean(row.completed_at),
        itemCount,
        pendingCount: Number(row.pending_count) || 0,
        isEmpty: itemCount === 0
    })
}

/**
 * 待处理 = 来源仍 active，且本地状态缺失或仍为 pending。
 * transferred / deferred 已离开待处理入口，但仍保留 source_watch_later_items。
 */
function countPendingWatchLater() {
    const row = getDatabase().prepare(`
        SELECT COUNT(*) AS pending_count
        FROM ${TABLES.sourceWatchLaterItems} AS swl
        LEFT JOIN ${TABLES.watchLaterState} AS wls ON wls.item_id = swl.item_id
        WHERE swl.is_active = 1
          AND (wls.status IS NULL OR wls.status = $pendingStatus)
    `).get({
        pendingStatus: WATCH_LATER_STATUS.pending
    })

    return Number(row?.pending_count) || 0
}

function buildWatchLaterSidebarItem(pendingCount) {
    return createSidebarContainerItem({
        id: WORKSPACE_CONTAINER_TYPES.watchLater,
        type: WORKSPACE_CONTAINER_TYPES.watchLater,
        title: '稍后再看池',
        sourceFolderId: null,
        sourceFid: null,
        isKeyFolder: false,
        profileCompleted: false,
        itemCount: pendingCount,
        pendingCount,
        isEmpty: pendingCount === 0
    })
}

/**
 * 默认选中：有待处理的稍后再看优先，否则关键收藏夹，再普通收藏夹。
 */
function resolveDefaultContainerId(watchLaterItem, keyFolderItems, normalFolderItems) {
    if (watchLaterItem.itemCount > 0) {
        return watchLaterItem.id
    }

    const firstAvailableItem = keyFolderItems[0] || normalFolderItems[0]
    return firstAvailableItem ? firstAvailableItem.id : null
}
