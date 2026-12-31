# 单收藏夹刷新契约

## 1. 目标

在不必触发全量导入的前提下，把**某一个收藏夹**的上游快照重新拉进本地，并只对这一夹做软失效。

与 [import-all-contract.md](import-all-contract.md) 的关系：

- 仍创建一条 `import_runs` 记录，便于审计与 `last_seen_import_run_id` 对齐。
- 只读上游；**不**调用任何写接口。
- 单夹普通失败**不参与**该夹软失效（与全量导入一致）。
- 命中 `412` / `429` 时本轮刷新 `failed`，且**不**软失效该夹。

## 2. 路由

```text
POST /api/imports/folders/:folderId/refresh
```

### Path

| 字段       | 说明                                                        |
| ---------- | ----------------------------------------------------------- |
| `folderId` | 本地 `source_folders.id`，如 `folder_3140076935` |

### Body（可选）

```json
{
  "mid": "39640918"
}
```

未传 `mid` 时回落服务端默认账号。

## 3. 响应

### 成功（`200 OK`）

同步执行完毕再返回（单夹耗时可控，前端按钮直接 `loading`）。

```json
{
  "runId": "run_20261204_153001_a1b2c3",
  "folderId": "folder_3140076935",
  "outcome": "ok",
  "itemCount": 42,
  "startedAt": "2026-12-04 15:30:01",
  "finishedAt": "2026-12-04 15:30:05"
}
```

### `outcome` 取值

| outcome     | 含义                                                         |
| ----------- | ------------------------------------------------------------ |
| `ok`        | 拉取成功，且至少有一条归属关系写入本轮 run                   |
| `ok_empty`  | 拉取成功，上游该夹当前无任何收藏项（合法空夹）               |
| `gone`      | 元数据拉取返回 `11010`（内容不存在）：本地将该夹及归属标 `is_active = 0` |
| `failed`    | 该夹拉取失败；**不**对该夹执行软失效，本地旧数据保留         |

限流与鉴权失败时 HTTP 仍为 `200`，用 `outcome` 区分（与导入 run 的 `failed` 语义对齐）；`errorMessage` 为人读文案：

| 场景     | outcome  | `errorMessage` 示例              |
| -------- | -------- | -------------------------------- |
| 鉴权失效 | `failed` | `B站登录失效，已中止刷新：…`     |
| 上游限流 | `failed` | `上游限流，已中止刷新：…`        |
| 网络等   | `failed` | 具体异常信息                     |

### 错误响应

| HTTP | `error`                 | 说明                           |
| ---- | ----------------------- | ------------------------------ |
| 404  | `folder_not_found`      | 本地不存在该收藏夹             |
| 409  | `import_already_running`| 同账号另有导入 / 刷新在跑      |
| 500  | 消息体                  | 未预期服务端错误               |

## 4. Run 记录口径

- `import_runs.status`：`completed`（`ok` / `ok_empty` / 单夹 `failed` 但流程走完）或 `failed`（限流 / 鉴权整轮中止）。
- `folder_count` 固定为 `1`；`item_count` 为本轮写入的归属条数。
- `target_folder_id`：指向被刷新的 `source_folders.id`（仅单夹刷新 run 填写）。
- 全量导入 run 的 `target_folder_id` 为 `NULL`。

## 5. 软失效范围

仅当 `outcome` 为 `ok` 或 `ok_empty` 时，对该 `folder_id` 下 `last_seen_import_run_id != 本轮 runId` 且 `is_active = 1` 的 `source_folder_items` 置 `is_active = 0`。

`outcome = failed` 时不更新任何 `is_active`。