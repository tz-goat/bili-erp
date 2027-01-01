import { DEFAULT_BILI_MID } from '../config/env.js'
import { migrateDatabase, getDatabase } from '../adapters/db/sqlite.js'
import { TABLES } from '../adapters/db/schema.js'
import { WATCH_LATER_STATUS } from '../domain/watch-later.js'
import { createExploreDailyRediscoveryView, createExploreSearchItemRow } from '../domain/explore-view.js'
import { formatDateTime } from './format-datetime.js'
import {
    buildExcludeBindings,
    buildInBindings,
    buildMembershipSql,
    resolveExploreExcludeSourceFolderIds,
    resolveExploreMid
} from './explore-inventory-core.js'
import { INVALID_SAMPLE_TITLE } from '../domain/agent-classify.js'
import { listExploreInventoryRowsForDaily } from './search-explore-inventory.js'
import {
    createSeededRandom,
    getExploreOneYearCutoffDate,
    getShanghaiDayKey,
    hashSeedString
} from './explore-time.js'

const MAX_DAILY_ITEMS = 5

/**
 * 按需生成或复用当日重温列表；失效项移除，不补抽。
 */
export async function getDailyRediscovery({ mid = DEFAULT_BILI_MID, dayKey = getShanghaiDayKey() } = {}) {
    migrateDatabase()

    const normalizedMid = resolveExploreMid(mid)
    const excludeSourceFolderIds = resolveExploreExcludeSourceFolderIds(normalizedMid, [])
    const database = getDatabase()
    const snapshot = database.prepare(`
        SELECT day_key, item_ids_json
        FROM ${TABLES.exploreDailySnapshots}
        WHERE source_mid = ?
    `).get(normalizedMid)

    let itemIds

    if (snapshot?.day_key === dayKey) {
        itemIds = parseItemIds(snapshot.item_ids_json)
    } else {
        itemIds = pickDailyItemIds({
            mid: normalizedMid,
            dayKey,
            excludeSourceFolderIds
        })
        upsertSnapshot({ mid: normalizedMid, dayKey, itemIds })
    }

    const items = loadDailyItems({
        itemIds,
        mid: normalizedMid,
        excludeSourceFolderIds
    })

    return createExploreDailyRediscoveryView({ dayKey, items })
}

function pickDailyItemIds({ mid, dayKey, excludeSourceFolderIds }) {
    const cutoffDate = getExploreOneYearCutoffDate(dayKey)
    const candidates = listExploreInventoryRowsForDaily({
        mid,
        excludeSourceFolderIds,
        favBeforeDate: cutoffDate
    }).filter((row) => row.title !== INVALID_SAMPLE_TITLE)

    if (candidates.length === 0) {
        return []
    }

    const groups = new Map()

    for (const row of candidates) {
        const key = row.primary_folder_id || '__watch_later__'
        const bucket = groups.get(key) || []
        bucket.push(row)
        groups.set(key, bucket)
    }

    const random = createSeededRandom(hashSeedString(`${mid}:${dayKey}`))
    const groupKeys = [...groups.keys()]

    for (const key of groupKeys) {
        groups.set(key, shuffleInPlace(groups.get(key), random))
    }

    shuffleInPlace(groupKeys, random)

    const picked = []
    const pickedIds = new Set()

    while (picked.length < MAX_DAILY_ITEMS) {
        let progressed = false

        for (const key of groupKeys) {
            const bucket = groups.get(key) || []

            while (bucket.length > 0) {
                const candidate = bucket.shift()

                if (pickedIds.has(candidate.id)) {
                    continue
                }

                picked.push(candidate)
                pickedIds.add(candidate.id)
                progressed = true
                break
            }

            if (picked.length >= MAX_DAILY_ITEMS) {
                break
            }
        }

        if (!progressed) {
            break
        }
    }

    return picked.map((row) => row.id)
}

function loadDailyItems({ itemIds, mid, excludeSourceFolderIds }) {
    if (itemIds.length === 0) {
        return []
    }

    const database = getDatabase()
    const { inventoryCte } = buildMembershipSql({ excludeSourceFolderIds })
    const { placeholders, bindings } = buildInBindings(itemIds, 'item')
    const cutoffDate = getExploreOneYearCutoffDate(getShanghaiDayKey())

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
        WHERE i.id IN (${placeholders})
          AND inv.earliest_fav_time IS NOT NULL
          AND substr(inv.earliest_fav_time, 1, 10) <= $favBeforeDate
          AND TRIM(i.title) != ''
          AND i.title != $invalidTitle
          AND i.source_bvid IS NOT NULL
          AND TRIM(i.source_bvid) != ''
          AND i.duration_seconds > 0
        ORDER BY inv.earliest_fav_time ASC, i.id ASC
    `).all({
        sourceMid: mid,
        pendingStatus: WATCH_LATER_STATUS.pending,
        favBeforeDate: cutoffDate,
        invalidTitle: INVALID_SAMPLE_TITLE,
        ...buildExcludeBindings(excludeSourceFolderIds),
        ...bindings
    })

    const order = new Map(itemIds.map((id, index) => [id, index]))
    const sourcesByItem = loadDailySources({ database, itemIds, mid, excludeSourceFolderIds })

    return rows
        .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0))
        .map((row) => mapDailyRow(row, sourcesByItem.get(row.id) || []))
}

function loadDailySources({ database, itemIds, mid, excludeSourceFolderIds }) {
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
        sourceMid: mid,
        pendingStatus: WATCH_LATER_STATUS.pending,
        ...buildExcludeBindings(excludeSourceFolderIds),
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

function upsertSnapshot({ mid, dayKey, itemIds }) {
    const database = getDatabase()
    const now = new Date().toISOString()

    database.prepare(`
        INSERT INTO ${TABLES.exploreDailySnapshots} (source_mid, day_key, item_ids_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(source_mid) DO UPDATE SET
            day_key = excluded.day_key,
            item_ids_json = excluded.item_ids_json,
            updated_at = excluded.updated_at
    `).run(mid, dayKey, JSON.stringify(itemIds), now, now)
}

function parseItemIds(rawJson) {
    try {
        const parsed = JSON.parse(rawJson)
        return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : []
    } catch {
        return []
    }
}

function mapDailyRow(row, sources) {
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

function formatDurationLabel(seconds) {
    const totalSeconds = Number(seconds) || 0
    const minutes = Math.floor(totalSeconds / 60)
    const remainSeconds = totalSeconds % 60
    return `${String(minutes).padStart(2, '0')}:${String(remainSeconds).padStart(2, '0')}`
}

function shuffleInPlace(items, random) {
    for (let index = items.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [items[index], items[swapIndex]] = [items[swapIndex], items[index]]
    }

    return items
}