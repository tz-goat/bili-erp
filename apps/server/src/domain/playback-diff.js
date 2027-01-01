/**
 * 差集成员更新：返回按「逆序 deal 添加」顺序的 avid 列表，以及待批量移除的 avid。
 */
export function computeMemberDiff(remoteAvids, targetAvids) {
    const remoteSet = new Set(remoteAvids)
    const targetSet = new Set(targetAvids)
    const add = targetAvids.filter((avid) => !remoteSet.has(avid)).reverse()
    const remove = remoteAvids.filter((avid) => !targetSet.has(avid))
    const sameMembers = add.length === 0 && remove.length === 0

    return { add, remove, sameMembers }
}

/** 逐项置顶，生成 resource/sort 的 sort 段。 */
export function computeSortSegments(currentAvids, targetAvids) {
    if (currentAvids.length !== targetAvids.length) {
        throw new Error('sort requires identical member sets')
    }

    const current = [...currentAvids]
    const segments = []

    for (let index = 0; index < targetAvids.length; index += 1) {
        if (current[index] === targetAvids[index]) {
            continue
        }

        const moving = targetAvids[index]
        const anchor = index === 0 ? '0:0' : `${targetAvids[index - 1]}:2`
        segments.push(`${anchor}:${moving}:2`)
        current.splice(current.indexOf(moving), 1)
        current.splice(index, 0, moving)
    }

    return segments
}

export function avidListsMatch(left, right) {
    return left.length === right.length && left.every((value, index) => value === right[index])
}