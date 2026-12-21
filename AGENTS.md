# Agent 说明

本仓库：B 站收藏后台（`apps/server` + `apps/web`）。契约与进度见 `docs/`。

## Git：原子化 commit

**原则：** 一个 commit 只承载**一条完整、可单独 review、可单独 revert** 的意图。禁止把无关改动（或未请求的顺手改）捆进同一 commit。

**怎么拆：**

1. **按依赖顺序叠 commit**（后一步可依赖前一步，但每步仍要自成一体）  
   例：配置/域模型 → 纯重构（行为不变）→ 应用用例 + 单测 → 路由接线 → 前端 → `docs/` 契约与 `progress.md`。
2. **按层/边界拆**  
   后端与前端分 commit；同一层内「新模块 + 测试」可与「改路由」分开，若路由 commit 能一句话说清且测试已在应用层覆盖。
3. **文档单独 commit**  
   契约、`progress.md` 与代码同一 PR，但用 `docs:` commit，不塞进 `feat(web)`。
4. **勿混入**  
   原型/试验代码、格式化横扫、无关重命名、计划文件（`.cursor/plans/`）——要么不进库，要么独立 `chore`。

**消息格式：** [Conventional Commits](https://www.conventionalcommits.org/)，与现有历史一致，例如 `feat(server): …`、`refactor(server): …`、`docs: …`。 scope 可用迭代号（`feat(6.12):`）或模块名（`feat(server):`），同一 PR 内风格统一即可。

**提交前：** `pnpm test`（server）；若动 web，`pnpm lint` / 相关目录 `tsc`。每个 commit 之后工作树应处于可构建状态；若某步必须中间态才能编译，将该步合并到下一个最小可编译单元，但仍保持「一条意图」。

**大功能分支：** 合并前若已做成一个大 commit，用 `git reset --soft` 按上表拆成多个 commit 再 push（已开 PR 用 `git push --force-with-lease`）。

## 分支（简）

- 较大/有范围的功能：从最新的 `origin/master` 拉 `feat|fix|docs|chore|refactor-MMDD-<short-slug>`，不在 `master` 上直接提交。
- 极小改动（ typo、单文件 docs、跟进同 PR）：可留在当前 feature 分支。

## 其它

- 仅在有明确要求时 `git commit` / `git push` / 开 PR。
- 部署与生产 secret（如 `SCHEDULED_IMPORT_TOKEN`）不进库；口径写在 `docs/*-contract.md`。