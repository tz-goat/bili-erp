/**
 * Agent 归位分类的契约与常量。
 * 与 suggest-item-target 的规则链路分离：这里只描述 LLM 输入输出形状。
 */

export const AGENT_FOLDER_SAMPLE_LIMIT = 8
/** 已有 includeTopics 时样本只作补充，避免和词表抢权重。 */
export const AGENT_LEXICON_SAMPLE_LIMIT = 3
/** B 站失效稿占位标题，不进样本。 */
export const INVALID_SAMPLE_TITLE = '已失效视频'
export const AGENT_BATCH_ITEM_LIMIT = 20

export const AGENT_CLASSIFY_OUTCOMES = {
    folder: 'folder',
    stay: 'stay',
    noMatch: 'no_match',
    noResult: 'no_result'
}

export const LLM_NOT_CONFIGURED = 'llm_not_configured'
export const LLM_REQUEST_FAILED = 'llm_request_failed'
export const INVALID_CLASSIFY_RESPONSE = 'invalid_classify_response'

/** B 站默认收藏夹 attr = 0；Agent 不得将其作为移动目标。 */
export function isDefaultSourceFolder(folder) {
    return folder?.attr === 0
}

export function createAgentClassifyError(code, overrides = {}) {
    return { error: code, ...overrides }
}

export function mapAgentClassifyLlmError(error) {
    if (error?.code === 'llm_not_configured') {
        return createAgentClassifyError(LLM_NOT_CONFIGURED)
    }

    if (error?.code === 'invalid_classify_response' || error?.code === 'invalid_draft_response') {
        return createAgentClassifyError(INVALID_CLASSIFY_RESPONSE, { message: error.message })
    }

    return createAgentClassifyError(LLM_REQUEST_FAILED, {
        message: error instanceof Error ? error.message : 'unknown'
    })
}