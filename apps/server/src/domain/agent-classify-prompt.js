import {
    AGENT_FOLDER_SAMPLE_LIMIT,
    AGENT_LEXICON_SAMPLE_LIMIT,
    INVALID_SAMPLE_TITLE,
    isDefaultSourceFolder
} from './agent-classify.js'

export const SINGLE_CLASSIFY_SYSTEM_PROMPT = `你是 B 站收藏夹整理助手。用户消息是一个 JSON 对象，据此给出最多 3 个归入目标。
只输出一个 JSON 对象，不要 markdown，不要解释。格式：
{
  "outcome": "folder" | "stay" | "no_match",
  "candidates": [
    { "folderId": "字符串", "reason": "一句话理由", "evidenceTags": ["标签"] }
  ]
}

用户 JSON 字段：
- contextFolderId / contextFolderTitle：当前夹，不是移动目标。没有这两个字段表示非收藏夹上下文。
- item：待分类视频。
- folders：可选目标。id、title；key 为 true 表示关键夹；includeTopics 是加权词表；samples 是标题数组。没有 samples 表示没有可用样本，只凭夹名和词表判断。

规则：
- outcome 为 stay：留在当前夹，candidates 为空。
- outcome 为 no_match：没有合适收藏夹，candidates 为空。
- outcome 为 folder（或省略）：candidates 最多 3 个，按优先级排序；folderId 必须来自 folders。
- 有 includeTopics 的夹优先看词表，samples 只是补充。夹名可能口语化。`

export const BATCH_CLASSIFY_SYSTEM_PROMPT = `你是 B 站收藏夹整理助手。用户消息是一个 JSON 对象。对 items 里每条视频给一个结论。
只输出一个 JSON 对象，不要 markdown：
{
  "results": [
    {
      "itemId": "字符串",
      "outcome": "folder" | "stay" | "no_match",
      "folderId": "outcome=folder 时必填",
      "reason": "一句话理由"
    }
  ]
}

用户 JSON 字段：
- contextFolderId / contextFolderTitle：当前夹，不是移动目标。
- folders：本批出现过的可选夹。id、title；key 为 true 表示关键夹；includeTopics 是加权词表；samples 是标题数组。没有 samples 就只凭夹名和词表判断。
- items[].allowedFolderIds：该条视频允许的目标 id。

规则：
- 每条 itemId 必须出现且仅出现一次。
- folder：folderId 必须来自该条 allowedFolderIds。
- stay：留在当前夹。
- no_match：没有合适目标。
- 有 includeTopics 的夹优先看词表。夹名可能口语化。`

export function buildSingleUserPrompt({ item, contextFolderId, contextFolderTitle, eligibleFolders }) {
    return JSON.stringify({
        ...contextFields(contextFolderId, contextFolderTitle),
        item: toPromptItem(item),
        folders: toPromptFolders(eligibleFolders)
    })
}

export function buildBatchUserPrompt({ items, contextFolderId, contextFolderTitle, catalog, perItemAllowedIds }) {
    const allowed = new Set()
    for (const ids of perItemAllowedIds.values()) {
        for (const id of ids) {
            allowed.add(id)
        }
    }

    const folders = catalog.filter((folder) => allowed.has(folder.folderId))

    return JSON.stringify({
        ...contextFields(contextFolderId, contextFolderTitle),
        folders: toPromptFolders(folders),
        items: items.map((item) => ({
            ...toPromptItem(item),
            allowedFolderIds: perItemAllowedIds.get(item.id) || []
        }))
    })
}

function contextFields(contextFolderId, contextFolderTitle) {
    if (!contextFolderId) {
        return {}
    }

    return {
        contextFolderId,
        ...(contextFolderTitle ? { contextFolderTitle } : {})
    }
}

function toPromptItem(item) {
    const entry = {
        itemId: item.id,
        title: item.title || ''
    }
    const intro = typeof item.intro === 'string' ? item.intro.trim() : ''
    if (intro) {
        entry.intro = intro
    }

    return entry
}

function toPromptFolders(folders) {
    return folders.filter((folder) => !isDefaultSourceFolder(folder)).map(toPromptFolder)
}

function toPromptFolder(folder) {
    const includeTopics = (folder.includeTopics || '').trim()
    const samples = usableSamples(folder, includeTopics ? AGENT_LEXICON_SAMPLE_LIMIT : AGENT_FOLDER_SAMPLE_LIMIT)
    const entry = {
        id: folder.folderId,
        title: folder.folderTitle
    }

    if (folder.isKeyFolder) {
        entry.key = true
    }

    if (includeTopics) {
        entry.includeTopics = includeTopics
    }

    if (samples.length > 0) {
        entry.samples = samples
    }

    return entry
}

function usableSamples(folder, limit) {
    return (folder.sampleTitles || [])
        .map((title) => (typeof title === 'string' ? title.trim() : ''))
        .filter((title) => title && title !== INVALID_SAMPLE_TITLE)
        .slice(0, limit)
}