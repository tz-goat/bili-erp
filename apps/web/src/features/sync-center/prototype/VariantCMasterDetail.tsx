import { useState } from 'react'
import { Button, Empty, Space, Tag, Typography, message } from 'antd'
import type { CSSProperties } from 'react'

import {
    MOCK_INTENTS,
    STATUS_COLOR,
    STATUS_LABEL,
    type PrototypeIntent
} from './mockIntents'

export const VARIANT_C_NAME = 'Master detail'

const pageStyle: CSSProperties = { height: 'calc(100vh - 64px)', display: 'flex', flexDirection: 'column' }
const toolbarStyle: CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px 16px',
    borderBottom: '1px solid #f0f0f0',
    background: '#fff'
}
const bodyStyle: CSSProperties = { flex: 1, display: 'grid', gridTemplateColumns: '320px 1fr', minHeight: 0 }
const listStyle: CSSProperties = {
    borderRight: '1px solid #f0f0f0',
    overflow: 'auto',
    background: '#fafafa'
}
const itemStyle = (active: boolean): CSSProperties => ({
    padding: '12px 14px',
    borderBottom: '1px solid #f0f0f0',
    cursor: 'pointer',
    background: active ? '#fff' : 'transparent'
})
const detailStyle: CSSProperties = { padding: 24, overflow: 'auto', background: '#fff' }

/**
 * PROTOTYPE C — 左列表右详情：列表只扫状态+目标，动作与原因放到右侧。无 Tab。
 */
export function VariantCMasterDetail() {
    const [selectedId, setSelectedId] = useState(MOCK_INTENTS[0]?.id ?? null)
    const selected = MOCK_INTENTS.find((item) => item.id === selectedId) ?? null

    return (
        <div style={pageStyle}>
            <div style={toolbarStyle}>
                <div>
                    <Typography.Title level={4} style={{ margin: 0 }}>
                        同步中心
                    </Typography.Title>
                    <Typography.Text type="secondary">先点左边一条，右边再动手。</Typography.Text>
                </div>
                <Button type="primary" onClick={() => message.info('[prototype] 执行全部待同步')}>
                    执行待同步
                </Button>
            </div>
            <div style={bodyStyle}>
                <div style={listStyle}>
                    {MOCK_INTENTS.map((intent) => (
                        <div
                            key={intent.id}
                            style={itemStyle(intent.id === selectedId)}
                            onClick={() => setSelectedId(intent.id)}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                                <Tag color={STATUS_COLOR[intent.status]}>{STATUS_LABEL[intent.status]}</Tag>
                                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                    {intent.createdAt.slice(5)}
                                </Typography.Text>
                            </div>
                            <div style={{ marginTop: 6, fontWeight: 600, fontSize: 13 }}>
                                {intent.targetTitle}
                            </div>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {intent.folderTitle}
                            </Typography.Text>
                        </div>
                    ))}
                </div>
                <div style={detailStyle}>
                    {selected ? <DetailPane intent={selected} /> : <Empty description="选一条意图" />}
                </div>
            </div>
        </div>
    )
}

function DetailPane({ intent }: { intent: PrototypeIntent }) {
    return (
        <div>
            <Space style={{ marginBottom: 12 }}>
                <Tag color={STATUS_COLOR[intent.status]}>{STATUS_LABEL[intent.status]}</Tag>
                <Typography.Text type="secondary">{intent.id}</Typography.Text>
            </Space>
            <Typography.Title level={4} style={{ marginTop: 0 }}>
                改名
            </Typography.Title>
            <Typography.Paragraph>
                <Typography.Text type="secondary">当前夹名（本地）</Typography.Text>
                <br />
                {intent.folderTitle}
            </Typography.Paragraph>
            <Typography.Paragraph>
                <Typography.Text type="secondary">基线</Typography.Text>
                <br />
                {intent.baselineTitle}
            </Typography.Paragraph>
            <Typography.Paragraph>
                <Typography.Text type="secondary">目标</Typography.Text>
                <br />
                <Typography.Text strong>{intent.targetTitle}</Typography.Text>
            </Typography.Paragraph>
            {intent.lastErrorMessage && (
                <Typography.Paragraph type="danger">{intent.lastErrorMessage}</Typography.Paragraph>
            )}
            <Typography.Paragraph type="secondary">
                attempts={intent.attemptCount} · created={intent.createdAt}
                {intent.finishedAt ? ` · finished=${intent.finishedAt}` : ''}
            </Typography.Paragraph>
            <Space>
                {intent.status === 'pending' && (
                    <Button onClick={() => message.info(`[prototype] 取消 ${intent.id}`)}>取消</Button>
                )}
                {intent.status === 'failed' && (
                    <Button type="primary" onClick={() => message.info(`[prototype] 重试 ${intent.id}`)}>
                        重试
                    </Button>
                )}
                {intent.status === 'conflict' && (
                    <>
                        <Button
                            type="primary"
                            onClick={() => message.info(`[prototype] 刷新基线并重建 ${intent.id}`)}
                        >
                            刷新基线并重建
                        </Button>
                        <Button onClick={() => message.info(`[prototype] 取消 ${intent.id}`)}>取消</Button>
                    </>
                )}
            </Space>
        </div>
    )
}
