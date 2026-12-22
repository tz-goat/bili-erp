/**
 * 前端侧的接口 view model。
 * 这些类型只描述「后端已经算好的可渲染结果」，刻意不复刻数据库字段，
 * 对应文档：docs/workspace-sidebar-contract.md、docs/workspace-view-response.md、
 * docs/key-folders-contract.md、docs/folder-profile-contract.md。
 */

/** 容器类型：一期只有普通收藏夹与稍后再看池。 */
export type ContainerType = 'folder' | 'watch_later'

/** 左栏分区 id，顺序由后端固定。 */
export type SidebarSectionId = 'watch_later' | 'key_folders' | 'folders'

export type SidebarItem = {
    id: string
    type: ContainerType
    title: string
    sourceFolderId: string | null
    sourceFid: string | null
    isKeyFolder: boolean
    profileCompleted: boolean
    itemCount: number
    pendingCount: number
    isEmpty: boolean
}

export type SidebarSection = {
    id: SidebarSectionId
    title: string
    enabled: boolean
    items: SidebarItem[]
}

export type WorkspaceSidebar = {
    defaultContainerId: string | null
    sections: SidebarSection[]
}

export type FolderProfileInput = {
    includeTopics: string
    excludeTopics: string
    purpose: string
    notes: string
}

export type WorkspaceContainer = {
    id: string
    type: ContainerType
    title: string
    sourceFolderId: string | null
    sourceFid: string | null
    isKeyFolder: boolean
    profileCompleted: boolean
    /** 只有关键收藏夹且已录过说明时才有值。 */
    description: FolderProfileInput | null
}

export type WorkspaceStats = {
    totalItems: number
    pendingDecisionCount: number
    confirmedCount: number
    suggestionCoverageCount: number
    activeSourceCount: number
}

/** 排序白名单，与后端 get-workspace-view.js 的 SORT_COLUMNS 一一对应。 */
export type WorkspaceSortBy = 'fav_time' | 'publish_time' | 'duration' | 'title'

export type WorkspaceSortOrder = 'asc' | 'desc'

export type WorkspaceFilters = {
    page: number
    pageSize: number
    keyword: string
    sortBy: WorkspaceSortBy
    sortOrder: WorkspaceSortOrder
}

export type Pagination = {
    page: number
    pageSize: number
    total: number
    totalPages: number
    hasNextPage: boolean
    hasPreviousPage: boolean
}

export type DecisionStatus = 'pending' | 'confirmed'

export type SuggestionTopCandidate = {
    folderId: string
    folderTitle: string
    reason: string
    evidenceTags: string[]
}

export type WorkspaceViewItem = {
    id: string
    sourceVideoId: string
    sourceBvid: string
    title: string
    intro: string
    durationSeconds: number
    /** 后端已格式化好的时长，表格直接展示。 */
    durationLabel: string
    /** 展示格式 `YYYY-MM-DD HH:mm:ss`，空值或非法时间为 null。 */
    publishTime: string | null
    favTime: string | null
    upper: { name: string | null; mid: string | null }
    sourceContext: { containerType: ContainerType; containerId: string | null; containerTitle: string }
    decision: {
        status: DecisionStatus
        chosenFolderId: string | null
        chosenFolderTitle: string | null
        updatedAt: string | null
    }
    suggestionSummary: {
        hasSuggestions: boolean
        latestSuggestionGroupId: string | null
        candidateCount: number
        topCandidate: SuggestionTopCandidate | null
    }
    sync: {
        status: string
        targetFolderId: string | null
        lastAttemptedAt: string | null
        overlayMarks: string[]
    }
    /** folder 容器下恒为占位对象，字段值为 null。 */
    watchLater: { status: string | null; processedAt: string | null }
}

export type WorkspaceView = {
    container: WorkspaceContainer
    stats: WorkspaceStats
    filters: WorkspaceFilters
    list: { items: WorkspaceViewItem[]; pagination: Pagination }
}

export type SetKeyFoldersResult = {
    keyFolderIds: string[]
    count: number
    updatedAt: string | null
}

export type SaveFolderProfileResult = {
    folderId: string
    profile: FolderProfileInput & { profileCompleted: boolean; completedAt: string | null; updatedAt: string | null }
}

/** POST .../draft-structure：只返回草稿，不写库。 */
export type FolderProfileDraftResult = {
    folderId: string
    draft: Pick<FolderProfileInput, 'includeTopics' | 'excludeTopics'>
    meta: { sampleCount: number; generatedBy: string }
}

/** POST /api/items/:itemId/suggestions 返回的单条候选。 */
export type SuggestionCandidate = {
    folderId: string
    folderTitle: string
    rank: number
    reason: string
    evidenceTags: string[]
}

export type SuggestionSkipReason =
    | 'item_not_found'
    | 'no_profile_completed'
    | 'no_candidate_matched'
    | 'already_in_folder'

export type AgentClassifyOutcome = 'folder' | 'stay' | 'no_match' | 'no_result'

export type AgentBatchClassifyResult = {
    generatedAt: string | null
    generatedBy: 'ai'
    contextFolderId: string | null
    results: Array<{
        itemId: string
        itemTitle: string
        outcome: AgentClassifyOutcome
        targetFolderId: string | null
        targetFolderTitle: string | null
        reason: string
        suggestionGroupId: string | null
    }>
}

/** 按需生成建议的完整结果；skipped 非空时 candidates 为空。 */
export type SuggestionResult = {
    itemId: string
    suggestionGroupId: string | null
    generatedAt: string | null
    generatedBy: 'rules' | 'hybrid' | 'ai'
    candidates: SuggestionCandidate[]
    skipped: { reason: SuggestionSkipReason; message: string } | null
}

/** PUT .../decision/* 返回的当前决定快照。 */
export type ItemDecisionResult = {
    itemId: string
    decision: {
        status: DecisionStatus
        chosenFolderId: string | null
        chosenFolderTitle: string | null
        sourceSuggestionGroupId: string | null
        note: string
        decidedAt: string | null
        updatedAt: string | null
    }
}

/** 导入状态与后端 import_runs 保持一致，前端只按这个枚举分流入口。 */
export type ImportStatus = 'running' | 'completed' | 'failed'

/** 启动导入后立即返回的摘要，前端据此进入轮询。 */
export type ImportRunSummary = {
    runId: string
    sourceMid: string | null
    status: ImportStatus
    startedAt: string | null
}

/**
 * 最近一次导入的最小可渲染结果。
 * 1.10 冷启动判定只关心「有没有导入记录」和「最近一次导入是否可用」，
 * 所以直接复用 run 资源，不再额外造一份初始化状态接口。
 */
export type ImportRunDetail = {
    runId: string
    sourceMid: string
    status: ImportStatus
    startedAt: string | null
    finishedAt: string | null
    folderCount: number
    itemCount: number
    watchLaterItemCount: number | null
    warning: { failedFolderCount: number; message: string } | null
    errorMessage?: string | null
}
