import { useRef, useState } from 'react'
import { Alert, Button, Input, Space, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { ApiError } from '../../api/client'
import {
    fetchDailyRediscovery,
    fetchExploreSearch,
    type ExploreItem,
    type ExplorePagination,
    type ExploreSearchParams
} from '../../api/explore'

import './explore.css'

type ExploreMode = 'idle' | 'search' | 'daily' | 'watch_later'

const { Text, Title } = Typography

/**
 * 探索首页：主动搜索、稍后再看、每日重温。无封面、无自动推荐。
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

    const columns: ColumnsType<ExploreItem> = [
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
            await runSearch({ q: query.trim(), page }, 'search', `搜索「${query.trim()}」`)
            return
        }

        if (mode === 'watch_later') {
            await runSearch({ watchLater: true, upper: ' ', page }, 'watch_later', '稍后再看 · 待处理')
        }
    }

    const showResults = mode !== 'idle'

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

                    {subtitle && (
                        <div className="explore-meta">
                            <Text type="secondary">{subtitle}</Text>
                            {pagination ? <Text type="secondary"> · 共 {pagination.total} 条</Text> : null}
                        </div>
                    )}

                    {error && <Alert type="error" message={error} showIcon />}

                    <div className="explore-table-wrap">
                        <Table<ExploreItem>
                            rowKey="id"
                            size="small"
                            loading={loading}
                            columns={columns}
                            dataSource={items}
                            pagination={
                                pagination
                                    ? {
                                          current: pagination.page,
                                          pageSize: pagination.pageSize,
                                          total: pagination.total,
                                          showSizeChanger: false,
                                          onChange: (page) => void handlePageChange(page)
                                      }
                                    : false
                            }
                            locale={{ emptyText: loading ? '加载中…' : '没有匹配结果' }}
                        />
                    </div>
                </div>
            )}
        </div>
    )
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
