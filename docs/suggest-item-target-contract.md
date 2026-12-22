# `suggest-item-target` 输入输出契约

## 1. 目标

这个用例回答的是 `工作区` 里最核心的一个问题：

> 这条收藏项，更适合放进哪个收藏夹？

单条与批量归位建议**均由 Agent（DeepSeek）分类**；未配置 `OPENAI_API_KEY` 时返回 `llm_not_configured`，**不回退**旧规则匹配。人工确认与写回仍走 `confirm-item-decision` + `move` 意图。
契约定住之后，规则匹配、AI 补理由、排序微调这些细节都可以在实现里换，接口不用动。

## 2. 调用形态

```text
POST /api/items/:itemId/suggestions
```

### 为什么是 POST

因为触发一次建议会**产生并持久化一组新的候选记录**，不是纯读取。
一次调用 = 一个新 `suggestion_group_id`，写入 `item_suggestions` 表。

旧的分组保留不删，界面上的「最新建议」靠 `suggestion_group_id` 定位。

### Body 参数

```json
{
  "contextContainerId": "folder_3140076935",
  "contextType": "folder",
  "limit": 3
}
```

## 3. 输入

| 字段                 | 必填 | 说明                                                            |
| -------------------- | ---- | --------------------------------------------------------------- |
| `itemId`             | 是   | 路径参数，收藏项 id                                             |
| `contextContainerId` | 否   | 用户从哪个容器触发的，写入 `item_suggestions.context_folder_id` |
| `contextType`        | 否   | `folder` 或 `watch_later`                                       |
| `limit`              | 否   | 候选数量，默认 3                                                |

`contextType = folder` 时，`contextContainerId` 是候选排除项：当前夹不进入候选，先丢掉再按 `limit` 截断。只有当前夹命中时返回 `already_in_folder`，不落库。`watch_later` 不排除。

## 4. 输出

```json
{
  "itemId": "item_987654321",
  "suggestionGroupId": "sg_20261102_001",
  "generatedAt": "2026-11-02 15:20:00",
  "generatedBy": "ai",
  "candidates": [
    {
      "folderId": "folder_888",
      "folderTitle": "前端工程",
      "rank": 1,
      "reason": "标题与收藏夹说明的主题关键词高度重合",
      "evidenceTags": ["react", "工程化", "typescript"]
    }
  ],
  "skipped": null
}
```

### 字段含义

- `suggestionGroupId`：本次建议的分组 id，也是这次写入 `item_suggestions` 的归组依据
- `generatedBy`：单条与批量成功路径为 `ai`；落库到 `generated_by`，取值与 `schema.js` 的 `suggestionGeneratedBy` 完全一致
- `candidates[].rank`：从 1 开始，和 `item_suggestions.rank` 对齐
- `candidates[].reason`：一句话短理由，面向表格扫读，不写长段推理
- `candidates[].evidenceTags`：命中的依据标签，如关键词、主题重合点
- `skipped`：无法给出建议时为对象，正常时为 `null`

## 5. 无法给出建议时

这类情况**不抛错**，而是返回空候选加一个结构化原因，让界面能明确告诉用户为什么没有建议。

```json
{
  "itemId": "item_987654321",
  "suggestionGroupId": null,
  "generatedAt": "2026-11-02 15:20:00",
  "generatedBy": "ai",
  "candidates": [],
  "skipped": {
    "reason": "no_profile_completed",
    "message": "当前没有填写过收藏夹说明的关键收藏夹，无法生成归位建议"
  }
}
```

| reason                 | 触发条件                                   |
| ---------------------- | ------------------------------------------ |
| `item_not_found`       | 收藏项不存在                               |
| `no_candidate_matched` | Agent 返回无匹配，或候选均无效（含默认夹、排除词、未知 id） |
| `already_in_folder`    | Agent 判定应留在当前收藏夹                         |

`no_profile_completed` 为历史原因码，Agent 路径不再触发。

### LLM 错误（HTTP 非 2xx 响应体）

| error                     | 状态码 | 说明                 |
| ------------------------- | ------ | -------------------- |
| `llm_not_configured`      | 503    | 未配置 API Key       |
| `llm_request_failed`      | 502    | 上游失败或超时       |
| `invalid_classify_response` | 502  | JSON 无法解析或缺字段 |

## 5.1 批量分类

```text
POST /api/items/suggestions/batch
```

Body：

```json
{
  "itemIds": ["item_a", "item_b"],
  "contextContainerId": "folder_3140076935",
  "contextType": "folder"
}
```

- `itemIds` 最多 **20** 条；超出返回 `batch_limit_exceeded`。
- 一次 LLM 调用；解析失败则**整批** `invalid_classify_response`。
- 每条结果 `outcome`：`folder` / `stay` / `no_match` / `no_result`。
- 仅 `outcome=folder` 且 `candidate_folder_id` 合法时写入 `item_suggestions`（每条 1 个候选，`rank=1`）。`stay` / `no_match` / `no_result` 只出现在响应中。
- Agent **不得**选择 `attr = 0` 的默认收藏夹；确认页人工改目标时可选默认夹。

## 6. 和其他接口的边界

### 与 `workspace view` 的关系

`workspace view` 的表格只返回**建议摘要**，不返回完整候选：

```text
suggestionSummary.candidateCount
suggestionSummary.topCandidate
```

完整 3 个候选由本接口按需返回。这样表格不会被建议细节压重。

### 与 `confirm-item-decision` 的关系

本接口**只生成建议**，不改用户决定。
用户点了某个候选才算确认，那一步属于 `confirm-item-decision`，写的是 `item_decisions` 表。

所以这两个用例的职责是分开的：

```text
suggest-item-target     -> 产生候选（item_suggestions）
confirm-item-decision   -> 记录选择（item_decisions）
```

### 与平台的关系

本接口**不调用 B 站**。一期只做本地计算与记录，不移动平台上的收藏项。
真实写回属于二期，落在 Sync Module。

## 7. 一期范围内的刻意简化

1. 单条候选数量固定默认 3；批量每条最多 1 个目标
2. 只返回短理由，不返回评分、权重拆解或长段推理
3. 批量上限 20 条，不做跨页勾选
4. 不做建议缓存复用，每次触发就产生新分组
5. 不返回候选收藏夹的统计信息，界面需要时走 workspace view
6. 不做「无匹配时自动建夹」（见第三段规划）

## 8. 后续兼容点

二期三期扩展时不改顶层结构，只往对象内补字段：

- `candidates[].confidence`
- `candidates[].matchedKeywords`
- `skipped.reason` 增加更细的原因码
- 支持 `POST` 时传 `force: true` 绕过缓存

## 9. 实现落点

| 内容           | 位置                                           |
| -------------- | ---------------------------------------------- |
| 契约与状态枚举 | `src/domain/suggestion.js`                     |
| 用例编排（单条） | `src/application/suggest-item-target.js`     |
| 用例编排（批量） | `src/application/suggest-items-batch.js`     |
| 夹目录组装       | `src/application/agent-classify-catalog.js`  |
| Agent prompt/解析 | `src/domain/agent-classify-*.js`            |
| 排除词否决       | `src/domain/agent-classify-policy.js`        |
| 历史规则匹配     | `src/domain/suggestion-policy.js`（测试/复用） |
| 候选落库       | `src/adapters/db/*` → `item_suggestions`       |
