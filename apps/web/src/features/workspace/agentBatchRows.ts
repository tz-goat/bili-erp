import type { AgentBatchClassifyResult, AgentClassifyOutcome } from '../../api/types'

export type AgentBatchReviewRow = {
    itemId: string
    itemTitle: string
    outcome: AgentClassifyOutcome
    targetFolderId: string | null
    reason: string
    suggestionGroupId: string | null
}

export function toAgentBatchReviewRows(batch: AgentBatchClassifyResult): AgentBatchReviewRow[] {
    return batch.results.map((row) => ({
        itemId: row.itemId,
        itemTitle: row.itemTitle,
        outcome: row.outcome,
        targetFolderId: row.targetFolderId,
        reason: row.reason,
        suggestionGroupId: row.suggestionGroupId
    }))
}

/** 与确认弹窗、入队共用：可移动且目标不是当前夹。 */
export function listAgentMovableRows(
    rows: AgentBatchReviewRow[],
    currentFolderId: string | null
): AgentBatchReviewRow[] {
    return rows.filter(
        (row) =>
            row.outcome === 'folder' && row.targetFolderId && row.targetFolderId !== currentFolderId
    )
}