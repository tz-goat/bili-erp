# 项目实施进度

> 这份文档只回答一个问题：**现在做到哪了**。
> 计划与边界看 [project-plan.md](file:///Users/dateng/pl-dashboard-2610/docs/project-plan.md)。
> 来源同步与整理边界看 [source-sync-and-organization-boundary.md](file:///Users/dateng/pl-dashboard-2610/docs/source-sync-and-organization-boundary.md)，写回与双向同步看 [two-way-sync-design.md](file:///Users/dateng/pl-dashboard-2610/docs/two-way-sync-design.md)。
> 最后更新：2027-01-01

## 0. 怎么用

- 状态只有三种：`未开始` / `部分` / `完成`
- 分「契约 / 后端 / 前端」三栏记录，因为**契约写完不等于能力可用**
- 完成一步就把对应格子改成 `完成`，提交信息里带上步骤编号（如 `1.10`）
- 契约栏指 `docs/*-contract.md`，后端栏指 `apps/server/src`，前端栏指 React 工程

## 1. 总览

| 阶段   | 范围                       | 状态                                                                       |
| ------ | -------------------------- | -------------------------------------------------------------------------- |
| 前置   | 版本控制基线、凭据清理     | 完成                                                                       |
| 迭代 1 | 前后端分家底座与初始化流程 | 部分（后端链路已闭环，前端初始化流程与工作区骨架已就绪）                   |
| 迭代 2 | 工作区主链路与稍后再看池   | 完成（2.1–2.8；2.6 含导入 / 读路径 / 本地 transfer，不做 defer） |
| 迭代 3 | 归位建议闭环与稳定性打磨   | 部分（Agent 单条/批量分类 + 工作区批量移动已就绪）                         |
| 探索 V1 | 找回收藏、重温与限时播放队列 | 部分（E.3 开发中，见 `feat-0101-explore-search`） |

**当前节点：E.3 手动组队与原生连播。** `/` 为探索入口；E.1.5 实播顺序已确认（`B → D → A`）。

**整理主线：** 工作区多选「Agent 分类」最多 20 条；单条归位建议走 DeepSeek；未配置 Key 不回退规则。第三段（无匹配自动建夹）未做。

### 1.1 探索 V1

[探索契约](explore-contract.md) 已确定产品行为；E.2 HTTP 见契约 §5.1。Agent 流式字段仍待定。下表「契约」列指对应步骤的接口契约是否落库。

| #   | 步骤                                          | 契约   | 后端   | 前端   |
| --- | --------------------------------------------- | ------ | ------ | ------ |
| E.1 | 交互原型（真实收藏样本、模拟 Agent）          | —      | —      | 完成（仅原型） |
| E.1.5 | 原生连播技术验证                            | 完成   | —      | — |
| E.2 | 探索首页、全局静态搜索、每日重温              | 完成   | 完成   | 完成   |
| E.3 | 手动组队、差集同步与原生连播                  | 完成   | 完成   | 完成   |
| E.4 | Agent 自然语言搜索、只读工具、多轮检索与流式反馈 | 未开始 | 未开始 | 未开始 |
| E.5 | 限时播放队列、智能编排与约束校验              | 未开始 | 未开始 | 未开始 |
| E.6 | 局部替换、锁定、多轮调整与恢复当前队列        | 未开始 | 未开始 | 未开始 |

E.1 三版原型归档在 `feat-0101-explore-prototype`（`d1b89e1`）。E.1.5 目前的证据：

- 用户实测收藏夹直达与顺序连播可用，队尾循环可接受。时长预算只约束一轮。
- 离线演算通过：5 条视频的所有有序子集作为初始状态、非空有序子集作为目标，共 105,950 对。假设新增项置顶，检查差集增删、顺序判断和首次添加后重试；不代表平台行为。
- 真实私密测试夹验证通过：创建、添加、批量移除、仅调序、差集更新、中断后重读、重复提交零写入。收藏夹与播单接口顺序一致，原夹成员、顺序和收藏时间未变。详见[探索契约 §4.5](explore-contract.md#45-e15-真实账号验证记录2027-01-01)。
- 实播确认：原生播放器按测试夹顺序 `B → D → A` 连播（单轮 6:07），队尾循环可接受。正式产品使用新建「今日放映」夹，不复用 E.1.5 测试夹。

## 2. 前置：版本控制基线

验收标准：存在可回退的基线提交，且凭据文件被正确忽略。

| #   | 步骤                                   | 状态                                   |
| --- | -------------------------------------- | -------------------------------------- |
| 0.1 | 建立版本控制基线提交                   | 完成                                   |
| 0.2 | 忽略 `.env`、本地数据库、`.trae/`      | 完成                                   |
| 0.3 | 忽略 SQLite WAL 伴生文件               | 完成                                   |
| 0.4 | 移除误提交的凭据文件 `views/test.json` | 完成（历史提交中仍存在，未做历史清理） |

## 3. 迭代 1：前后端分家底座与初始化流程

验收标准：完成全量导入 → 勾选关键收藏夹 → 录入 `收藏夹说明` → 进入 `工作区`，且刷新后数据不丢失。

### 3.1 后端底座

| #   | 步骤                                                                                                                                                                                           | 契约 | 后端   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| 1.1 | 目录分层与依赖方向（adapters / application / domain / http / routes）                                                                                                                          | —    | 完成   |
| 1.2 | SQLite 连接、建表、事务封装                                                                                                                                                                    | —    | 完成   |
| 1.3 | 来源数据 schema（`source_folders` / `source_items` / `source_folder_items` / `import_runs` / `source_watch_later_items`）                                                                      | —    | 完成   |
| 1.4 | 本地增强表 schema（`key_folders` / `folder_profiles` / `item_decisions` / `item_suggestions` / `watch_later_state`）；`item_sync_status` 已删，同步状态由 `sync_intents` 派生 | —    | 完成   |
| 1.5 | 环境变量与 B 站请求适配（含 `SESSDATA` 注入）                                                                                                                                                  | —    | 完成   |
| 1.6 | `domain/` 8 个契约文件填入真实业务逻辑                                                                                                                                                         | 已定 | 未开始 |

### 3.2 全量导入

| #    | 步骤                                                       | 契约 | 后端 | 前端 |
| ---- | ---------------------------------------------------------- | ---- | ---- | ---- |
| 1.7  | `POST /api/imports` 启动导入 run                           | 已定 | 完成 | 完成 |
| 1.8  | `GET /api/imports/:runId` 与 `/latest` 状态查询            | 已定 | 完成 | 完成 |
| 1.9  | 分页拉取（含收藏夹级有限并发与分页兜底）、去重落库、软失效 | 已定 | 完成 | —    |
| 1.10 | 冷启动判定（从未导入过 vs 已导入过）                       | 已定 | 完成 | 完成 |

### 3.3 读路径（工作区左栏与右栏）

| #    | 步骤                                              | 契约 | 后端 | 前端 |
| ---- | ------------------------------------------------- | ---- | ---- | ---- |
| 1.11 | `GET /api/workspace/sidebar` 左栏导航             | 已定 | 完成 | 完成 |
| 1.12 | `GET /api/workspace/containers/:id/view` 右栏明细 | 已定 | 完成 | 完成 |

### 3.4 初始化写入

| #    | 步骤                                                   | 契约 | 后端 | 前端 |
| ---- | ------------------------------------------------------ | ---- | ---- | ---- |
| 1.13 | `POST /api/key-folders` 提交关键收藏夹集合             | 已定 | 完成 | 完成 |
| 1.14 | `PUT /api/folder-profiles/:folderId` 录入 `收藏夹说明` | 已定 | 完成 | 完成 |

### 3.5 前端工程

| #    | 步骤                                    | 状态 |
| ---- | --------------------------------------- | ---- |
| 1.15 | React + Ant Design 工程脚手架           | 完成 |
| 1.16 | `工作区` 双栏基础布局                   | 完成 |
| 1.17 | 冷启动引导 → 导入进度 → 初始化表单 串联 | 完成 |

## 4. 迭代 2：工作区主链路与稍后再看池

前置：迭代 1 的读路径（1.11 / 1.12）完成，否则没有可渲染的数据。

| #   | 步骤                                                   | 契约 | 后端   | 前端   |
| --- | ------------------------------------------------------ | ---- | ------ | ------ |
| 2.1 | 左栏三分区：`稍后再看池` / `关键收藏夹` / `普通收藏夹` | 已定 | 完成   | 完成   |
| 2.2 | 右侧收藏项表格（含 `intro` 两行截断）                  | —    | 完成   | 完成   |
| 2.3 | 容器级轻量统计                                         | —    | 完成   | 完成   |
| 2.4 | `POST /api/items/:itemId/suggestions` 按需生成建议     | 已定 | 完成   | 完成   |
| 2.5 | `PUT /api/items/:itemId/decision/confirm` 确认目标收藏夹 | 已定 | 完成   | 完成   |
| 2.6 | 稍后再看：`scope=all` 导入 + 读路径 + `PUT .../transfer`（不做 defer） | 已定 | 完成   | 完成   |
| 2.7 | 收藏项表格服务端排序（时长 / 发布时间 / 收藏时间）     | 已定 | 完成   | 完成   |
| 2.8 | 左栏收藏夹搜索（纯前端标题过滤）                       | —    | —      | 完成   |

## 5. 迭代 3：归位建议闭环与稳定性打磨

| #   | 步骤                                                                          | 状态   |
| --- | ----------------------------------------------------------------------------- | ------ |
| 3.1 | 3 个候选收藏夹 + 短理由 + 命中依据标签                                        | 完成   |
| 3.2 | 关键收藏夹必须先填完说明才参与建议                                            | 搁置（Agent 路径改为全夹候选 + 词表加权） |
| 3.3 | Agent 单条建议 + 批量分类（≤20）+ 确认后 move                                 | 完成   |
| 3.3b | 工作区当前页多选批量移动（人工）                                             | 完成   |
| 3.4 | 错误提示、空态、异常链路打磨                                                  | 未开始 |

## 5.5 B 站扫码登录（第 6 节前置）

| #    | 步骤                                                                 | 契约 | 后端 | 前端 |
| ---- | -------------------------------------------------------------------- | ---- | ---- | ---- |
| 5.5.1 | 扫码登录：`/api/bili-auth`、凭据文件 `data/bili-credentials.json`、`-101`/`-111` 锁定 | — | 完成 | 完成 |
| 5.5.2 | 顶栏「更新登录」、认证红叉、二维码弹窗（初始化与工作区共用）           | —    | —    | 完成 |

## 6. 导入与同步（跨迭代）

> 导入侧边界口径见 [source-sync-and-organization-boundary.md](file:///Users/dateng/pl-dashboard-2610/docs/source-sync-and-organization-boundary.md)，写回与双向同步落地设计见 [two-way-sync-design.md](file:///Users/dateng/pl-dashboard-2610/docs/two-way-sync-design.md)。

| #   | 步骤                                                          | 契约 | 后端   | 前端   |
| --- | ------------------------------------------------------------- | ---- | ------ | ------ |
| 6.1 | 单收藏夹刷新（`POST /api/imports/folders/:folderId/refresh`） | 已定 | 完成 | 完成 |
| 6.2 | 刷新结果可见，区分「空夹」与「刷新失败」                      | 已定 | 完成 | 完成 |
| 6.3 | 写回同步状态模型：`sync_intents` / `sync_attempts` schema（含原迭代 3.3） | 已定 | 完成 | — |
| 6.4 | 只读叠加：列表按 `source` 事实渲染 + 意图标记                 | 已定 | 完成 | 完成 |
| 6.5 | 写回执行器：单串行、FIFO、显式触发、保守重试（首个 op：`rename_folder`；后端 mock 测试通过；测试收藏夹真机改名 + 改回已验证） | 已定 | 完成 | —      |
| 6.6 | 同步中心页（Dense table 单列表；`/sync`；冲突可 rebase） | 已定 | 完成 | 完成 |
| 6.7 | 废弃 `item_sync_status`，`workspace-view.sync` 改为意图派生；迁移 `DROP TABLE` | 已定 | 完成 | —      |
| 6.8 | 单条 `move`：`POST /sync-intents`（`opType=move`）+ 执行器 + 工作区「移动并同步」 | 已定 | 完成 | 完成 |
| 6.9 | 导入/刷新成功后复核 pending 意图（对照 `source_*`，过期标 `conflict`；remove 不转 conflict） | 已定 | 完成 | —      |
| 6.10 | 单条 `remove`：`POST /sync-intents`（`opType=remove`）+ 执行器 + 工作区「移出并同步」 | 已定 | 完成 | 完成 |
| 6.11 | 收藏夹内采用：候选排除当前夹；采用后入队 `move` 并 `/run` | 已定 | 完成 | 完成 |
| 6.12 | 定时全量导入：`scheduled` + `schedule` + 同步中心混排与顶栏 | 已定 | 完成 | 完成 |

## 7. 口径说明

- `domain/` 下现有 8 个文件**只有契约常量，没有业务逻辑**，所以不计入「后端完成」
- 旧原型 [app.js](file:///Users/dateng/pl-dashboard-2610/app.js) 作为回退基线保留，不计入新架构进度
- 「契约已定」只代表接口形状确定，不代表任何可运行能力
- **左栏排序**：已实证平台顺序会变（新建收藏夹会插到第 2 位），因此补了 `source_folders.sort_order`，导入时记录平台返回下标，左栏据此排序
- **单夹失败的软失效例外**：本轮拉取失败的收藏夹不参与软失效，避免一次网络抖动把整夹内容清空
- **上游限流即中止**：`resource/list` 出现 `412`/`429` 时整轮导入直接 `failed`，剩余收藏夹短路不再发请求，避免在已被限流的端点上继续加压
- **右栏 view 的实现口径**：一期只支持 `folder` 容器；时间字段返回本地时间 `YYYY-MM-DD HH:mm:ss`；`stats` 是容器级不随 `keyword` 变化；建议摘要按 item 级取最新分组
- **容器级统计呈现口径**：右栏头部统计为收藏项 / 待确认 / 已确认 / 已生成建议。暂不处理已删除。
- **右栏排序口径**：`SORT_COLUMNS` 白名单为 `fav_time` / `publish_time` / `duration` / `title`；三列排序全部走服务端（列头只声明 `sorter: true` + 受控 `sortOrder`，不给比较函数，否则只排当前页且时长按 `MM:SS` 文本比较不是数值序）；初始与「取消排序」均为 UI 无状态（列头无箭头），请求不带 sort 参数、由后端回落 `fav_time desc`；换排序时页码回到第一页
- **右栏查询一致性口径**：`useWorkspaceView` 用 `page|keyword|sortBy|sortOrder` 拼成 `queryKey`。夹内搜索走服务端 `keyword`（标题 / UP 主）
- **左栏搜索口径**：纯前端标题过滤（大小写不敏感），不给 `GET /api/workspace/sidebar` 加 query 参数，因此与 [workspace-sidebar-contract.md](file:///Users/dateng/pl-dashboard-2610/docs/workspace-sidebar-contract.md) §2「左栏不承担搜索」不冲突；搜索时隐藏过滤后为空的分区，全空则显示空态；被过滤掉的当前选中项不自动切换
- **词表编辑口径**：匹配只用 `includeTopics`，排除用 `excludeTopics`。`keywords` 已从模型和表结构删除。
- **整理闭环口径**：`POST .../suggestions` 写建议，`PUT .../decision/confirm` 写确认。没有暂不处理。
- **稍后再看口径**：导入默认 `scope=all`（收藏夹 + toview）；左栏 / 右栏只展示 pending；`PUT .../transfer` 只写 `watch_later_state`，不写回 B 站、不写 `source_folder_items`；本期不做 `defer`。
- **前端工程形态**：pnpm workspace（`apps/*`），根目录统一 `pnpm install` 与 lockfile；`apps/web` 用 Vite + React 19 + antd 6 + TypeScript（strict），开发期 `/api` 由 Vite proxy 透传到 `localhost:3001`，前端一律写相对路径以避开 CORS
- **工作区选中态口径**：默认选中用 `pickedContainerId ?? sidebar.defaultContainerId` 在渲染期收口，不用 `useEffect` 回写默认值——避免用户已点选后被 effect 覆盖的竞态；1.16 右栏只渲染容器头部与占位，不提前请求 `container view`
- **冷启动判定口径**：直接复用 `GET /api/imports/latest`；`404` 视为从未导入过，其余状态都视为已有导入记录，不额外新增初始化状态接口；1.17 已按此把首页串成「导入 → 关键收藏夹 → 收藏夹说明 → 工作区」
- **初始化分流优先级**：先看本地是否已有来源收藏夹，再看最近一次导入状态。这样最近一次导入恰好 `running` / `failed` 时，不会把已经可读的工作区误拦在外面
- **收藏夹说明完成态口径**：`purpose.trim()` 非空即完成。Agent 只草拟 `includeTopics` / `excludeTopics`。
- **初始化表单边界**：表单提交时仍走现有 `PUT /api/folder-profiles/:folderId`，结构化字段统一传空值，避免此刻推翻接口结构
- **写回与同步口径**：B 站为主权来源；一切写回先落成 `sync_intents`，人工触发、单串行、保守冲突；`pending` 意图只做只读叠加，不写进 `source_*`；`item_sync_status` 废弃，同步状态由意图派生（见 [two-way-sync-design.md](file:///Users/dateng/pl-dashboard-2610/docs/two-way-sync-design.md)）
- **move 执行前探测口径**：POST 前先查源夹是否仍含该视频；不在源夹才查目标夹。源夹与目标夹都没有时标 `conflict`、不 POST（避免 B 站对已删视频仍返回 `code=0` 时本地误标成功）。`11010` 与网络重试后再探测。
- **工作区「移动并同步」口径**：入队前不刷新整夹，只查本地 `is_active`。两边都没有时 `conflict` 且不改归属；通知与同步中心原因列为「源夹和目标夹都没有该视频，请刷新当前收藏夹」。手动刷新按钮仍在。
- **单条 remove 口径**：收藏夹行内「取消收藏并同步」，稍后再看不做 B 站 remove。执行前只翻源夹；还在则 `batch-del`，`code=0` 或 `11010` 后关本地归属。源夹已无该视频当成功，同样关本地归属。失败去同步中心重试。导入/刷新不把 remove 转成 `conflict`。
- **move 成功写收藏时间口径**：`applyMoveSuccessToSource` 为目标夹 membership 写入当前 `source_fav_time`（ISO），默认倒序可见；单夹刷新后用 B 站 `fav_time` 覆盖。
- **工作区行操作口径**：关键收藏夹与普通收藏夹同一套右栏（整理状态 + 移动 / 取消收藏 / 归位建议）；右栏不再展示「同步标记」「建议摘要」与禁用「含待同步」开关。`no_candidate_matched` 与 `already_in_folder` 时只 `warning`，不开归位建议弹窗。
- **采用并移动口径**：收藏夹上下文的候选不含当前夹。只有当前夹命中视为分类正确。点「采用」先写 `item_decisions`，再入队 `move` 并 `/run`。入队失败保留决定，可再点行内「移动」。稍后再看没有归位建议。
- **Agent 分类口径**：`POST .../suggestions` 与 `POST .../suggestions/batch` 走 DeepSeek。user prompt 为 JSON。样本跳过「已失效视频」；无词表最多 8 条，已有 `includeTopics` 最多 3 条；空样本省略。`exclude_topics` 服务端否决且不进 prompt。批量目录只含本批可选夹，默认夹不可作 Agent 目标。`stay`/`no_match` 不入队；确认页可改目标（含默认夹）。未配置 `OPENAI_API_KEY` 返回 503，人工「移动」不受影响。
- **批量移动口径**：工作区当前页多选（翻页清空勾选），确认后逐条 `move` 入队并 `/run`；入队成功即 toast「已入队 N 条，开始同步」。
- **定时导入口径**：`SCHEDULED_IMPORT_AT` + `TZ` 算 `nextAt`；`SCHEDULED_IMPORT_TOKEN` 保护 `POST /api/imports/scheduled`。该 POST 挂在 Basic Auth 之前，只认 Bearer；`GET /schedule` 与浏览器导入仍走 Basic。同步中心 `GET /api/sync-intents` 混排全量 `import_runs`（`target_folder_id` 为空）；`pending`/`conflict` 筛掉导入行。顶栏蓝色「重新导入」= 浏览器 `POST /api/imports`；⏱ 仅 hover 信息。
- **稍后再看删除口径**：`PUT /api/watch-later/:itemId/remove` 只写 `watch_later_state.status = removed`，不改 `source_*`、不写 B 站；待处理列表仍只展示 `pending`。
- **写接口真机口径（6.5）**：`folder/edit` 只下发 `media_id` / `title` / `intro` / `csrf` / `platform`，省略 `cover` 与 `privacy`。在测试收藏夹（`4833716718`）上实测改名后，`intro`、`attr`、`cover`、`media_count` 均未变化，说明省略这两个字段不会清空。仅对该夹验证过，其它收藏夹未覆盖。
- **单夹刷新元数据口径**：`POST /api/imports/folders/:id/refresh` 先拉取远端收藏夹元数据（标题等）再拉收藏项；元数据拉取失败判 `failed` 且不软失效。远端改名会刷新进本地 `source_folders.title`。
- **冲突恢复口径（保守策略）**：远端标题 ≠ 基线时 intent 置 `conflict` 并停手，不自动覆盖。恢复流程为：刷新单夹拉到远端标题 → 取消冲突 intent → 以新基线重建改名 intent → 执行。真机已在测试收藏夹上走通一遍。
- **同步中心 UI 口径（6.6）**：独立路由 `/sync`（React Router）；单列表 Dense table（原型 A），无多 Tab；「执行待同步」作兜底。冲突行 `POST .../rebase` 后由前端自动 `/run`。工作区「改名并同步」：入队后关弹窗并自动 `/run`，成功/失败/冲突页内反馈；失败去同步中心重试。API 创建仍只入队。契约见 [sync-center-contract.md](file:///Users/dateng/pl-dashboard-2610/docs/sync-center-contract.md)。原型变体留在分支 `1207-prototype-sync-center`。
- **B 站登录态口径**：扫码整段 Cookie 写入 `data/bili-credentials.json` 后优先于 `.env`；`-101`/`-111` 置进程内锁定并返回 `bili_auth_required`；扫码成功不解锁前不自动续跑导入；操作历史日志由 6.6 `sync_attempts` 承载，不单开 ERP 日志页
