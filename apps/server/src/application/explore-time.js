/** 上海自然日 YYYY-MM-DD。 */
export function getShanghaiDayKey(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date)
}

/** 判定「收藏满一年」的截止自然日（含当日）。 */
export function getExploreOneYearCutoffDate(dayKey = getShanghaiDayKey()) {
    const [year, month, day] = dayKey.split('-').map(Number)
    return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function hashSeedString(input) {
    let hash = 2166136261

    for (const character of input) {
        hash ^= character.charCodeAt(0)
        hash = Math.imul(hash, 16777619)
    }

    return hash >>> 0
}

export function createSeededRandom(seed) {
    let state = seed >>> 0

    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 0x100000000
    }
}