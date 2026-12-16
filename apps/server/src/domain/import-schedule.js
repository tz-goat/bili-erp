/** 定时导入未配置 token 时拒绝调度入口。 */
export const SCHEDULED_IMPORT_NOT_CONFIGURED = 'scheduled_import_not_configured'
/** Bearer token 缺失或不匹配。 */
export const SCHEDULED_IMPORT_UNAUTHORIZED = 'scheduled_import_unauthorized'

const AT_PATTERN = /^(\d{2}):(\d{2})$/

export function parseScheduledImportAt(rawValue, defaultValue = '03:00') {
    const value = (typeof rawValue === 'string' && rawValue.trim() ? rawValue.trim() : defaultValue)
    const match = AT_PATTERN.exec(value)
    if (!match) {
        return { error: 'invalid_scheduled_import_at', value }
    }

    const hour = Number(match[1])
    const minute = Number(match[2])
    if (hour > 23 || minute > 59) {
        return { error: 'invalid_scheduled_import_at', value }
    }

    return { value: `${match[1]}:${match[2]}` }
}

export function resolveScheduleTimeZone(rawTz) {
    const timeZone = (typeof rawTz === 'string' && rawTz.trim() ? rawTz.trim() : 'Asia/Shanghai')
    try {
        new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date())
    } catch {
        return 'Asia/Shanghai'
    }
    return timeZone
}

export function getDatePartsInTimeZone(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(date)

    const pick = (type) => Number(parts.find((entry) => entry.type === type)?.value)
    return {
        year: pick('year'),
        month: pick('month'),
        day: pick('day'),
        hour: pick('hour'),
        minute: pick('minute')
    }
}

/** 把时区里的墙钟时间转成 UTC 时刻；shortcut: Intl 迭代校正，只服务每日一次调度。 */
export function wallTimeToInstant({ year, month, day, hour, minute, timeZone }) {
    let utcMs = Date.UTC(year, month - 1, day, hour, minute, 0)
    for (let attempt = 0; attempt < 48; attempt += 1) {
        const actual = getDatePartsInTimeZone(new Date(utcMs), timeZone)
        if (
            actual.year === year &&
            actual.month === month &&
            actual.day === day &&
            actual.hour === hour &&
            actual.minute === minute
        ) {
            return utcMs
        }

        const deltaMinutes =
            hour * 60 +
            minute -
            (actual.hour * 60 + actual.minute) +
            (day - actual.day) * 24 * 60
        utcMs += deltaMinutes * 60 * 1000
    }

    return utcMs
}

export function addCalendarDayInTimeZone({ year, month, day }, timeZone) {
    const noon = wallTimeToInstant({ year, month, day, hour: 12, minute: 0, timeZone })
    const next = getDatePartsInTimeZone(new Date(noon + 24 * 60 * 60 * 1000), timeZone)
    return { year: next.year, month: next.month, day: next.day }
}

/**
 * 下一次调度时刻（ISO）。今天该点未到则今天，否则明天（均在 timeZone 日历日）。
 */
export function computeNextScheduledImportAt({ at, timeZone, now = new Date() }) {
    const parsed = parseScheduledImportAt(at)
    if (parsed.error) {
        throw new Error(parsed.error)
    }

    const [hour, minute] = parsed.value.split(':').map(Number)
    const today = getDatePartsInTimeZone(now, timeZone)
    let targetDay = { year: today.year, month: today.month, day: today.day }
    let instant = wallTimeToInstant({ ...targetDay, hour, minute, timeZone })

    if (instant <= now.getTime()) {
        targetDay = addCalendarDayInTimeZone(targetDay, timeZone)
        instant = wallTimeToInstant({ ...targetDay, hour, minute, timeZone })
    }

    return new Date(instant).toISOString()
}

/** 按调度时区格式化成 API 展示串（与 formatDateTime 形态一致，不依赖进程 TZ）。 */
export function formatInstantInTimeZone(isoString, timeZone) {
    if (!isoString) {
        return null
    }

    const date = new Date(isoString)
    if (Number.isNaN(date.getTime())) {
        return null
    }

    const parts = getDatePartsInTimeZone(date, timeZone)
    const pad = (value) => String(value).padStart(2, '0')
    return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}:00`
}