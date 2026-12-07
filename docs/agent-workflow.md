# ColorSense 成员 C 轻量级 Agent 开发与独立核验工作流指南

本工作流旨在不破坏现有业务代码、测试与文档的前提下，为 ColorSense 成员 C 模块提供**默认单 Agent 省额度运行**与**按需触发开发—核验分离**的双模式开发体系。

---

## 1. 配置文件结构与职责

| 文件路径 | 加载机制 | 职责说明 |
|---|---|---|
| [AGENTS.md](../AGENTS.md) | 根目录常驻规则 | 项目真实技术栈（CloudBase Auth + PostgREST）、常用命令、成员 C 与 A/B/D 边界、资料索引与安全红线 |
| [.agents/rules/agent-invocation.md](../.agents/rules/agent-invocation.md) | `trigger: always_on` | 默认单 Agent 模式、手动调用授权边界、禁止自动委派/无限循环与额度控制 |
| [.agents/rules/member-c-development.md](../.agents/rules/member-c-development.md) | `trigger: model_decision` | 成员 C 存量成果索引、模块边界、API 契约、首页 `/` 冰蓝视觉规范与媒体/CloudBase 安全要求 |
| [.agents/rules/verification-standard.md](../.agents/rules/verification-standard.md) | `trigger: model_decision` | 独立核验防偏差流程、按风险分层测试、真实 Chrome E2E 与 CDP 测试环境主规范（查找优先级、端口复用、12 条强制约束）、历史证据区分与三级结论标准 |
| [.agents/agents/planner.md](../.agents/agents/planner.md) | 自定义 Agent（`planner`） | 需求与开发规划员（只读），输出 7 项精简开发与验收方案 |
| [.agents/agents/implementer.md](../.agents/agents/implementer.md) | 自定义 Agent（`implementer`） | 成员 C 开发工程师，实施编码、补测试与开发自检 |
| [.agents/agents/verifier.md](../.agents/agents/verifier.md) | 自定义 Agent（`verifier`） | 独立核验员，独立上下文审查 Diff、契约、权限与测试，输出 `[accepted]` / `[rejected]` / `[blocked]` |
| [docs/agent-workflow.md](./agent-workflow.md) | 使用说明文档 | 工作流操作指引、技术边界透明披露与首次手动验证清单 |

---

## 2. 三个自定义 Agent 的职责与权限对照

| 角色 | 文件名 | `model` | `mainAgent` / `subagent` | `commandExecutionPolicy` | `tools` 白名单 | 写入代码能力 |
|---|---|---|---|---|---|---|
| **Planner**（规划员） | `planner.md` | `inherit` | `true` / `true` | `off`（命令逐条确认） | `read_file`, `run_command`, `manage_task`, `search_web`, `send_message` | 无写文件工具，只读 |
| **Implementer**（开发员） | `implementer.md` | `inherit` | `true` / `true` | `sandbox`（沙箱自动执行） | `read_file`, `write_file`, `edit_file`, `run_command`, `manage_task`, `search_web`, `send_message` | 可在成员 C 范围修改 |
| **Verifier**（核验员） | `verifier.md` | `inherit` | `true` / `true` | `off`（命令逐条确认） | `read_file`, `run_command`, `manage_task`, `search_web`, `send_message` | 无写文件工具；严禁改业务代码与原有测试 |

> 模型策略：三者均设为 `model: inherit`，默认沿用用户当前会话所选模型，避免自动升级高成本模型消耗额度。

---

## 3. 日常使用模式

### 3.1 普通单 Agent 模式（默认推荐，最省额度）

日常提问、代码阅读、小范围 Bug 修复、补写单测或运行检查，**直接正常对话即可**。主 Agent 将独立完成，**不会**自动派生 `planner`、`implementer` 或 `verifier`。

- 示例：`帮我检查 src/app/community/page.tsx 的筛选参数边界，并只跑一次 npm run test:member-c。`
- 注意：要求“运行测试”“做个自检”“检查代码”均由主 Agent 直接完成，不会触发 `verifier`。

### 3.2 按需手动调用单个 Agent

仅在用户**明确点名角色**时调用对应 Agent：

- **仅调用 Planner 分析规划**：
  - 提示词示例：`请只调用 planner，分析如何在不破坏现有 C03/C08 接口的前提下支持帖子 Tag 多选组合过滤，输出方案后停止，不要写代码。`
  - 或在 Antigravity 独立会话中通过 `/agents` / 角色选择器切换为 `planner`。
- **仅调用 Implementer 开发**：
  - 提示词示例：`请只调用 implementer，按 docs/member-c/02-api-contract.md 修复 /api/me/notifications 分页边界并完成开发自检，不要调用 verifier。`
- **仅调用 Verifier 核验已有/历史成果**：
  - 提示词示例：`请只调用 verifier，独立核验最近一次对社区首页瀑布流与受控媒体接口的修改（或历史提交 52d0acd 的双会话隔离），给出 [accepted]/[rejected]/[blocked] 结论。`

### 3.3 双 Agent 工作流（`Implementer → Verifier`）

适合需求本身非常清晰、无需重复规划，但需要开发与独立核验分离的任务：

- 提示词示例：`请按双 Agent 工作流执行（implementer -> verifier，跳过 planner）：先由 implementer 修复个人中心驳回原因提示折行问题并自检；完成后由 verifier 在独立上下文核验并输出结论。`

### 3.4 完整三 Agent 工作流（`Planner → Implementer → Verifier`）

仅用于高风险、跨页面/接口或涉及鉴权状态机的改动，且必须由用户在当次明确授权：

- 提示词示例：`请按三 Agent 工作流（planner -> implementer -> verifier）执行本次任务：<任务描述>。每阶段各司其职，verifier 给出修复清单后停下交由我决定下一步。`

> 重要约束：单次多 Agent 授权仅对当前任务生效，不会延续到后续新消息；若 `verifier` 返回 `[rejected]` 并列出修复清单，由用户决定是否再次调用 `implementer` 修复，严禁自动无限循环。

---

## 4. 当前 Antigravity 版本的能力与实际技术限制（如实说明）

1. **防自动委派的技术边界**：
   - 当前 Antigravity 规范**不存在** `manualOnly` 或 `autoInvoke: false` 等原生禁用字段。
   - 本配置将 `subagent: true` 与 `mainAgent: true` 同时开启以兼容用户在同一会话内手动授权调用，防主 Agent 擅自委派依赖 `.agents/rules/agent-invocation.md`（`always_on`）与角色 `description` 约束。
   - **更严格的替代方案**：如果希望从运行时彻底禁止主 Agent 通过 `invoke_subagent` 派生自定义角色，可将 `.agents/agents/{planner,implementer,verifier}.md` 中的 `subagent: true` 改为 `subagent: false`，以后仅通过 Antigravity UI 角色切换、CLI `/agents` 或 `agy --agent <name>` 开启独立角色会话来手动使用。
2. **Verifier 只读权限的技术边界**：
   - `verifier.md` 的 `tools` 白名单已移除 `write_file` 与 `edit_file`，使其无法直接调用文件写入/编辑工具；但为执行测试与 `git diff`，必须保留 `run_command`。
   - 由于标准终端命令在工作区目录内具有读写权限，**仅靠 Frontmatter 无法实现操作系统级的绝对工作区只读锁定**（提示词禁止写入可被恶意/异常命令绕过）。
   - 本工作流采用三重缓解措施：① 设置 `commandExecutionPolicy: off`（Verifier 执行每条命令前强制人工审批）；② 角色提示词严禁通过终端修改业务代码与既有测试；③ 核验结束后由用户或主会话通过 `git status` / `git diff` 确认工作区未被篡改。
3. **原生浏览器工具与自定义 Agent 调用限制的区别**：
   - Antigravity 内置浏览器操作能力在平台底层由内置 `browser` subagent 执行，与本项目自定义的 `planner` / `implementer` / `verifier` 调用限制**相互独立**。
   - 本项目三个自定义 Agent 均未配置 `invoke_subagent` 工具，不会自行派生子 Agent；当 Verifier 需要执行多角色真实浏览器 E2E 验收时，可通过 `run_command` 运行本地 Chrome DevTools Protocol（CDP）验收脚本（需人工确认命令），或由用户在主会话显式触发浏览器验收。Chrome 可执行文件查找优先级（`CHROME_EXECUTABLE_PATH` / 不提交 Git 的 `.tools/chrome-local.json` / `%LOCALAPPDATA%` 等）、回环 CDP 端口核实复用（`/json/version`、`/json/list` 与 `9231`/`9232`/`9235`/`9237`）、沙盒受限与脚本错误的区分报告以及 12 条强制验收约束，统一以 [.agents/rules/verification-standard.md](../.agents/rules/verification-standard.md) 为主规范来源。

---

## 5. 成员 C 当前存量状态总览（复用现有报告，不重跑）

- **已完成且已有测试证据**：`C01–C09`、独立管理员认证（`/admin`、`/admin/login`、`/moderation`）、`local_dev_only` 安全多图上传与权限代理、极简发帖与 UID 隔离草稿、瀑布流与详情轮播、一键收藏、个人中心、双会话隔离与首页冰蓝视觉统一（证据见 [06-delivery-report.md](./member-c/06-delivery-report.md)、[ux-implementation/04-chrome-e2e-regression-report.md](./member-c/ux-implementation/04-chrome-e2e-regression-report.md)、[ui-style-unification/04-regression-test-report.md](./member-c/ui-style-unification/04-regression-test-report.md)）。
- **部分实现 / 待联调**：`/api/me/dashboard` 已实盘读取衣橱/诊断/穿搭记录，B 草稿箱、A 心愿单、D 社交账号状态保持 `pending_integration`；C→B 人设消费、B/D→C 快照发布、C↔A 复刻闭环、D→C 对象存储替换待跨成员实盘联调。
- **未开发（待排期）**：`C10`（运营看板、多套人设、授权渠道统计）维持待确认排期。

---

## 6. 首次手动验证清单（待用户按需验证，本轮未自动执行）

由于本轮配置严格禁止未经授权启动自定义 Agent，以下运行态行为需由您在日常使用时首次手动验证：

1. **单 Agent 默认不委派验证**：发送一条普通开发或测试请求（如“查看 `src/app/me/page.tsx` 并运行 `npm run test:member-c`”），确认主 Agent 直接执行且未调用 `planner`/`implementer`/`verifier`。
2. **自定义 Agent 发现验证**：在 Antigravity 面板或新会话中检查是否识别 `planner`、`implementer`、`verifier` 三个角色及 `AGENTS.md` / `.agents/rules/*`。
3. **只读与审批隔离验证**：手动调用一次 `verifier` 对任意历史文件做只读核验，确认其没有 `write_file`/`edit_file` 权限，且执行命令前会按 `commandExecutionPolicy: off` 请求人工确认。
4. **手动多 Agent 边界验证**：显式调用 `planner` 分析一个小需求并要求“仅规划不开发”，确认其在输出 7 项规划后即停止，不自动推进到 `implementer`。
