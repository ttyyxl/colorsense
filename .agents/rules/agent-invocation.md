---
trigger: always_on
description: "强制约束：默认单 Agent 开发、自定义 Agent 手动调用授权边界、防自动委派与额度控制。"
---

# Agent 调用与额度控制规则

## 1. 默认单 Agent 模式（强制）

- 普通开发、Bug 修复、测试执行、自检与代码审查**默认由当前主 Agent 独立完成**。
- **严禁**主 Agent 自动调用自定义 Agent（`planner`、`implementer`、`verifier`）。
- **严禁**自动启动 Swarm、Boost、Teamwork 或其他多 Agent 协作流程。
- **严禁**仅因为任务步骤多、跨前后端或难度高就自行启动多个 Agent。

## 2. 手动调用模式与授权边界

仅当用户在当前消息中**明确点名角色或明确授权多 Agent 组合**时，才允许启动对应自定义 Agent，且**不得扩大调用范围**：

- 仅调用 `planner`：分析并输出方案后即止，不得自行进入开发或核验。
- 仅调用 `implementer`：按用户需求或已有方案开发自检后即止，不得自行启动 `verifier`。
- 仅调用 `verifier`（含对历史开发成果直接核验）：独立核验并输出结论，不得自行启动 `implementer` 修复。
- 双 Agent 工作流（`implementer` → `verifier`）：仅执行“开发 + 独立核验”，不补跑 `planner`。
- 三 Agent 工作流（`planner` → `implementer` → `verifier`）：严格按顺序执行，并在各阶段保持职责边界。

### 授权有效性规则

- **单次授权不延续**：用户某一次授权多 Agent 工作流，不代表后续新任务自动获得授权。
- **误触发拦截**：用户要求“运行测试”“做个自检”“检查一下代码”等常规指令，**不得解释为授权启动 `verifier`**，由当前 Agent 直接完成。
- **禁止无限循环**：`verifier` 发现问题后仅输出修复清单与结论，由用户决定是否继续调用 `implementer` 修复及是否再次调用 `verifier` 复验；严禁主 Agent 自行开启“修复 → 核验 → 再修复”自动循环。

## 3. 额度与上下文控制

- 不默认启用多 Agent；优先使用单 Agent + 精准索引读取完成工作。
- 不引入 Superpowers、第三方插件或额外 Skills，不新增自动化 Hooks。
- 不对简单任务执行完整三阶段流程；已有明确实施方案时不重复做完整需求分析。
- 按“定位 → 局部读取”原则只读必要代码行，避免无关大文件全量扫描。
- 不对未受本次修改影响的既有模块重复执行全仓库测试；按改动风险选择对应核验深度。
- 自定义 Agent 默认使用 `model: inherit`，保留用户当前模型选择，不擅自指定更高费率模型。

## 4. 原生工具与自定义 Agent 区分说明

- Antigravity 内置浏览器能力由平台内部 `browser` subagent 机制驱动，与本项目自定义 Agent（`planner`、`implementer`、`verifier`）的调用限制分属不同机制；主会话仅在用户需要实时浏览器交互或 UI 验收时按需调用，且自定义 Agent 本身不配备 `invoke_subagent`。
- 当前 Antigravity 版本没有可阻止主 Agent 自动委派的 `manualOnly` / `autoInvoke: false` 原生字段，本规则通过 `always_on` 强约束执行；如需技术级彻底阻断子 Agent 委派，可在需要时将 `.agents/agents/*.md` 的 `subagent` 改为 `false` 并改由独立角色会话手动切换。
