import { useState } from 'react'
import { Alert, Modal, Select, Typography } from 'antd'

import type { SidebarItem } from '../../api/types'

type SelectTargetFolderModalProps = {
    open: boolean
    itemTitle: string
    folders: SidebarItem[]
    confirming: boolean
    onClose: () => void
    onConfirm: (targetFolderId: string) => void
    title?: string
    description?: string
    okText?: string
}

/** 选择目标收藏夹（稍后再看本地转存 / 普通夹移动写回共用）。 */
export function SelectTargetFolderModal({
    open,
    itemTitle,
    folders,
    confirming,
    onClose,
    onConfirm,
    title = '转存到收藏夹',
    description,
    okText = '确认转存'
}: SelectTargetFolderModalProps) {
    const [targetFolderId, setTargetFolderId] = useState<string | null>(null)

    return (
        <Modal
            key={open ? `pick-${itemTitle}` : 'closed'}
            title={title}
            open={open}
            onCancel={confirming ? undefined : onClose}
            onOk={() => {
                if (targetFolderId) {
                    onConfirm(targetFolderId)
                }
            }}
            okText={okText}
            cancelText="取消"
            confirmLoading={confirming}
            okButtonProps={{ disabled: !targetFolderId }}
            destroyOnHidden
        >
            <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
                {description ?? `「${itemTitle}」只记录本地转存意图，不会写回 B 站。`}
            </Typography.Paragraph>
            {folders.length === 0 ? (
                <Alert type="warning" showIcon message="没有可选的目标收藏夹，请先完成收藏夹导入。" />
            ) : (
                <Select
                    showSearch
                    optionFilterProp="label"
                    placeholder="选择目标收藏夹"
                    style={{ width: '100%' }}
                    value={targetFolderId}
                    onChange={setTargetFolderId}
                    options={folders.map((folder) => ({
                        value: folder.id,
                        label: folder.isKeyFolder ? `${folder.title}（关键）` : folder.title
                    }))}
                />
            )}
        </Modal>
    )
}