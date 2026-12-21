# 同步中心契约

## 1. 目标

独立页面管理**来源全量导入记录**与**写回意图队列**：按时间混排展示；写回侧支持失败重试、冲突「刷新基线并重建」、取消，以及兜底「执行待同步」。顶栏「重新导入」走浏览器 `POST /api/imports`；调度时刻只读展示。

UI 定稿：单列表 Dense table（无多 Tab）。路由 `/sync`。

与 [two-way-sync-design.md](two-way-sync-design.md) 对齐：单串行、保守冲突。  
**产品路径**（工作区改名 / 中心重试 / rebase）入队成功后由前端自动 `POST /run`；同步中心不是改名主路径。

## 2. 路由

### 2.1 列表

```text
GET /api/sync-intents?status=&limit=
```

| Query    | 说明 |
| -------- | ---- |
| `status` | 可选。`pending`（含 `running`）/ `conflict` / `failed` / `history`（`succeeded`+`cancelled`）/ 单状态字面量。缺省=全部 |
| `limit`  | 默认 100 |

`folderTitle` = 意图创建时基线名（列表左列，历史不可变）；`currentFolderTitle` = 当前 `source_folders.title`（活数据）。禁止用活标题充当历史左列。

`items[]` 混排两类行：

| `kind`   | 来源              | `opType`      | 行内动作 |
| -------- | ----------------- | ------------- | -------- |
| `intent` | `sync_intents`    | rename/move…  | 按状态重试/取消/rebase |
| `import` | `import_runs` 全量 | `import_all` | 只读 `—`（再导入仅顶栏） |

导入 `completed` 在列表层映射为 `succeeded`。`status=pending` / `conflict` 查询**不含**导入行。

响应：

```json
{
  "items": [
    {
      "id": "intent_…",
      "opType": "rename_folder",
      "status": "conflict",
      "resolution": null,
      "folderId": "folder_4833716718",
      "folderTitle": "Progress6-测试收藏夹",
      "currentFolderTitle": "Progress6-外部改名",
      "targetTitle": "Progress6-测试收藏夹-冲突验证",
      "baselineTitle": "Progress6-测试收藏夹",
      "attemptCount": 1,
      "lastErrorMessage": "远端标题「…」与基线「…」不一致，已停手",
      "createdAt": "…",
      "updatedAt": "…",
      "finishedAt": "…"
    },
    {
      "id": "intent_…",
      "opType": "move",
      "status": "pending",
      "itemId": "item_12345",
      "itemTitle": "视频标题（入队基线）",
      "folderId": "folder_src",
      "folderTitle": "源收藏夹（基线名）",
      "targetTitle": "目标收藏夹（基线名）"
    }
  ]
}
```

`move` 与 `remove` 行额外返回 `itemId` / `itemTitle`（来自 `baseline_json`，历史不可变）。`move` 的「内容」列是视频标题 + `源夹 → 目标夹`。`remove` 是视频标题 + 源夹，没有目标夹。move 两边都没有时，`lastErrorMessage` 为「源夹和目标夹都没有该视频，请刷新当前收藏夹。」

### 2.2 尝试记录

```text
GET /api/sync-intents/:intentId/attempts
```

```json
{
  "items": [
    {
      "id": "…",
      "attemptNo": 1,
      "status": "conflict",
      "errorCode": "baseline_mismatch",
      "errorMessage": "…",
      "startedAt": "…",
      "finishedAt": "…"
    }
  ]
}
```

### 2.3 入队 / 执行 / 重试 / 取消

```text
POST /api/sync-intents                 # rename_folder 入队（API 不自动执行）
POST /api/sync-intents/run             # 执行全部 pending（FIFO）
POST /api/sync-intents/:intentId/retry # failed → pending
POST /api/sync-intents/:intentId/cancel # pending|conflict → cancelled
```

### 2.4 冲突：刷新基线并重建

```text
POST /api/sync-intents/:intentId/rebase
```

仅 `status=conflict` 且 `op_type=rename_folder`。

顺序：

1. 取消该 conflict intent  
2. 单夹刷新（拉远端元数据进本地，含标题）  
3. 用**原目标 title** 新建 pending `rename_folder`  
4. API **不**自动 `/run`；产品 UI 在 rebase 成功后立刻再调 `/run`

成功：

```json
{
  "ok": true,
  "cancelledIntentId": "intent_…",
  "newIntentId": "intent_…",
  "remoteTitle": "Progress6-外部改名"
}
```

刷新失败：intent 已 cancelled，不建新意图；`4xx/5xx` + `{ error, cancelledIntentId, refresh }`。

非 conflict / 非 rename → `409 intent_not_actionable`。

## 3. 产品路径：自动执行

| 入口 | 行为 |
| --- | --- |
| 工作区「改名并同步」 | `POST /sync-intents` → 关弹窗 → `POST /run` → 页内成功/失败/冲突反馈 |
| 同步中心「重试」 | `POST .../retry` → `POST /run` |
| 同步中心「刷新并重建」 | `POST .../rebase` → `POST /run` |
| 同步中心「执行待同步」 | 仅 `POST /run`（兜底：忙时留下的 pending、导入占用等） |

`run` 返回 `sync_run_already_running` / `import_running`：intent 保持 pending，页内提示稍后到同步中心执行，不报失败。

失败或冲突：`notification` +「去同步中心」；成功：刷新工作区侧栏/当前夹标题。
