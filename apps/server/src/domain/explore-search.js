/** 探索普通搜索默认分页。 */
export const DEFAULT_EXPLORE_SEARCH_PAGE = 1
export const DEFAULT_EXPLORE_SEARCH_PAGE_SIZE = 20
export const MAX_EXPLORE_SEARCH_PAGE_SIZE = 50

export const EXPLORE_SEARCH_MISSING_CRITERIA = 'explore_search_missing_criteria'
export const EXPLORE_SEARCH_INVALID_RANGE = 'explore_search_invalid_range'

/**
 * 解析搜索 query；非法区间抛错，供路由映射 400。
 */
export function parseExploreSearchInput(raw = {}) {
    const page = parsePositiveInteger(raw.page, DEFAULT_EXPLORE_SEARCH_PAGE)
    const pageSize = Math.min(
        parsePositiveInteger(raw.pageSize, DEFAULT_EXPLORE_SEARCH_PAGE_SIZE),
        MAX_EXPLORE_SEARCH_PAGE_SIZE
    )

    const q = typeof raw.q === 'string' ? raw.q.trim() : ''
    const folderId = typeof raw.folderId === 'string' ? raw.folderId.trim() : ''
    const upper = typeof raw.upper === 'string' ? raw.upper.trim() : ''
    const watchLater = raw.watchLater === '1' || raw.watchLater === 'true' || raw.watchLater === true

    const durationMin = parseOptionalNonNegativeInteger(raw.durationMin)
    const durationMax = parseOptionalNonNegativeInteger(raw.durationMax)
    const favFrom = parseDateBoundary(raw.favFrom)
    const favTo = parseDateBoundary(raw.favTo)

    if (durationMin != null && durationMax != null && durationMin > durationMax) {
        throw Object.assign(new Error('duration range invalid'), { code: EXPLORE_SEARCH_INVALID_RANGE })
    }

    if (favFrom && favTo && favFrom > favTo) {
        throw Object.assign(new Error('fav date range invalid'), { code: EXPLORE_SEARCH_INVALID_RANGE })
    }

    const excludeSourceFolderIds = parseExcludeSourceFolderIds(raw.excludeSourceFolderIds)

    return {
        page,
        pageSize,
        q,
        tokens: tokenizeQuery(q),
        folderId,
        upper,
        watchLater,
        durationMin,
        durationMax,
        favFrom,
        favTo,
        excludeSourceFolderIds
    }
}

export function hasExploreSearchCriteria(filters) {
    return Boolean(
        filters.q
        || filters.folderId
        || filters.upper
        || filters.watchLater
        || filters.durationMin != null
        || filters.durationMax != null
        || filters.favFrom
        || filters.favTo
    )
}

export function tokenizeQuery(query) {
    if (!query) {
        return []
    }

    return query.split(/\s+/).map((part) => part.trim()).filter(Boolean)
}

export function escapeLikePattern(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

export function buildLikePattern(token) {
    return `%${escapeLikePattern(token)}%`
}

function parseExcludeSourceFolderIds(rawValue) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) {
        return []
    }

    return rawValue.split(',').map((part) => part.trim()).filter(Boolean)
}

function parsePositiveInteger(rawValue, defaultValue) {
    const numericValue = Number(rawValue)

    if (!Number.isInteger(numericValue) || numericValue < 1) {
        return defaultValue
    }

    return numericValue
}

function parseOptionalNonNegativeInteger(rawValue) {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return null
    }

    const numericValue = Number(rawValue)

    if (!Number.isInteger(numericValue) || numericValue < 0) {
        return null
    }

    return numericValue
}

function parseDateBoundary(rawValue) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) {
        return null
    }

    const normalized = rawValue.trim()

    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
        return null
    }

    return normalized
}