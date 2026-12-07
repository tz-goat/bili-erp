import { Button, Space, Typography, message } from 'antd'
import type { CSSProperties } from 'react'

import {
    MOCK_INTENTS,
    STATUS_LABEL,
    type PrototypeIntent,
    type PrototypeIntentStatus
} from './mockIntents'

export const VARIANT_B_NAME = 'Activity feed'

const pageStyle: CSSProperties = { padding: 24, maxWidth: 720, margin: '0 auto' }
const headerStyle: CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 20,
    gap: 12
}
const listStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 0 }
const rowStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '88px 1fr auto',
    gap: 12,
    padding: '14px 0',
    borderBottom: '1px solid #f0f0f0',
    alignItems: 'start'
}
const stripe: Record<PrototypeIntentStatus, string> = {
    pending: '#1677ff',
    running: '#69b1ff',
    conflict: '#faad14',
    failed: '#ff4d4f',
    succeeded: '#52c41a',
    cancelled: '#bfbfbf'
}

/**
 * PROTOTYPE B — 时间线/动态流：窄栏、左色条、动作贴在右侧。无表头、无 Tab。
 */
export function VariantBFeed() {
    return (
        <div style={pageStyle}>
            <div style={headerStyle}>
                <div>
                    <Typography.Title level={3} style={{ margin: 0 }}>
                        同步中心
                    </Typography.Title>
                    <Typography.Text type="secondary">像操作日志：扫一眼最近发生了什么。</Typography.Text>
                </div>
                <Button type="primary" onClick={() => message.info('[prototype] 执行全部待同步')}>
                    执行待同步
                </Button>
            </div>

            <div style={listStyle}>
                {MOCK_INTENTS.map((intent) => (
                    <FeedRow key={intent.id} intent={intent} />
                ))}
            </div>
        </div>
    )
}

function FeedRow({ intent }: { intent: PrototypeIntent }) {
    return (
        <div style={rowStyle}>
            <div>
                <span
                    style={{
                        display: 'inline-block',
                        padding: '2px 8px',
                        borderLeft: `3px solid ${stripe[intent.status]}`,
                        fontSize: 12,
                        color: '#555'
                    }}
                >
                    {STATUS_LABEL[intent.status]}
                </span>
                <div style={{ fontSize: 12, color: '#999', marginTop: 6 }}>{intent.createdAt}</div>
            </div>
            <div>
                <div style={{ fontWeight: 600 }}>
                    改名 · {intent.folderTitle} → {intent.targetTitle}
                </div>
                {intent.lastErrorMessage ? (
                    <Typography.Paragraph type="secondary" style={{ margin: '6px 0 0', fontSize: 13 }}>
                        {intent.lastErrorMessage}
                    </Typography.Paragraph>
                ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                        基线「{intent.baselineTitle}」
                    </Typography.Text>
                )}
            </div>
            <FeedActions intent={intent} />
        </div>
    )
}

function FeedActions({ intent }: { intent: PrototypeIntent }) {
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
            <Space direction="vertical" size={4}>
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
    return null
}
