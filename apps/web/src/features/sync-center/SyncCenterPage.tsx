import { useCallback, useEffect, useState } from 'react'
import { Button, Layout, Space, Table, Tag, Typography, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Link } from 'react-router-dom'

import {
    cancelSyncIntent,
    listSyncIntents,
    rebaseSyncIntent,
    retrySyncIntent,
    type SyncIntentItem,
    type SyncIntentStatus
} from '../../api/sync-intents'
import { fetchImportSchedule, startImport, type ImportScheduleInfo } from '../../api/imports'
import { SyncScheduleHint } from './SyncScheduleHint'
import { pollImportUntilSettled } from './pollImportUntilSettled'
import { describeSyncError, triggerSyncRunWithFeedback } from './triggerSyncRunWithFeedback'

const { Header, Content } = Layout

const shellStyle = { height: '100vh' } as const
const headerStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between'
} as const
const titleStyle = { color: '#fff', margin: 0 } as const
const contentStyle = { overflow: 'auto', background: '#fff' } as const
const pageStyle = { padding: 24, maxWidth: 1100, margin: '0 auto' } as const
const toolbarStyle = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12
} as const

const STATUS_LABEL: Record<SyncIntentStatus, string> = {
    pending: '待同步',
    running: '执行中',
    conflict: '冲突',
    failed: '失败',
    succeeded: '成功',
    cancelled: '已取消'
}

const STATUS_COLOR: Record<SyncIntentStatus, string> = {
    pending: 'processing',
    running: 'blue',
    conflict: 'warning',
    failed: 'error',
    succeeded: 'success',
    cancelled: 'default'
}

async function fetchSyncCenterSnapshot() {
    const [result, scheduleResult] = await Promise.all([listSyncIntents(), fetchImportSchedule()])
    return { items: result.items, schedule: scheduleResult }
}

/**
 * 同步中心：Dense table 单列表（原型 A）。独立路由 /sync。
 */
export function SyncCenterPage() {
    const [items, setItems] = useState<SyncIntentItem[]>([])
    const [loading, setLoading] = useState(true)
    const [running, setRunning] = useState(false)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [schedule, setSchedule] = useState<ImportScheduleInfo | null>(null)
    const [reimporting, setReimporting] = useState(false)

    const reload = useCallback(async () => {
        setLoading(true)
        try {
            const snapshot = await fetchSyncCenterSnapshot()
            setItems(snapshot.items)
            setSchedule(snapshot.schedule)
        } catch (error) {
            message.error(describeSyncError(error, '加载同步中心失败'))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        let cancelled = false

        fetchSyncCenterSnapshot()
            .then((snapshot) => {
                if (!cancelled) {
                    setItems(snapshot.items)
                    setSchedule(snapshot.schedule)
                    setLoading(false)
                }
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    message.error(describeSyncError(error, '加载同步中心失败'))
                    setLoading(false)
                }
            })

        return () => {
            cancelled = true
        }
    }, [])

    const handleRun = async () => {
        setRunning(true)
        try {
            await triggerSyncRunWithFeedback()
            await reload()
        } finally {
            setRunning(false)
        }
    }

    const handleReimport = async () => {
        setReimporting(true)
        try {
            const summary = await startImport('all')
            const run = await pollImportUntilSettled(summary.runId)
            if (run.status === 'failed') {
                throw new Error(run.errorMessage || run.warning?.message || '导入失败')
            }
            message.success('重新导入完成')
            if (run.warning?.message) {
                message.warning(run.warning.message)
            }
            await reload()
        } catch (error) {
            message.error(error instanceof Error ? error.message : '重新导入失败')
        } finally {
            setReimporting(false)
        }
    }

    const withBusy = async (intentId: string, action: () => Promise<void>) => {
        setBusyId(intentId)
        try {
            await action()
            await reload()
        } catch (error) {
            message.error(describeSyncError(error, '操作失败'))
        } finally {
            setBusyId(null)
        }
    }

    const columns: ColumnsType<SyncIntentItem> = [
        {
            title: '状态',
            dataIndex: 'status',
            width: 96,
            render: (status: SyncIntentStatus) => <Tag color={STATUS_COLOR[status]}>{STATUS_LABEL[status]}</Tag>
        },
        {
            title: '操作',
            dataIndex: 'opType',
            width: 120,
            render: (opType: string) => {
                if (opType === 'rename_folder') {
                    return '改名'
                }

                if (opType === 'move') {
                    return '移动'
                }

                if (opType === 'remove') {
                    return '移出'
                }

                if (opType === 'import_all') {
                    return '全量导入'
                }

                return opType
            }
        },
        {
            title: '内容',
            key: 'content',
            render: (_, row) => {
                if (row.kind === 'import' || row.opType === 'import_all') {
                    return row.targetTitle ?? '收藏夹 + 稍后再看'
                }

                const folderLine = (
                    <span>
                        <Typography.Text>{row.folderTitle ?? row.folderId ?? '—'}</Typography.Text>
                        <Typography.Text type="secondary"> → </Typography.Text>
                        <Typography.Text strong>{row.targetTitle ?? '—'}</Typography.Text>
                    </span>
                )

                if (row.opType === 'move') {
                    return (
                        <span>
                            <Typography.Text>{row.itemTitle ?? row.itemId ?? '—'}</Typography.Text>
                            <Typography.Text type="secondary"> · </Typography.Text>
                            {folderLine}
                        </span>
                    )
                }

                if (row.opType === 'remove') {
                    return (
                        <span>
                            <Typography.Text>{row.itemTitle ?? row.itemId ?? '—'}</Typography.Text>
                            <Typography.Text type="secondary"> · </Typography.Text>
                            <Typography.Text>{row.folderTitle ?? row.folderId ?? '—'}</Typography.Text>
                        </span>
                    )
                }

                return folderLine
            }
        },
        {
            title: '原因',
            dataIndex: 'lastErrorMessage',
            ellipsis: true,
            render: (value: string | null) => value ?? '—'
        },
        {
            title: '时间',
            dataIndex: 'createdAt',
            width: 180,
            render: (value: string) => formatTime(value)
        },
        {
            title: '动作',
            key: 'actions',
            width: 220,
            render: (_, row) =>
                row.kind === 'import' || row.opType === 'import_all' ? (
                    <Typography.Text type="secondary">—</Typography.Text>
                ) : (
                <RowActions
                    intent={row}
                    busy={busyId === row.id}
                    onCancel={() =>
                        void withBusy(row.id, async () => {
                            await cancelSyncIntent(row.id)
                            message.success('已取消')
                        })
                    }
                    onRetry={() =>
                        void withBusy(row.id, async () => {
                            await retrySyncIntent(row.id)
                            await triggerSyncRunWithFeedback()
                        })
                    }
                    onRebase={() =>
                        void withBusy(row.id, async () => {
                            const result = await rebaseSyncIntent(row.id)
                            message.info(`已按远端「${result.remoteTitle ?? '—'}」重建基线，开始同步`)
                            await triggerSyncRunWithFeedback()
                        })
                    }
                />
                )
        }
    ]

    const pendingCount = items.filter(
        (item) => item.kind !== 'import' && item.opType !== 'import_all' && item.status === 'pending'
    ).length

    return (
        <Layout style={shellStyle}>
            <Header style={headerStyle}>
                <Typography.Title level={4} style={titleStyle}>
                    视频收藏后台
                </Typography.Title>
                <Space size={8}>
                    <Button size="small" type="primary" loading={reimporting} onClick={() => void handleReimport()}>
                        重新导入
                    </Button>
                    <SyncScheduleHint schedule={schedule} />
                    <Link to="/">
                        <Button size="small">回工作区</Button>
                    </Link>
                </Space>
            </Header>
            <Content style={contentStyle}>
                <div style={pageStyle}>
                    <div style={toolbarStyle}>
                        <div>
                            <Typography.Title level={3} style={{ margin: 0 }}>
                                同步中心
                            </Typography.Title>
                            <Typography.Text type="secondary">
                                查看历史、处理失败/冲突；「执行待同步」作兜底。
                            </Typography.Text>
                        </div>
                        <Button
                            type="primary"
                            loading={running}
                            disabled={pendingCount === 0}
                            onClick={() => void handleRun()}
                        >
                            执行待同步{pendingCount > 0 ? `（${pendingCount}）` : ''}
                        </Button>
                    </div>
                    <Table
                        rowKey="id"
                        size="middle"
                        loading={loading}
                        pagination={false}
                        dataSource={items}
                        columns={columns}
                    />
                </div>
            </Content>
        </Layout>
    )
}

function RowActions({
    intent,
    busy,
    onCancel,
    onRetry,
    onRebase
}: {
    intent: SyncIntentItem
    busy: boolean
    onCancel: () => void
    onRetry: () => void
    onRebase: () => void
}) {
    if (intent.status === 'pending') {
        return (
            <Button size="small" loading={busy} onClick={onCancel}>
                取消
            </Button>
        )
    }
    if (intent.status === 'failed') {
        return (
            <Button size="small" loading={busy} onClick={onRetry}>
                重试
            </Button>
        )
    }
    if (intent.status === 'conflict') {
        if (intent.opType === 'rename_folder') {
            return (
                <Space size={4}>
                    <Button size="small" type="primary" loading={busy} onClick={onRebase}>
                        刷新并重建
                    </Button>
                    <Button size="small" loading={busy} onClick={onCancel}>
                        取消
                    </Button>
                </Space>
            )
        }

        return (
            <Button size="small" loading={busy} onClick={onCancel}>
                取消
            </Button>
        )
    }
    return <Typography.Text type="secondary">—</Typography.Text>
}

function formatTime(value: string) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
        return value
    }
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
