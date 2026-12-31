import { useRef, useState } from 'react'
import {
    Alert,
    Button,
    Card,
    Descriptions,
    Empty,
    Input,
    Modal,
    message,
    Pagination,
    Popconfirm,
    Space,
    Table,
    Tag,
    Typography
} from 'antd'
import type { TableProps } from 'antd'
import type { CSSProperties } from 'react'

import { refreshFolder } from '../../api/imports'
import {
    AGENT_BATCH_CLASSIFY_LIMIT,
    confirmItemDecision,
    generateItemSuggestions,
    generateItemSuggestionsBatch
} from '../../api/items'
import { setKeyFolders } from '../../api/key-folders'
import { createMoveIntent, createRemoveIntent, createRenameFolderIntent } from '../../api/sync-intents'
import { removeWatchLaterItem, transferWatchLaterItem } from '../../api/watch-later'
import { ApiError } from '../../api/client'
import { triggerSyncRunWithFeedback } from '../sync-center/triggerSyncRunWithFeedback'
import type {
    DecisionStatus,
    SidebarItem,
    AgentBatchClassifyResult,
    SuggestionCandidate,
    SuggestionResult,
    WorkspaceSortBy,
    WorkspaceSortOrder,
    WorkspaceViewItem
} from '../../api/types'
import { FolderProfileEditModal } from './FolderProfileEditModal'
import { AgentBatchClassifyModal } from './AgentBatchClassifyModal'
import { listAgentMovableRows, type AgentBatchReviewRow } from './agentBatchRows'
import { ItemSuggestionModal } from './ItemSuggestionModal'
import { SelectTargetFolderModal } from './SelectTargetFolderModal'
import { useWorkspaceView } from './useWorkspaceView'

const emptyStyle = { marginTop: 80 }
const titleStyle = { marginTop: 0 }
const metaStyle = { marginBottom: 16 }
/** 容器级统计行：与头部身份标签同为区域信息，用紧凑排版避免撑高 ERP 版式。 */
const statsStyle: CSSProperties = { marginBottom: 16 }
const paginationStyle: CSSProperties = { marginTop: 16, textAlign: 'right' }
/** 简介两行截断：长文本会把行高撑开，破坏 ERP 表格的扫读节奏（项目硬约束）。 */
const introStyle: CSSProperties = {
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden'
}

type SortOrder = 'ascend' | 'descend' | null

/** null = 无排序态（列头无箭头），与 antd 第三态「取消排序」一致；请求仍可不带 sort，由后端回落默认序。 */
type SortState = {
    sortBy: WorkspaceSortBy
    sortOrder: WorkspaceSortOrder
} | null

/** 可排序列的 key → 后端排序白名单值；不在表里的列不参与服务端排序。 */
const SORT_BY_COLUMN_KEY: Record<string, WorkspaceSortBy> = {
    duration: 'duration',
    publishTime: 'publish_time',
    favTime: 'fav_time'
}

const DECISION_LABEL: Record<DecisionStatus, string> = {
    pending: '待确认',
    confirmed: '已确认'
}

const DECISION_COLOR: Record<DecisionStatus, string> = {
    pending: 'default',
    confirmed: 'green'
}

type ColumnActions = {
    busyItemId: string | null
    onGenerate: (item: WorkspaceViewItem) => void
    onTransfer: (item: WorkspaceViewItem) => void
    onMove: (item: WorkspaceViewItem) => void
    onRemove: (item: WorkspaceViewItem) => void
    onWatchLaterRemove: (item: WorkspaceViewItem) => void
}

type ColumnMode = 'folderOrganize' | 'watchLater'

/**
 * 列对齐旧原型 folder_detail.ejs，去掉本地库未存的三方计数（播放 / 收藏 / 弹幕）。
 * 三列排序一律走服务端：这里只声明 sorter: true 并受控 sortOrder，
 * 不给比较函数——那只会排当前这一页，且时长按 MM:SS 文本比较也不是数值序。
 * 关键收藏夹与普通收藏夹共用行内整理操作；稍后再看暴露本地转存与删除。
 */
function createColumns(
    sort: SortState,
    actions: ColumnActions,
    mode: ColumnMode
): TableProps<WorkspaceViewItem>['columns'] {
    const resolveSortOrder = (key: WorkspaceSortBy): SortOrder => {
        if (!sort || sort.sortBy !== key) {
            return null
        }

        return sort.sortOrder === 'asc' ? 'ascend' : 'descend'
    }

    const columns: TableProps<WorkspaceViewItem>['columns'] = [
        {
            title: '标题',
            dataIndex: 'title',
            key: 'title',
            width: 280,
            render: (_, item) => (
                <Typography.Link
                    href={`https://www.bilibili.com/video/${item.sourceBvid}`}
                    target="_blank"
                    rel="noreferrer"
                >
                    {item.title}
                </Typography.Link>
            )
        },
        { title: '作者', key: 'upper', width: 120, render: (_, item) => item.upper.name ?? '-' },
        {
            title: '时长',
            dataIndex: 'durationLabel',
            key: 'duration',
            width: 80,
            sorter: true,
            sortOrder: resolveSortOrder('duration')
        },
        {
            title: '发布时间',
            dataIndex: 'publishTime',
            key: 'publishTime',
            width: 160,
            sorter: true,
            sortOrder: resolveSortOrder('publish_time'),
            render: (value: string | null) => value ?? '-'
        },
        {
            title: mode === 'watchLater' ? '添加时间' : '收藏时间',
            dataIndex: 'favTime',
            key: 'favTime',
            width: 160,
            sorter: true,
            sortOrder: resolveSortOrder('fav_time'),
            render: (value: string | null) => value ?? '-'
        },
        {
            title: '简介',
            dataIndex: 'intro',
            key: 'intro',
            width: 240,
            render: (intro: string) => (
                <span style={introStyle} title={intro}>
                    {intro || '-'}
                </span>
            )
        }
    ]

    if (mode === 'watchLater') {
        return [
            ...columns,
            {
                title: '操作',
                key: 'actions',
                fixed: 'right',
                width: 140,
                render: (_, item) => (
                    <Space size={4}>
                        <Button
                            type="link"
                            size="small"
                            loading={actions.busyItemId === item.id}
                            onClick={() => actions.onTransfer(item)}
                        >
                            转存
                        </Button>
                        <Button
                            type="link"
                            size="small"
                            danger
                            loading={actions.busyItemId === item.id}
                            onClick={() => actions.onWatchLaterRemove(item)}
                        >
                            删除
                        </Button>
                    </Space>
                )
            }
        ]
    }

    return [
        ...columns,
        {
            title: '整理状态',
            key: 'decision',
            width: 140,
            render: (_, item) => (
                <Space direction="vertical" size={0}>
                    <Tag color={DECISION_COLOR[item.decision.status]}>{DECISION_LABEL[item.decision.status]}</Tag>
                    {item.decision.status === 'confirmed' && item.decision.chosenFolderTitle && (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            → {item.decision.chosenFolderTitle}
                        </Typography.Text>
                    )}
                </Space>
            )
        },
        {
            title: '操作',
            key: 'actions',
            fixed: 'right',
            width: 230,
            render: (_, item) => (
                <Space size={4}>
                    <Button
                        type="link"
                        size="small"
                        loading={actions.busyItemId === item.id}
                        onClick={() => actions.onMove(item)}
                    >
                        移动
                    </Button>
                    <Button
                        type="link"
                        size="small"
                        danger
                        loading={actions.busyItemId === item.id}
                        onClick={() => actions.onRemove(item)}
                    >
                        取消收藏
                    </Button>
                    <Button
                        type="link"
                        size="small"
                        loading={actions.busyItemId === item.id}
                        onClick={() => actions.onGenerate(item)}
                    >
                        归位建议
                    </Button>
                </Space>
            )
        }
    ]
}

type WorkspaceDetailProps = {
    container: SidebarItem | null
    keyFolderIds: string[]
    transferFolders: SidebarItem[]
    onSidebarReload: () => void
}

/**
 * 工作区右栏。
 * 头部身份标签取自左栏已加载的 sidebar item（零额外请求），容器级统计与收藏项表格由 container view 接口拉取；
 * 二者都以「当前容器」为准，所以切换容器时由父级用 key 重挂载，分页与排序状态自然回到该容器的初始态。
 */
export function WorkspaceDetail({ container, keyFolderIds, transferFolders, onSidebarReload }: WorkspaceDetailProps) {
    const [page, setPage] = useState(1)
    const [keywordInput, setKeywordInput] = useState('')
    const [keyword, setKeyword] = useState('')
    const [sort, setSort] = useState<SortState>(null)
    const [profileOpen, setProfileOpen] = useState(false)
    const [marking, setMarking] = useState(false)
    const [busyItemId, setBusyItemId] = useState<string | null>(null)
    const [suggestionModal, setSuggestionModal] = useState<{
        item: WorkspaceViewItem
        result: SuggestionResult
    } | null>(null)
    const [confirmingFolderId, setConfirmingFolderId] = useState<string | null>(null)
    const [transferItem, setTransferItem] = useState<WorkspaceViewItem | null>(null)
    const [transferring, setTransferring] = useState(false)
    const [moveItem, setMoveItem] = useState<WorkspaceViewItem | null>(null)
    const [moving, setMoving] = useState(false)
    const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([])
    const [batchMoveOpen, setBatchMoveOpen] = useState(false)
    const [batchMoving, setBatchMoving] = useState(false)
    const [agentClassifying, setAgentClassifying] = useState(false)
    const [agentBatch, setAgentBatch] = useState<AgentBatchClassifyResult | null>(null)
    const [agentBatchConfirming, setAgentBatchConfirming] = useState(false)
    const agentClassifyRequestRef = useRef(0)

    const invalidateAgentClassify = () => {
        agentClassifyRequestRef.current += 1
        setAgentBatch(null)
    }
    const [removeItem, setRemoveItem] = useState<WorkspaceViewItem | null>(null)
    const [removing, setRemoving] = useState(false)
    const [refreshingFolder, setRefreshingFolder] = useState(false)
    const [renameOpen, setRenameOpen] = useState(false)
    const [renameTitle, setRenameTitle] = useState('')
    const [renaming, setRenaming] = useState(false)
    const [watchLaterRemoveItem, setWatchLaterRemoveItem] = useState<WorkspaceViewItem | null>(null)
    const [watchLaterRemoving, setWatchLaterRemoving] = useState(false)

    const { view, loading, error, reload } = useWorkspaceView(container?.id ?? null, {
        page,
        keyword,
        sortBy: sort?.sortBy,
        sortOrder: sort?.sortOrder
    })

    if (!container) {
        return <Empty style={emptyStyle} description="请从左侧选择一个容器" />
    }

    const viewContainer = view?.container
    const profileCompleted = viewContainer?.profileCompleted ?? container.profileCompleted
    // 关键标记以左栏为准：升格后 sidebar 先刷新，view 里的 isKeyFolder 还是旧值
    const isKeyFolder = container.isKeyFolder
    const isWatchLater = container.type === 'watch_later'
    const description = viewContainer?.description
    const canUnmark = keyFolderIds.length > 1
    const pagination = view?.list.pagination
    const columnMode: ColumnMode = isWatchLater ? 'watchLater' : 'folderOrganize'
    const moveTargetFolders = transferFolders.filter((folder) => folder.id !== container.id)

    const handleTableChange: TableProps<WorkspaceViewItem>['onChange'] = (_pagination, _filters, sorter) => {
        const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter
        const nextSortBy = SORT_BY_COLUMN_KEY[String(activeSorter?.columnKey)]

        // 与 antd 一致：升序 → 降序 → 取消（无状态）。取消时不回落成默认倒序箭头。
        if (!nextSortBy || !activeSorter?.order) {
            setSort(null)
        } else {
            setSort({ sortBy: nextSortBy, sortOrder: activeSorter.order === 'ascend' ? 'asc' : 'desc' })
        }

        setPage(1)
        setSelectedRowKeys([])
        invalidateAgentClassify()
    }

    const handleMarkKeyFolder = async () => {
        setMarking(true)
        try {
            await setKeyFolders([...keyFolderIds, container.id])
            onSidebarReload()
            reload()
            setProfileOpen(true)
            message.success('已标为关键收藏夹，可草拟或手改匹配词表')
        } catch (err) {
            message.error(err instanceof Error ? err.message : '标为关键收藏夹失败')
        } finally {
            setMarking(false)
        }
    }

    const handleUnmarkKeyFolder = async () => {
        setMarking(true)
        try {
            await setKeyFolders(keyFolderIds.filter((folderId) => folderId !== container.id))
            setProfileOpen(false)
            onSidebarReload()
            reload()
            message.success('已取消关键收藏夹，已有说明仍保留')
        } catch (err) {
            message.error(err instanceof Error ? err.message : '取消关键收藏夹失败')
        } finally {
            setMarking(false)
        }
    }

    const handleGenerate = async (item: WorkspaceViewItem) => {
        setBusyItemId(item.id)
        try {
            const result = await generateItemSuggestions(item.id, {
                contextContainerId: container.id,
                contextType: isWatchLater ? 'watch_later' : 'folder'
            })
            if (result.skipped?.reason === 'no_candidate_matched' || result.skipped?.reason === 'already_in_folder') {
                message.warning(result.skipped.message)
                reload()
                return
            }
            setSuggestionModal({ item, result })
            reload()
        } catch (err) {
            if (err instanceof ApiError) {
                const payload = err.payload as { error?: string; message?: string }
                if (payload?.error === 'llm_not_configured') {
                    message.error('未配置 OPENAI_API_KEY，无法使用 Agent 分类')
                    return
                }
            }
            message.error(err instanceof Error ? err.message : '归位建议失败')
        } finally {
            setBusyItemId(null)
        }
    }

    const handleAgentClassify = async () => {
        if (container.type !== 'folder' || selectedRowKeys.length === 0) {
            return
        }

        if (selectedRowKeys.length > AGENT_BATCH_CLASSIFY_LIMIT) {
            message.warning(`一次最多 ${AGENT_BATCH_CLASSIFY_LIMIT} 条`)
            return
        }

        const requestId = ++agentClassifyRequestRef.current
        setAgentClassifying(true)
        try {
            const result = await generateItemSuggestionsBatch({
                itemIds: selectedRowKeys,
                contextContainerId: container.id,
                contextType: 'folder'
            })
            if (requestId !== agentClassifyRequestRef.current) {
                return
            }
            setAgentBatch(result)
        } catch (err) {
            if (requestId !== agentClassifyRequestRef.current) {
                return
            }
            if (err instanceof ApiError) {
                const payload = err.payload as { error?: string; message?: string }
                if (payload?.error === 'llm_not_configured') {
                    message.error('未配置 OPENAI_API_KEY')
                    return
                }
            }
            message.error(err instanceof Error ? err.message : 'Agent 分类失败')
        } finally {
            if (requestId === agentClassifyRequestRef.current) {
                setAgentClassifying(false)
            }
        }
    }

    const handleAgentBatchConfirm = async (rows: AgentBatchReviewRow[]) => {
        if (container.type !== 'folder') {
            return
        }

        const toMove = listAgentMovableRows(rows, container.id)

        setAgentBatchConfirming(true)
        let queued = 0
        let skippedNotInSource = 0
        let failedTitle: string | null = null
        try {
            for (const row of toMove) {
                try {
                    await confirmItemDecision(row.itemId, {
                        chosenFolderId: row.targetFolderId!,
                        sourceSuggestionGroupId: row.suggestionGroupId
                    })
                    await createMoveIntent({
                        folderId: container.id,
                        targetFolderId: row.targetFolderId!,
                        itemId: row.itemId
                    })
                    queued += 1
                } catch (err) {
                    if (isItemNotInSourceError(err)) {
                        skippedNotInSource += 1
                        continue
                    }
                    failedTitle = row.itemTitle
                    throw err
                }
            }
        } catch (err) {
            const label = failedTitle
            message.error(
                label
                    ? `「${label}」确认失败：${err instanceof Error ? err.message : '未知错误'}`
                    : err instanceof Error
                      ? err.message
                      : '确认失败'
            )
            const unprocessed = toMove.length - queued - skippedNotInSource
            if (queued > 0 && unprocessed > 0) {
                message.warning(`已成功入队 ${queued} 条，另有 ${unprocessed} 条未处理，请重新勾选`)
            }
        } finally {
            setAgentBatchConfirming(false)
            setAgentBatch(null)
            setSelectedRowKeys([])
        }

        if (queued === 0) {
            if (skippedNotInSource > 0) {
                message.warning('所选视频已不在当前收藏夹')
            } else if (toMove.length === 0) {
                message.info('没有需要移动的视频')
            }
            reload()
            onSidebarReload()
            return
        }

        if (skippedNotInSource > 0) {
            message.warning(`${skippedNotInSource} 条已不在当前收藏夹，已跳过`)
        }

        message.success(`已入队 ${queued} 条，开始同步`)
        await triggerSyncRunWithFeedback({ onSucceeded: () => onSidebarReload() })
        reload()
        onSidebarReload()
    }

    const handleMoveConfirm = async (targetFolderId: string) => {
        if (!moveItem || container.type !== 'folder') {
            return
        }

        setMoving(true)
        setBusyItemId(moveItem.id)
        try {
            await createMoveIntent({
                folderId: container.id,
                targetFolderId,
                itemId: moveItem.id
            })
            setMoveItem(null)
            setMoving(false)
            await triggerSyncRunWithFeedback({
                onSucceeded: () => {
                    onSidebarReload()
                }
            })
            reload()
            onSidebarReload()
        } catch (err) {
            if (err instanceof ApiError && err.payload && typeof err.payload === 'object') {
                const payload = err.payload as { error?: string }
                if (payload.error === 'item_not_in_source') {
                    message.warning('视频已不在当前收藏夹')
                    setMoveItem(null)
                    reload()
                    onSidebarReload()
                    return
                }
            }
            message.error(err instanceof Error ? err.message : '入队失败')
        } finally {
            setMoving(false)
            setBusyItemId(null)
        }
    }

    const handleBatchMoveConfirm = async (targetFolderId: string) => {
        if (container.type !== 'folder' || selectedRowKeys.length === 0) {
            return
        }

        setBatchMoving(true)
        let queued = 0
        let skipped = 0
        try {
            for (const itemId of selectedRowKeys) {
                try {
                    await createMoveIntent({
                        folderId: container.id,
                        targetFolderId,
                        itemId
                    })
                    queued += 1
                } catch (err) {
                    if (isItemNotInSourceError(err)) {
                        skipped += 1
                        continue
                    }
                    throw err
                }
            }

            setBatchMoveOpen(false)
            setSelectedRowKeys([])
            setBatchMoving(false)

            if (queued === 0) {
                message.warning(skipped > 0 ? '所选视频已不在当前收藏夹' : '没有可移动的视频')
                reload()
                onSidebarReload()
                return
            }

            if (skipped > 0) {
                message.warning(`${skipped} 条已不在当前收藏夹，已跳过`)
            }

            message.success(`已入队 ${queued} 条，开始同步`)

            await triggerSyncRunWithFeedback({
                onSucceeded: () => {
                    onSidebarReload()
                }
            })
            reload()
            onSidebarReload()
        } catch (err) {
            message.error(err instanceof Error ? err.message : '入队失败')
            if (queued > 0) {
                message.success(`已入队 ${queued} 条，开始同步`)
                await triggerSyncRunWithFeedback({
                    onSucceeded: () => {
                        onSidebarReload()
                    }
                })
                reload()
                onSidebarReload()
            }
        } finally {
            setBatchMoving(false)
        }
    }

    const handleRemoveConfirm = async () => {
        if (!removeItem || container.type !== 'folder') {
            return
        }

        setRemoving(true)
        setBusyItemId(removeItem.id)
        try {
            await createRemoveIntent({
                folderId: container.id,
                itemId: removeItem.id
            })
            // 入队成功即关弹窗；run 在弹窗外继续，避免 B 站慢请求卡住模态框
            setRemoveItem(null)
            setRemoving(false)
            await triggerSyncRunWithFeedback({
                onSucceeded: () => {
                    onSidebarReload()
                }
            })
            reload()
            onSidebarReload()
        } catch (err) {
            if (err instanceof ApiError && err.payload && typeof err.payload === 'object') {
                const payload = err.payload as { error?: string }
                if (payload.error === 'item_not_in_source') {
                    message.warning('视频已不在当前收藏夹')
                    setRemoveItem(null)
                    reload()
                    onSidebarReload()
                    return
                }
            }
            message.error(err instanceof Error ? err.message : '入队失败')
        } finally {
            setRemoving(false)
            setBusyItemId(null)
        }
    }

    const handleWatchLaterRemoveConfirm = async () => {
        if (!watchLaterRemoveItem) {
            return
        }

        setWatchLaterRemoving(true)
        setBusyItemId(watchLaterRemoveItem.id)
        try {
            await removeWatchLaterItem(watchLaterRemoveItem.id)
            message.success('已从待处理列表移除')
            setWatchLaterRemoveItem(null)
            onSidebarReload()
            reload()
        } catch (err) {
            message.error(err instanceof Error ? err.message : '删除失败')
        } finally {
            setWatchLaterRemoving(false)
            setBusyItemId(null)
        }
    }

    const handleTransferConfirm = async (targetFolderId: string) => {
        if (!transferItem) {
            return
        }

        setTransferring(true)
        setBusyItemId(transferItem.id)
        try {
            const result = await transferWatchLaterItem(transferItem.id, { targetFolderId })
            message.success(
                result.watchLater.targetFolderTitle
                    ? `已转存到「${result.watchLater.targetFolderTitle}」`
                    : '已记录本地转存'
            )
            setTransferItem(null)
            onSidebarReload()
            reload()
        } catch (err) {
            message.error(err instanceof Error ? err.message : '转存失败')
        } finally {
            setTransferring(false)
            setBusyItemId(null)
        }
    }

    const handleRefreshFolder = async () => {
        if (container.type !== 'folder') {
            return
        }

        setRefreshingFolder(true)
        try {
            const result = await refreshFolder(container.id)

            if (result.outcome === 'ok') {
                message.success(`刷新完成，共 ${result.itemCount} 条收藏项`)
            } else if (result.outcome === 'ok_empty') {
                message.info('刷新完成：当前为空收藏夹')
            } else if (result.outcome === 'gone') {
                message.info(result.errorMessage ?? '收藏夹已在 B 站删除')
            } else {
                message.error(result.errorMessage ?? '刷新失败，本地快照未改动')
            }

            reload()
            onSidebarReload()
        } catch (err) {
            message.error(err instanceof Error ? err.message : '刷新失败')
        } finally {
            setRefreshingFolder(false)
        }
    }

    const openRenameModal = () => {
        setRenameTitle(container.title)
        setRenameOpen(true)
    }

    const handleRenameFolder = async () => {
        const title = renameTitle.trim()
        if (!title) {
            message.error('请输入新名称')
            return
        }

        setRenaming(true)
        try {
            await createRenameFolderIntent({ folderId: container.id, title })
            // 入队成功即关弹窗；run 在弹窗外继续，避免 B 站慢请求卡住模态框
            setRenameOpen(false)
            setRenaming(false)
            await triggerSyncRunWithFeedback({
                onSucceeded: () => {
                    onSidebarReload()
                    reload()
                }
            })
        } catch (err) {
            if (err instanceof ApiError && err.payload && typeof err.payload === 'object') {
                const payload = err.payload as { error?: string }
                if (payload.error === 'nothing_to_change') {
                    message.info('名称未变化')
                    return
                }
            }
            message.error(err instanceof Error ? err.message : '入队失败')
        } finally {
            setRenaming(false)
        }
    }

    const handleConfirmCandidate = async (candidate: SuggestionCandidate) => {
        if (!suggestionModal || !container) {
            return
        }

        if (container.type === 'folder' && candidate.folderId === container.id) {
            message.warning('已在正确收藏夹，无需移动')
            return
        }

        setConfirmingFolderId(candidate.folderId)
        try {
            await confirmItemDecision(suggestionModal.item.id, {
                chosenFolderId: candidate.folderId,
                sourceSuggestionGroupId: suggestionModal.result.suggestionGroupId
            })
        } catch (err) {
            message.error(err instanceof Error ? err.message : '采用失败')
            setConfirmingFolderId(null)
            return
        }

        if (container.type !== 'folder') {
            message.success(`已采用：归入「${candidate.folderTitle}」`)
            setSuggestionModal(null)
            setConfirmingFolderId(null)
            reload()
            return
        }

        try {
            await createMoveIntent({
                folderId: container.id,
                targetFolderId: candidate.folderId,
                itemId: suggestionModal.item.id
            })
        } catch (err) {
            const sameFolder =
                err instanceof ApiError &&
                err.payload &&
                typeof err.payload === 'object' &&
                (err.payload as { error?: string }).error === 'same_folder'
            message[sameFolder ? 'warning' : 'error'](
                sameFolder ? '已在正确收藏夹，无需移动' : '已记录决定，移动入队失败，可再点「移动」'
            )
            setSuggestionModal(null)
            setConfirmingFolderId(null)
            reload()
            return
        }

        setSuggestionModal(null)
        setConfirmingFolderId(null)
        await triggerSyncRunWithFeedback({
            onSucceeded: () => {
                onSidebarReload()
                reload()
            }
        })
        reload()
        onSidebarReload()
    }

    return (
        <>
            <Space align="start" style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
                <Typography.Title level={3} style={titleStyle}>
                    {container.title}
                </Typography.Title>
                <Space size={8}>
                    {container.type === 'folder' && (
                        <>
                            <Button size="small" loading={refreshingFolder} onClick={handleRefreshFolder}>
                                刷新
                            </Button>
                            <Button size="small" onClick={openRenameModal}>
                                改名
                            </Button>
                        </>
                    )}
                    {isKeyFolder ? (
                        <>
                            <Button size="small" onClick={() => setProfileOpen(true)}>
                                编辑说明
                            </Button>
                            <Popconfirm
                                title="确定取消关键收藏夹？已填写的说明会保留。"
                                okText="确定取消"
                                cancelText="取消"
                                disabled={!canUnmark || marking}
                                onConfirm={handleUnmarkKeyFolder}
                            >
                                <Button size="small" danger disabled={!canUnmark || marking} loading={marking}>
                                    取消关键
                                </Button>
                            </Popconfirm>
                        </>
                    ) : container.type === 'folder' ? (
                        <Button size="small" type="primary" loading={marking} onClick={handleMarkKeyFolder}>
                            标为关键收藏夹
                        </Button>
                    ) : null}
                </Space>
            </Space>
            {isKeyFolder && (
                <Descriptions
                    size="small"
                    column={1}
                    style={statsStyle}
                    items={[
                        { key: 'purpose', label: '用途', children: description?.purpose || '未填写' },
                        { key: 'include', label: '纳入主题', children: description?.includeTopics || '未填写' },
                        { key: 'exclude', label: '排除主题', children: description?.excludeTopics || '未填写' }
                    ]}
                />
            )}
            <Space style={metaStyle} size={8} wrap>
                <Tag color="blue">{container.type}</Tag>
                {isKeyFolder && <Tag color="geekblue">关键收藏夹</Tag>}
                {!isWatchLater && (
                    <Tag color={profileCompleted ? 'green' : 'default'}>
                        {profileCompleted ? '说明已完成' : '说明未完成'}
                    </Tag>
                )}
                {container.sourceFolderId && (
                    <Typography.Text type="secondary">来源 ID：{container.sourceFolderId}</Typography.Text>
                )}
            </Space>
            {view && (
                <Space size={16} wrap style={statsStyle}>
                    {isWatchLater ? (
                        <Typography.Text type="secondary">待处理 {view.stats.totalItems}</Typography.Text>
                    ) : (
                        <>
                            <Typography.Text type="secondary">收藏项 {view.stats.totalItems}</Typography.Text>
                            <Typography.Text type="secondary">待确认 {view.stats.pendingDecisionCount}</Typography.Text>
                            <Typography.Text type="secondary">已确认 {view.stats.confirmedCount}</Typography.Text>
                            <Typography.Text type="secondary">
                                已生成建议 {view.stats.suggestionCoverageCount}
                            </Typography.Text>
                        </>
                    )}
                </Space>
            )}
            <Card
                title={isWatchLater ? '待处理项' : '收藏项'}
                extra={
                    <Space>
                        {!isWatchLater && (
                            <>
                                <Button
                                    size="small"
                                    disabled={
                                        selectedRowKeys.length === 0 ||
                                        selectedRowKeys.length > AGENT_BATCH_CLASSIFY_LIMIT ||
                                        agentClassifying ||
                                        batchMoving
                                    }
                                    loading={agentClassifying}
                                    onClick={() => void handleAgentClassify()}
                                >
                                    Agent 分类
                                    {selectedRowKeys.length > 0 ? `（${selectedRowKeys.length}）` : ''}
                                </Button>
                                <Button
                                    size="small"
                                    disabled={selectedRowKeys.length === 0 || batchMoving}
                                    onClick={() => setBatchMoveOpen(true)}
                                >
                                    移动{selectedRowKeys.length > 0 ? `（${selectedRowKeys.length}）` : ''}
                                </Button>
                            </>
                        )}
                        <Input.Search
                            allowClear
                            placeholder="搜索标题或 UP 主"
                            style={{ width: 240 }}
                            value={keywordInput}
                            onChange={(event) => {
                                const next = event.target.value
                                setKeywordInput(next)
                                if (next === '') {
                                    setKeyword('')
                                    setPage(1)
                                    setSelectedRowKeys([])
                                    invalidateAgentClassify()
                                }
                            }}
                            onSearch={(value) => {
                                setKeyword(value.trim())
                                setPage(1)
                                setSelectedRowKeys([])
                                invalidateAgentClassify()
                            }}
                        />
                    </Space>
                }
            >
                {error ? (
                    <Alert type="error" showIcon message="收藏项加载失败" description={error} />
                ) : (
                    <>
                        <Table<WorkspaceViewItem>
                            rowKey="id"
                            size="small"
                            loading={loading}
                            columns={createColumns(
                                sort,
                                {
                                    busyItemId,
                                    onGenerate: handleGenerate,
                                    onTransfer: setTransferItem,
                                    onMove: setMoveItem,
                                    onRemove: setRemoveItem,
                                    onWatchLaterRemove: setWatchLaterRemoveItem
                                },
                                columnMode
                            )}
                            dataSource={view?.list.items ?? []}
                            pagination={false}
                            scroll={{ x: 'max-content' }}
                            onChange={handleTableChange}
                            rowSelection={
                                isWatchLater
                                    ? undefined
                                    : {
                                          selectedRowKeys,
                                          onChange: (keys) => {
                                              invalidateAgentClassify()
                                              setSelectedRowKeys(keys.map(String))
                                          }
                                      }
                            }
                            locale={{
                                emptyText: (
                                    <Empty
                                        description={isWatchLater ? '稍后再看池暂无待处理项' : '当前收藏夹暂无收藏项'}
                                    />
                                )
                            }}
                        />
                        {pagination && pagination.total > 0 && (
                            <Pagination
                                style={paginationStyle}
                                size="small"
                                current={pagination.page}
                                pageSize={pagination.pageSize}
                                total={pagination.total}
                                showSizeChanger={false}
                                showTotal={(total) => `共 ${total} 条`}
                                onChange={(nextPage) => {
                                    setPage(nextPage)
                                    setSelectedRowKeys([])
                                    invalidateAgentClassify()
                                }}
                            />
                        )}
                    </>
                )}
            </Card>

            <Modal
                title="取消收藏"
                open={removeItem != null}
                okText="取消收藏并同步"
                okButtonProps={{ danger: true }}
                confirmLoading={removing}
                onOk={() => void handleRemoveConfirm()}
                onCancel={removing ? undefined : () => setRemoveItem(null)}
                destroyOnHidden
            >
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                    {`「${removeItem?.title ?? ''}」将写回 B 站并从当前收藏夹移出，不会放进别的夹。`}
                </Typography.Paragraph>
            </Modal>

            <Modal
                title="删除稍后再看"
                open={watchLaterRemoveItem != null}
                okText="删除"
                okButtonProps={{ danger: true }}
                confirmLoading={watchLaterRemoving}
                onOk={() => void handleWatchLaterRemoveConfirm()}
                onCancel={watchLaterRemoving ? undefined : () => setWatchLaterRemoveItem(null)}
                destroyOnHidden
            >
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                    {`「${watchLaterRemoveItem?.title ?? ''}」将移出待处理列表；B 站稍后再看列表不变。`}
                </Typography.Paragraph>
            </Modal>

            <Modal
                title="改名收藏夹"
                open={renameOpen}
                okText="改名并同步"
                confirmLoading={renaming}
                onOk={() => void handleRenameFolder()}
                onCancel={() => setRenameOpen(false)}
                destroyOnHidden
            >
                <Typography.Paragraph type="secondary">
                    确认后立刻写回 B 站。失败或冲突可到同步中心重试。
                </Typography.Paragraph>
                <Input
                    value={renameTitle}
                    onChange={(event) => setRenameTitle(event.target.value)}
                    onPressEnter={() => void handleRenameFolder()}
                    maxLength={80}
                    placeholder="新名称"
                />
            </Modal>

            <FolderProfileEditModal
                open={profileOpen}
                folderId={container.id}
                folderTitle={container.title}
                initial={viewContainer?.description ?? null}
                onClose={() => setProfileOpen(false)}
                onSaved={() => {
                    reload()
                    onSidebarReload()
                }}
            />

            <ItemSuggestionModal
                open={suggestionModal != null}
                itemTitle={suggestionModal?.item.title ?? ''}
                result={suggestionModal?.result ?? null}
                confirmingFolderId={confirmingFolderId}
                onClose={() => setSuggestionModal(null)}
                onConfirm={handleConfirmCandidate}
            />

            <SelectTargetFolderModal
                open={transferItem != null}
                itemTitle={transferItem?.title ?? ''}
                folders={transferFolders}
                confirming={transferring}
                onClose={() => setTransferItem(null)}
                onConfirm={handleTransferConfirm}
            />

            <SelectTargetFolderModal
                open={moveItem != null}
                itemTitle={moveItem?.title ?? ''}
                folders={moveTargetFolders}
                confirming={moving}
                title="移动到收藏夹"
                description={`「${moveItem?.title ?? ''}」将写回 B 站并从当前收藏夹移出。`}
                okText="移动并同步"
                onClose={() => setMoveItem(null)}
                onConfirm={handleMoveConfirm}
            />

            {agentBatch ? (
                <AgentBatchClassifyModal
                    key={agentBatch.results.map((row) => row.itemId).join(',')}
                    batch={agentBatch}
                    folders={moveTargetFolders}
                    currentFolderId={container.type === 'folder' ? container.id : null}
                    confirming={agentBatchConfirming}
                    onClose={() => setAgentBatch(null)}
                    onConfirm={(rows) => void handleAgentBatchConfirm(rows)}
                />
            ) : null}

            <SelectTargetFolderModal
                open={batchMoveOpen}
                itemTitle={`已选 ${selectedRowKeys.length} 条`}
                folders={moveTargetFolders}
                confirming={batchMoving}
                title="移动到收藏夹"
                description={`已选 ${selectedRowKeys.length} 条将写回 B 站并从当前收藏夹移出。`}
                okText="移动并同步"
                onClose={() => setBatchMoveOpen(false)}
                onConfirm={handleBatchMoveConfirm}
            />
        </>
    )
}

function isItemNotInSourceError(error: unknown) {
    if (!(error instanceof ApiError) || !error.payload || typeof error.payload !== 'object') {
        return false
    }
    return (error.payload as { error?: string }).error === 'item_not_in_source'
}
