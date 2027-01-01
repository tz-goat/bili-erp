import { DEFAULT_EXPLORE_SEARCH_PAGE, DEFAULT_EXPLORE_SEARCH_PAGE_SIZE } from './explore-search.js'

export function createEmptyExploreSearchView(overrides = {}) {
    return {
        items: [],
        pagination: createExplorePagination({
            page: DEFAULT_EXPLORE_SEARCH_PAGE,
            pageSize: DEFAULT_EXPLORE_SEARCH_PAGE_SIZE,
            total: 0
        }),
        ...overrides
    }
}

export function createExplorePagination({ page, pageSize, total }) {
    const totalPages = Math.ceil(total / pageSize) || 0

    return {
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: page * pageSize < total,
        hasPreviousPage: page > 1
    }
}

export function createExploreSearchItemRow({
    id,
    sourceBvid,
    title,
    upperName,
    durationSeconds,
    durationLabel,
    favTime,
    sources,
    bilibiliUrl
}) {
    return {
        id,
        sourceBvid,
        title,
        upper: { name: upperName },
        durationSeconds,
        durationLabel,
        favTime,
        sources,
        bilibiliUrl
    }
}

export function createExploreDailyRediscoveryView({ dayKey, items }) {
    return {
        dayKey,
        items
    }
}