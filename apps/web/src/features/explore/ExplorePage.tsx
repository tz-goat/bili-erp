import { useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Pagination, Space, Table, Typography, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { ApiError } from '../../api/client'
import {
    fetchDailyRediscovery,
    fetchExploreSearch,
    fetchPlaybackStatus,
    postPlaybackConfirm,
    postPlaybackPreview,
    type ExploreItem,
    type ExplorePagination,
    type ExploreSearchParams,
    type PlaybackPreviewResponse
} from '../../api/explore'

import { PlaybackQueueDrawer } from './PlaybackQueueDrawer'
import { useExplorePlaybackQueue } from './useExplorePlaybackQueue'

import './explore.css'

type ExploreMode = 'idle' | 'search' | 'daily' | 'watch_later'

const { Text, Title } = Typography

const TERMINAL_PLAYBACK_STATUSES = new Set(['succeeded', 'failed', 'needs_review'])

/**
 * 探索首页：主动搜索、稍后再看、每日重温、手动组队连播。
 */
export function ExplorePage() {
    const [mode, setMode] = useState<ExploreMode>('idle')
    const [query, setQuery] = useState('')
    const [items, setItems] = useState<ExploreItem[]>([])
    const [pagination, setPagination] = useState<ExplorePagination | null>(null)
    const [subtitle, setSubtitle] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const requestSeq = useRef(0)
    const activeSearchParams = useRef<ExploreSearchParams | null>(null)
    const queueState = useExplorePlaybackQueue()
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [preview, setPreview] = useState<PlaybackPreviewResponse | null>(null)
    const [confirmOpen, setConfirmOpen] = useState(false)
    const [previewLoading, setPreviewLoading] = useState(false)
    const [confirmLoading, setConfirmLoading] = useState(false)
    const [runPhase, setRunPhase] = useState<string | null>(null)

    const columns: ColumnsType<ExploreItem> = [
        {
            title: '',
            key: 'select',
            width: 44,
            render: (_, row) => {
                const selectable = queueState.isSelectable(row)
                return (
                    <Checkbox
                        disabled={!selectable && !queueState.queueIds.has(row.id)}
                        checked={queueState.queueIds.has(row.id)}
                        onChange={() => {
                            const result = queueState.toggleItem(row)

                            if (!result.ok && result.reason === 'queue_full') {
                                message.warning(`最多选择 ${queueState.queueMax} 条`)
                            }
                        }}
                    />
                )
            }
        },
        {
            title: '标题',
            dataIndex: 'title',
            key: 'title',
            render: (_, row) =>
                row.bilibiliUrl ? (
                    <a href={row.bilibiliUrl} target="_blank" rel="noreferrer">
                        {row.title}
                    </a>
                ) : (
                    <Text type="secondary">{row.title}</Text>
                )
        },
        { title: 'UP 主', key: 'upper', width: 140, render: (_, row) => row.upper.name || '—' },
        { title: '时长', dataIndex: 'durationLabel', key: 'duration', width: 88 },
        {
            title: '收藏时间',
            dataIndex: 'favTime',
            key: 'favTime',
            width: 168,
            render: (value: string | null) => value || '—'
        },
        {
            title: '来源',
            key: 'sources',
            render: (_, row) => row.sources.map((source) => source.folderTitle).join('、') || '—'
        }
    ]

    async function runSearch(params: ExploreSearchParams, nextMode: ExploreMode, nextSubtitle: string | null) {
        const seq = requestSeq.current + 1
        requestSeq.current = seq
        activeSearchParams.current = params
        setLoading(true)
        setError(null)
        setMode(nextMode)
        setSubtitle(nextSubtitle)

        try {
            const response = await fetchExploreSearch(params)
            if (requestSeq.current !== seq) {
                return
            }

            setItems(response.items)
            setPagination(response.pagination)
        } catch (searchError: unknown) {
            if (requestSeq.current !== seq) {
                return
            }

            setItems([])
            setPagination(null)
            setError(searchError instanceof ApiError ? formatApiError(searchError) : '搜索失败')
        } finally {
            if (requestSeq.current === seq) {
                setLoading(false)
            }
        }
    }

    async function handleSubmit() {
        const trimmed = query.trim()
        if (!trimmed) {
            return
        }

        await runSearch({ q: trimmed, page: 1 }, 'search', `搜索「${trimmed}」`)
    }

    async function handleWatchLater() {
        setQuery('')
        await runSearch({ watchLater: true, page: 1 }, 'watch_later', '稍后再看 · 待处理')
    }

    async function handleDaily() {
        const seq = requestSeq.current + 1
        requestSeq.current = seq
        activeSearchParams.current = null
        setLoading(true)
        setError(null)
        setMode('daily')
        setSubtitle('每日重温')
        setQuery('')

        try {
            const response = await fetchDailyRediscovery()
            if (requestSeq.current !== seq) {
                return
            }

            setItems(response.items)
            setPagination(null)
            setSubtitle(`每日重温 · ${response.dayKey}`)
        } catch (dailyError: unknown) {
            if (requestSeq.current !== seq) {
                return
            }

            setItems([])
            setPagination(null)
            setError(dailyError instanceof Error ? dailyError.message : '加载失败')
        } finally {
            if (requestSeq.current === seq) {
                setLoading(false)
            }
        }
    }

    function handleReset() {
        requestSeq.current += 1
        activeSearchParams.current = null
        setMode('idle')
        setQuery('')
        setItems([])
        setPagination(null)
        setSubtitle(null)
        setError(null)
        setLoading(false)
    }

    async function handlePageChange(page: number) {
        if (mode === 'search') {
            const base = activeSearchParams.current ?? { q: query.trim(), page: 1 }
            await runSearch({ ...base, page }, 'search', `搜索「${(base.q ?? query).trim()}」`)
            return
        }

        if (mode === 'watch_later') {
            await runSearch({ watchLater: true, page }, 'watch_later', '稍后再看 · 待处理')
        }
    }

    async function handleOpenPlaybackPreview() {
        if (queueState.queue.length === 0) {
            return
        }

        setPreviewLoading(true)
        setError(null)

        try {
            const response = await postPlaybackPreview(queueState.queue.map((item) => item.id))

            if (response.error) {
                message.error(formatPlaybackError(response.error, response.reason))
                return
            }

            setPreview(response)
            setConfirmOpen(true)
        } catch (previewError: unknown) {
            message.error(previewError instanceof ApiError ? formatApiError(previewError) : '预览失败')
        } finally {
            setPreviewLoading(false)
        }
    }

    async function handleConfirmPlayback() {
        if (!preview?.previewId) {
            return
        }

        setConfirmLoading(true)
        setRunPhase('queued')

        try {
            const accepted = await postPlaybackConfirm(preview.previewId)
            if (accepted.error) {
                message.error(formatPlaybackError(accepted.error, accepted.reason))
                return
            }

            const runId = accepted.runId
            let opened = false

            for (let attempt = 0; attempt < 120; attempt += 1) {
                await delay(1500)
                const status = await fetchPlaybackStatus(runId)
                setRunPhase(status.phase || status.status)

                if (status.status === 'succeeded' && status.playlistUrl) {
                    if (!opened) {
                        const popup = window.open(status.playlistUrl, '_blank', 'noopener,noreferrer')
                        if (!popup) {
                            message.info('弹窗被拦截，请点下方链接打开播单')
                        }
                        opened = true
                    }

                    setConfirmOpen(false)
                    message.success('已同步，可在 B 站连续播放')
                    return
                }

                if (TERMINAL_PLAYBACK_STATUSES.has(status.status) && status.status !== 'succeeded') {
                    message.error(status.errorMessage || '同步失败，请重新预览')
                    return
                }
            }

            message.warning('仍在执行，可稍后刷新状态')
        } catch (confirmError: unknown) {
            message.error(confirmError instanceof ApiError ? formatApiError(confirmError) : '确认失败')
        } finally {
            setConfirmLoading(false)
            setRunPhase(null)
        }
    }

    const showResults = mode !== 'idle'
    const queueBarVisible = queueState.queue.length > 0
    const totalCount = pagination?.total ?? items.length
    const showTableFooter = showResults && (pagination != null || items.length > 0)

    return (
        <div className={`explore-page ${showResults ? '' : 'explore-page--idle'}`}>
            {!showResults ? (
                <div className="explore-hero">
                    <Title level={4} className="explore-hero__title">
                        想找什么收藏？
                    </Title>
                    <Input.Search
                        size="large"
                        placeholder="标题、UP 主、BV、收藏夹名…"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onSearch={() => void handleSubmit()}
                        enterButton="搜索"
                        loading={loading}
                    />
                    <div className="explore-actions">
                        <Button type="link" onClick={() => void handleDaily()} disabled={loading}>
                            每日重温
                        </Button>
                        <Button type="link" onClick={() => void handleWatchLater()} disabled={loading}>
                            稍后再看
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="explore-body">
                    <div className="explore-search-bar">
                        <Space direction="vertical" size={8} style={{ width: '100%' }}>
                            <Space.Compact style={{ width: '100%' }}>
                                <Input
                                    placeholder="继续搜索…"
                                    value={query}
                                    onChange={(event) => setQuery(event.target.value)}
                                    onPressEnter={() => void handleSubmit()}
                                    disabled={mode === 'watch_later' || mode === 'daily'}
                                />
                                <Button
                                    type="primary"
                                    onClick={() => void handleSubmit()}
                                    loading={loading}
                                    disabled={mode === 'watch_later' || mode === 'daily'}
                                >
                                    搜索
                                </Button>
                            </Space.Compact>
                            <Space wrap>
                                <Button type="link" size="small" onClick={() => void handleDaily()} disabled={loading}>
                                    每日重温
                                </Button>
                                <Button type="link" size="small" onClick={() => void handleWatchLater()} disabled={loading}>
                                    稍后再看
                                </Button>
                                <Button type="link" size="small" onClick={handleReset}>
                                    清空
                                </Button>
                            </Space>
                        </Space>
                    </div>

                    {queueBarVisible && (
                        <div className="explore-queue-bar">
                            <Space wrap>
                                <Text>
                                    已选 {queueState.queue.length} 条 · {queueState.durationLabel}
                                </Text>
                                <Button type="link" size="small" onClick={() => setDrawerOpen(true)}>
                                    查看队列
                                </Button>
                                <Button
                                    type="primary"
                                    size="small"
                                    loading={previewLoading}
                                    onClick={() => void handleOpenPlaybackPreview()}
                                >
                                    在 B 站连续播放
                                </Button>
                            </Space>
                        </div>
                    )}

                    {subtitle && (
                        <div className="explore-meta">
                            <Text type="secondary">{subtitle}</Text>
                        </div>
                    )}

                    {error && <Alert type="error" message={error} showIcon />}

                    <div className="explore-table-wrap">
                        <div className="explore-table-scroll">
                            <Table<ExploreItem>
                                rowKey="id"
                                size="small"
                                loading={loading}
                                columns={columns}
                                dataSource={items}
                                pagination={false}
                                locale={{ emptyText: loading ? '加载中…' : '没有匹配结果' }}
                            />
                        </div>
                        {showTableFooter && (
                            <footer className="explore-table-footer">
                                <Text type="secondary">共 {totalCount} 条</Text>
                                {pagination ? (
                                    <Pagination
                                        size="small"
                                        current={pagination.page}
                                        pageSize={pagination.pageSize}
                                        total={pagination.total}
                                        showSizeChanger={false}
                                        onChange={(page) => void handlePageChange(page)}
                                    />
                                ) : null}
                            </footer>
                        )}
                    </div>
                </div>
            )}

            <PlaybackQueueDrawer
                open={drawerOpen}
                items={queueState.queue}
                totalDurationSeconds={queueState.totalDurationSeconds}
                onClose={() => setDrawerOpen(false)}
                onMove={queueState.moveItem}
                onRemove={queueState.removeItem}
                onClear={queueState.clearQueue}
            />

            <Modal
                title="确认在 B 站连续播放"
                open={confirmOpen}
                onCancel={() => {
                    if (!confirmLoading) {
                        setConfirmOpen(false)
                        setPreview(null)
                    }
                }}
                onOk={() => void handleConfirmPlayback()}
                okText="确认同步"
                cancelText="取消"
                confirmLoading={confirmLoading}
                destroyOnClose
            >
                {preview ? (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                        {preview.isFirstBind ? (
                            <Alert
                                type="info"
                                showIcon
                                message={`将新建私密收藏夹「${preview.folderTitle}」，仅用于本次连播队列。`}
                            />
                        ) : (
                            <Text type="secondary">将更新已绑定的「{preview.folderTitle}」播单。</Text>
                        )}
                        <Text>
                            共 {preview.items.length} 条 · 总时长 {formatDuration(preview.totalDurationSeconds)}
                        </Text>
                        {preview.diff.zeroWrite ? (
                            <Text type="secondary">与当前播单一致，无需写入。</Text>
                        ) : (
                            <ul className="explore-diff-list">
                                {preview.diff.addAvids.length > 0 && (
                                    <li>新增 {preview.diff.addAvids.length} 条</li>
                                )}
                                {preview.diff.removeAvids.length > 0 && (
                                    <li>移除 {preview.diff.removeAvids.length} 条</li>
                                )}
                                {preview.diff.willSort && <li>调整播放顺序</li>}
                            </ul>
                        )}
                        <Text type="secondary">B 站播放器可能在队尾循环；取消不会修改收藏夹。</Text>
                        {runPhase && <Text type="secondary">当前步骤：{runPhase}</Text>}
                    </Space>
                ) : null}
            </Modal>
        </div>
    )
}

function formatDuration(totalSeconds: number) {
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }

    return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function delay(ms: number) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms)
    })
}

function formatPlaybackError(code: string, reason?: string) {
    if (code === 'playback_queue_invalid') {
        return reason === 'too_many_items' ? '超过 20 条上限' : '队列含无效或越界条目'
    }

    if (code === 'playback_preview_expired' || code === 'playback_baseline_changed') {
        return '预览已过期，请重新确认'
    }

    if (code === 'playback_platform_busy') {
        return '导入或同步进行中，请稍后再试'
    }

    return code
}

function formatApiError(error: ApiError) {
    const payload = error.payload

    if (payload && typeof payload === 'object' && 'error' in payload) {
        const code = String((payload as { error?: string }).error)

        if (code === 'explore_search_missing_criteria') {
            return '请输入关键词或选择筛选条件'
        }
    }

    return error.message
}