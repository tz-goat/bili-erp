/**
 * 单收藏夹刷新契约常量。
 */

export const FOLDER_REFRESH_OUTCOME = {
    ok: 'ok',
    okEmpty: 'ok_empty',
    gone: 'gone',
    failed: 'failed'
}

export const FOLDER_NOT_FOUND = 'folder_not_found'

export function createFolderRefreshResult(overrides = {}) {
    return {
        runId: null,
        folderId: null,
        outcome: FOLDER_REFRESH_OUTCOME.failed,
        itemCount: 0,
        startedAt: null,
        finishedAt: null,
        errorMessage: null,
        ...overrides
    }
}