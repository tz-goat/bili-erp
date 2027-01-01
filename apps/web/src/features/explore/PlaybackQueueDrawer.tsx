import { Button, Drawer, List, Space, Typography } from 'antd'

import type { QueuedExploreItem } from './useExplorePlaybackQueue'
import { formatQueueDuration } from './useExplorePlaybackQueue'

type Props = {
    open: boolean
    items: QueuedExploreItem[]
    totalDurationSeconds: number
    onClose: () => void
    onMove: (itemId: string, direction: 'up' | 'down') => void
    onRemove: (itemId: string) => void
    onClear: () => void
}

const { Text, Link } = Typography

export function PlaybackQueueDrawer({
    open,
    items,
    totalDurationSeconds,
    onClose,
    onMove,
    onRemove,
    onClear
}: Props) {
    return (
        <Drawer
            title={`播放队列 · ${items.length} 条 · ${formatQueueDuration(totalDurationSeconds)}`}
            placement="right"
            width={Math.min(420, typeof window !== 'undefined' ? window.innerWidth - 24 : 420)}
            onClose={onClose}
            open={open}
            extra={
                <Button type="link" danger disabled={items.length === 0} onClick={onClear}>
                    清空
                </Button>
            }
        >
            <List
                dataSource={items}
                locale={{ emptyText: '尚未选择视频' }}
                renderItem={(row, index) => (
                    <List.Item
                        actions={[
                            <Button key="up" type="link" size="small" disabled={index === 0} onClick={() => onMove(row.id, 'up')}>
                                上移
                            </Button>,
                            <Button
                                key="down"
                                type="link"
                                size="small"
                                disabled={index === items.length - 1}
                                onClick={() => onMove(row.id, 'down')}
                            >
                                下移
                            </Button>,
                            <Button key="remove" type="link" size="small" danger onClick={() => onRemove(row.id)}>
                                移除
                            </Button>
                        ]}
                    >
                        <Space direction="vertical" size={0}>
                            {row.bilibiliUrl ? (
                                <Link href={row.bilibiliUrl} target="_blank">
                                    {row.title}
                                </Link>
                            ) : (
                                <Text>{row.title}</Text>
                            )}
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {row.durationLabel}
                                {row.upper.name ? ` · ${row.upper.name}` : ''}
                            </Text>
                        </Space>
                    </List.Item>
                )}
            />
        </Drawer>
    )
}