import { Tooltip, Typography } from 'antd'

import type { ImportScheduleInfo } from '../../api/imports'

const HINT_STYLE = { cursor: 'default', fontSize: 16, lineHeight: 1 } as const

export function SyncScheduleHint({ schedule }: { schedule: ImportScheduleInfo | null }) {
    if (!schedule) {
        return null
    }

    const lastLine = schedule.running
        ? '上次更新：导入进行中'
        : schedule.last
          ? `上次更新：${schedule.last.finishedAt ?? schedule.last.startedAt ?? '—'} ${schedule.last.status === 'succeeded' ? '成功' : '失败'}`
          : '上次更新：尚无记录'

    const color = schedule.running
        ? '#69b1ff'
        : schedule.last?.status === 'failed'
          ? '#ff7875'
          : '#95de64'

    return (
        <Tooltip
            placement="bottomRight"
            title={
                <div>
                    <div>{lastLine}</div>
                    <div>下次更新：{schedule.nextAt ?? '—'}</div>
                    <Typography.Text type="secondary">
                        每日 {schedule.at} ({schedule.timeZone})
                    </Typography.Text>
                </div>
            }
        >
            <span role="img" aria-label="同步时间" style={{ ...HINT_STYLE, color }}>
                ⏱
            </span>
        </Tooltip>
    )
}