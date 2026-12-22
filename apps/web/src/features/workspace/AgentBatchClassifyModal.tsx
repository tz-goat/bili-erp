import { useEffect, useMemo, useState } from 'react'
import { Alert, Modal, Select, Table, Tag, Typography } from 'antd'

import type { AgentBatchClassifyResult, AgentClassifyOutcome, SidebarItem } from '../../api/types'

export type AgentBatchReviewRow = {
    itemId: string
    itemTitle: string
    outcome: AgentClassifyOutcome
    targetFolderId: string | null
    reason: string
    suggestionGroupId: string | null
}

type AgentBatchClassifyModalProps = {
    open: boolean
    batch: AgentBatchClassifyResult | null
    folders: SidebarItem[]
    currentFolderId: string | null
    confirming: boolean
    onClose: () => void
    onConfirm: (rows: AgentBatchReviewRow[]) => void
}

const OUTCOME_LABEL: Record<AgentClassifyOutcome, string> = {
    folder: '移入收藏夹',
    stay: '留在当前夹',
    no_match: '无匹配',
    no_result: '无结果'
}

/** Agent 批量分类确认：可改目标夹，留下与无匹配不入队。 */
export function AgentBatchClassifyModal({
    open,
    batch,
    folders,
    currentFolderId,
    confirming,
    onClose,
    onConfirm
}: AgentBatchClassifyModalProps) {
    const [rows, setRows] = useState<AgentBatchReviewRow[]>([])

    useEffect(() => {
        if (!batch) {
            setRows([])
            return
        }

        setRows(
            batch.results.map((row) => ({
                itemId: row.itemId,
                itemTitle: row.itemTitle,
                outcome: row.outcome,
                targetFolderId: row.targetFolderId,
                reason: row.reason,
                suggestionGroupId: row.suggestionGroupId
            }))
        )
    }, [batch])

    const movableCount = useMemo(
        () =>
            rows.filter(
                (row) =>
                    row.outcome === 'folder' &&
                    row.targetFolderId &&
                    row.targetFolderId !== currentFolderId
            ).length,
        [rows, currentFolderId]
    )

    const folderOptions = useMemo(
        () =>
            folders.map((folder) => ({
                value: folder.id,
                label: folder.isKeyFolder ? `${folder.title}（关键）` : folder.title
            })),
        [folders]
    )

    return (
        <Modal
            title="Agent 分类确认"
            open={open}
            width={720}
            onCancel={confirming ? undefined : onClose}
            onOk={() => onConfirm(rows)}
            okText={movableCount > 0 ? `确认并移动（${movableCount}）` : '确认'}
            confirmLoading={confirming}
            destroyOnHidden
        >
            <Typography.Paragraph type="secondary">
                可修改目标收藏夹；「留在当前夹」「无匹配」「无结果」不会入队移动。
            </Typography.Paragraph>
            {folders.length === 0 ? (
                <Alert type="warning" showIcon message="没有可选收藏夹" />
            ) : (
                <Table<AgentBatchReviewRow>
                    size="small"
                    rowKey="itemId"
                    pagination={false}
                    dataSource={rows}
                    scroll={{ y: 360 }}
                    columns={[
                        {
                            title: '视频',
                            dataIndex: 'itemTitle',
                            ellipsis: true
                        },
                        {
                            title: '结论',
                            width: 108,
                            render: (_, row) => (
                                <Tag
                                    color={
                                        row.outcome === 'folder'
                                            ? 'blue'
                                            : row.outcome === 'stay'
                                              ? 'default'
                                              : 'orange'
                                    }
                                >
                                    {OUTCOME_LABEL[row.outcome]}
                                </Tag>
                            )
                        },
                        {
                            title: '目标收藏夹',
                            width: 220,
                            render: (_, row) => (
                                <Select
                                    allowClear
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="选择目标"
                                    style={{ width: '100%' }}
                                    value={row.targetFolderId}
                                    disabled={row.outcome === 'stay'}
                                    options={folderOptions}
                                    onChange={(value) => {
                                        setRows((prev) =>
                                            prev.map((entry) =>
                                                entry.itemId === row.itemId
                                                    ? {
                                                          ...entry,
                                                          outcome: value ? 'folder' : entry.outcome,
                                                          targetFolderId: value ?? null
                                                      }
                                                    : entry
                                            )
                                        )
                                    }}
                                />
                            )
                        },
                        {
                            title: '理由',
                            dataIndex: 'reason',
                            ellipsis: true,
                            render: (text: string) => (
                                <Typography.Text type="secondary">{text || '—'}</Typography.Text>
                            )
                        }
                    ]}
                />
            )}
        </Modal>
    )
}