/**
 * Agent 分类前的目录过滤：排除词否决、默认夹不可作 Agent 目标。
 */

import { isDefaultSourceFolder } from './agent-classify.js'
import { buildItemText, splitTerms } from './suggestion-policy.js'

export function isExcludedByTopics(item, folder) {
    const haystack = buildItemText(item)
    const exclusions = splitTerms(folder.excludeTopics)

    return exclusions.some((term) => haystack.includes(term.toLowerCase()))
}

/**
 * 某条视频可见的 Agent 目标夹：全夹目录减去排除词命中与默认夹。
 * 当前夹仍可在确认页由人选中，但不进入 Agent 产出目标。
 */
export function listAgentTargetFoldersForItem({ catalog, item, excludeFolderId = null }) {
    return catalog.filter((folder) => {
        if (excludeFolderId && folder.folderId === excludeFolderId) {
            return false
        }

        if (isDefaultSourceFolder(folder)) {
            return false
        }

        if (isExcludedByTopics(item, folder)) {
            return false
        }

        return true
    })
}

export function isFolderIdAllowedForItem({ folderId, catalog, item, excludeFolderId = null }) {
    const allowed = listAgentTargetFoldersForItem({ catalog, item, excludeFolderId })
    return allowed.some((folder) => folder.folderId === folderId)
}