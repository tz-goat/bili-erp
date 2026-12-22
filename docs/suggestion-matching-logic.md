# 归位建议的匹配与分类逻辑

> 配套文档：[`suggest-item-target-contract.md`](./suggest-item-target-contract.md)（接口契约）、[`source-sync-and-organization-boundary.md`](./source-sync-and-organization-boundary.md)（整理边界）。
> 本文只讲**判断是怎么算出来的**，不讲接口形状。

## 0. 当前主路径：Agent 分类（2026-12）

`POST /api/items/:itemId/suggestions` 与 `POST /api/items/suggestions/batch` **只走 Agent**，未配置 LLM 时不回退规则。

```text
loadAgentClassifyCatalog          全夹 + 有效样本（跳过「已失效视频」）+ 关键夹词表
        │
        ▼
listAgentTargetFoldersForItem     按视频文本做 excludeTopics 否决；去掉默认夹(attr=0)；收藏夹上下文去掉当前夹
        │
        ▼
completeChatJson (DeepSeek)       单条最多 3 候选；批量每条 1 个 outcome
        │
        ▼
校验 folderId ∈ 允许集合          未知 id / 默认夹 / 排除词命中 → 丢弃或 no_candidate_matched
        │
        ▼
persist item_suggestions          generated_by = ai
```

| 信号 | 作用 |
| --- | --- |
| `source_folders.title` | 进入 prompt；夹名可口语化，靠样本消歧 |
| 夹内样本标题 | 无词表最多 8 条；已有 `include_topics` 最多 3 条。空样本不写进 prompt |
| `include_topics` / `exclude_topics` | include 进 prompt JSON 加权；exclude 只在服务端否决，不进 prompt |
| user prompt | 纯 JSON。批量 `folders` 只含本批 `allowedFolderIds` 的并集，不含默认夹 |
| `attr = 0` | 默认收藏夹；Agent 不可选，人工确认可选 |

实现落点：`agent-classify-catalog.js`、`agent-classify-policy.js`、`agent-classify-prompt.js`、`agent-classify-parse.js`。

---

## 1. 历史规则路径（已不再用于建议接口）

以下描述 `domain/suggestion-policy.js` 的**纯规则**匹配，仍用于单测与词表语义参考，**不再**由 `suggest-item-target` 调用。

### 1.1 这段逻辑回答什么问题

```text
给定一条收藏项，它更适合放进哪些关键收藏夹？
```

```text
buildSuggestionCandidates   ★ 原判断逻辑（仅规则）
```

### 1.2 参与比对的两侧

| 角色             | 数据来源                                    | 参与方式                 |
| ---------------- | ------------------------------------------- | ------------------------ |
| 被搜索文本       | `source_items.title` + `source_items.intro` | 拼成 haystack，全小写    |
| 命中词表         | `folder_profiles.include_topics` | 提供 needle        |
| 排除词           | `folder_profiles.exclude_topics`            | 一票否决                 |
| 展示用收藏夹名   | `source_folders.title`                      | **不参与匹配**，仅回显   |

### 1.3 候选资格（规则时代）

同时满足：在 `key_folders` 且 `folder_profiles.completed_at` 非空。

### 1.4 比对链路

见仓库历史版本或 `suggestion-policy.js` 内注释；排序为命中词数降序，`limit` 默认 3。

---

## 2. 与 ADR 0003 的关系

[ADR 0003](./adr/0003-matching-signal-layering-and-agent-boundary.md) 原约定「判定链路永不调用模型」。**工作区归位建议**已改为 Agent 判定 + 人工确认写回；ADR 中「扩写词表」路径仍适用于 `draft-structure`。两路 Agent 职责分离：词表草拟 vs 夹间归类。