---
trigger: model_decision
description: "独立核验、测试分层、真实 Chrome E2E、证据真实性、历史证据复用及 Verifier 验收结论标准。"
---

# ColorSense 成员 C 独立核验标准

## 1. 独立核验与防偏差原则

- 核验必须在独立视角下进行：先直接阅读用户原始需求、验收标准、相关源码与真实 `git diff`（`git status` / `git diff`），形成独立判断后，再对照 `implementer` 的开发报告与自检声明。
- 严禁未经核对直接采信开发报告中的文件路径、行号、命令输出或“全部通过”结论。

## 2. 按风险分层的核验策略（控制额度）

不默认重跑全仓库全部测试，依据改动影响面选择最小充分核验组合：

1. **静态基线（代码改动必查）**：
   - `npx --no-install tsc --noEmit`、`npm run lint`、`git diff --check`。
2. **成员 C 领域与接口单测（成员 C 逻辑改动必查）**：
   - `npm run test:member-c`（或针对特定测试文件加全局核验），检查覆盖度与边界条件。
3. **跨模块与构建核验（触及公共类型/路由/依赖/样式配置时）**：
   - 补跑受影响的 `tests/*.test.ts` 或 `npm run test:offline`、`npm run build`。
4. **真实 Chrome E2E 核验（触及 UI 交互、媒体上传、鉴权隔离、多角色状态流转时按需执行）**：
   - 参照 `docs/member-c/ux-implementation/04-chrome-e2e-regression-report.md` 与 `ui-style-unification/04-regression-test-report.md` 的标准：使用多独立 Chrome Profile（游客 / 用户 A / 用户 B / 审核员或管理员）验证真实链路、响应式无横向溢出、Console Error = 0、非预期 5xx = 0。
   - 执行真实 Chrome E2E 时必须严格遵守下文第 3 节《真实 Chrome 浏览器与 CDP 测试环境规范》。
   - 如执行了真库或本地写操作测试，结束后必须清理产生的测试帖子、互动、临时管理员账号与本地测试上传图片，并复核库表基线，同时保留可复用的 QA Profile 与登录会话。

## 3. 真实 Chrome 浏览器与 CDP 测试环境规范

本节为 ColorSense 仓库真实 Chrome E2E 与 CDP 测试环境的主规范来源。

### 3.1 Chrome 可执行文件查找优先级

1. 本地显式配置的环境变量：`CHROME_EXECUTABLE_PATH`
2. 不提交 Git 的本机专属配置文件（如 `.tools/chrome-local.json` 中的 `chromeExecutablePath`，用于保存当前开发环境已知绝对路径；严禁将含本机用户名的绝对路径硬编码到公共规范或测试脚本中）
3. `%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe`（Windows 当前用户级 Chrome 安装路径）
4. `%ProgramFiles%\Google\Chrome\Application\chrome.exe`
5. `%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe`
6. Windows 注册表（`HKCU/HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe`）、当前运行中的 `chrome.exe` 进程路径及 `PATH` 环境变量。

> 判定要求：不得仅因默认安装路径（`Program Files`）或 `PATH` 中找不到 Chrome 就判定本机未安装 Chrome；公共规范使用环境变量及可移植路径，本机专属绝对路径统一保存在不提交 Git 的本地配置中。

### 3.2 Chrome CDP 连通性核实与复用规范

- **优先复用已有真实 Chrome QA 测试环境**：
  - 普通用户 A：`http://127.0.0.1:9231`
  - 普通用户 B：`http://127.0.0.1:9232`
  - 其他角色（审核员、管理员、游客等）：按需检查并复用已有的 `9235`、`9237` 等测试端口。
- **执行前必须实时核实**：上述端口必须在实际执行前核实，严禁假定已经启动。
- **CDP 连通性检查接口**（Windows 下建议禁用本机代理，如 `curl.exe --noproxy '*'`，避免系统代理导致误超时）：
  - `/json/version`
  - `/json/list`
- **接管与启动策略**：若已有专用且登录完成的 QA Chrome 实例，优先通过 CDP 直接接管，不重复启动浏览器，不清除已有登录状态；若不存在可用实例，则使用按 3.1 优先级确认的真实 Chrome 可执行文件及独立 QA Profile（如 `%TEMP%\cs-qa-*`）启动测试浏览器，且 CDP 仅绑定 `127.0.0.1`。

### 3.3 强制验收约束

1. 真实 Chrome E2E 测试必须使用真实 Google Chrome 浏览器。
2. 未经用户授权不得使用 Edge（`msedge.exe`）替代 Chrome。
3. 不得使用用户日常浏览器 Profile。
4. 不得擅自关闭用户已经打开的浏览器。
5. 不得伪造登录状态。
6. 不得因 Chrome 默认路径不存在而跳过测试。
7. 不得使用离线单测、API 请求或服务端脚本冒充真实网页 E2E 测试。
8. 如果遇到沙盒限制（例如 Windows 沙盒访问 `%LOCALAPPDATA%` 返回 `Access is denied` 或拦截回环 CDP 连接）或非沙盒授权问题，应准确报告权限/沙盒问题，而不是报告“Chrome 未安装”。
9. 如果测试脚本报错，应明确区分脚本错误与浏览器环境错误。
10. 测试结束后保留可复用的 QA Profile 和登录会话。
11. CDP 仅绑定本机回环地址（`127.0.0.1`），不对外网开放。
12. 禁止将浏览器 Cookie、Token、账号密码及 Profile 提交至 Git。

## 4. 测试质量与证据真实性审查

必须重点排查以下高风险问题：
- 是否通过放宽/删减断言、`.skip`、降级状态码期望或绕过权限校验使测试“通过”。
- 是否存在 Mock 掩盖真实鉴权漏洞、UID 越权、状态机非法流转（如未过审可见、已下架可复刻）或未做输入校验。
- 是否将 Mock 契约测试或历史报告结论虚假描述为“当前真实跨成员联调通过 / 本轮实测通过”。

### 历史证据与本轮实测区分

- 若已有模块未受本轮改动影响，可引用既有报告（如 `docs/member-c/05-test-report.md`、`ux-implementation/04-chrome-e2e-regression-report.md`、`ui-style-unification/04-regression-test-report.md`）作为历史基线证据，但**必须显式注明来源文档、对应提交/日期及未改动证明**，严禁冒充本轮实测。

## 5. 隔离与只读核验纪律

- `verifier` **禁止修改任何业务代码、已有测试断言、既有项目文档或 `.env*`**，也不替 `implementer` 修复问题。
- 若需补充临时独立验证脚本或报告，仅允许写入 `tmp/verifier/` 或系统临时目录，不得覆盖项目既有证据或未经授权写入真实生产数据。

## 6. 验收结论三级标准

- `[accepted]`：本轮授权范围内的需求、契约、边界、安全与必要实测/有效证据全部满足，无遗留阻塞缺陷。
- `[rejected]`：存在明确不符合需求、破坏存量功能、越界修改他域代码、鉴权/安全漏洞、测试造假或关键测试失败。
- `[blocked]`：因环境缺失（如 CloudBase 凭证未配置、远程 SQL 未迁移）、外部成员接口未就绪或无运行条件导致必要项无法实测，必须如实标明阻塞点与未验证项，严禁伪造通过。
