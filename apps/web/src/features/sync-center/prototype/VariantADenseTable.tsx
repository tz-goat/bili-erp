import { Button, Space, Table, Tag, Typography, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import {
    MOCK_INTENTS,
    STATUS_COLOR,
    STATUS_LABEL,
    type PrototypeIntent
} from './mockIntents'

export const VARIANT_A_NAME = 'Dense table'

const pageStyle = { padding: 24, maxWidth: 1100, margin: '0 auto' } as const
const toolbarStyle = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12
} as const

/**
 * PROTOTYPE A — 单表 + 顶栏主 CTA。状态用 Tag，动作按行给出。无 Tab。
 */
export function VariantADenseTable() {
    const columns: ColumnsType<PrototypeIntent> = [
        {
            title: '状态',
            dataIndex: 'status',
            width: 96,
            render: (status: PrototypeIntent['status']) => (
                <Tag color={STATUS_COLOR[status]}>{STATUS_LABEL[status]}</Tag>
            )
        },
        {
            title: '操作',
            key: 'op',
            width: 120,
            render: () => '改名'
        },
        {
            title: '收藏夹 → 目标名',
            key: 'rename',
            render: (_, row) => (
                <span>
                    <Typography.Text>{row.folderTitle}</Typography.Text>
                    <Typography.Text type="secondary"> → </Typography.Text>
                    <Typography.Text strong>{row.targetTitle}</Typography.Text>
                </span>
            )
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
            width: 160
        },
        {
            title: '动作',
            key: 'actions',
            width: 220,
            render: (_, row) => <RowActions intent={row} />
        }
    ]

    return (
        <div style={pageStyle}>
            <div style={toolbarStyle}>
                <div>
                    <Typography.Title level={3} style={{ margin: 0 }}>
                        同步中心
                    </Typography.Title>
                    <Typography.Text type="secondary">一个列表，状态混排；靠 Tag 辨认。</Typography.Text>
                </div>
                <Button
                    type="primary"
                    onClick={() => message.info('[prototype] 执行全部待同步')}
                >
                    执行待同步
                </Button>
            </div>
            <Table
                rowKey="id"
                size="middle"
                pagination={false}
                dataSource={MOCK_INTENTS}
                columns={columns}
            />
        </div>
    )
}

function RowActions({ intent }: { intent: PrototypeIntent }) {
    if (intent.status === 'pending') {
        return (
            <Button size="small" onClick={() => message.info(`[prototype] 取消 ${intent.id}`)}>
                取消
            </Button>
        )
    }
    if (intent.status === 'failed') {
        return (
            <Button size="small" onClick={() => message.info(`[prototype] 重试 ${intent.id}`)}>
                重试
            </Button>
        )
    }
    if (intent.status === 'conflict') {
        return (
            <Space size={4}>
                <Button
                    size="small"
                    type="primary"
                    onClick={() => message.info(`[prototype] 刷新基线并重建 ${intent.id}`)}
                >
                    刷新并重建
                </Button>
                <Button size="small" onClick={() => message.info(`[prototype] 取消 ${intent.id}`)}>
                    取消
                </Button>
            </Space>
        )
    }
    return <Typography.Text type="secondary">—</Typography.Text>
}
