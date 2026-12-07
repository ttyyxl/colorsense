# ColorSense 项目开发指引（AGENTS.md）

本文件为 ColorSense 仓库根目录共享规则，适用于当前仓库的默认单 Agent 及自定义 Agent 协作。请严格控制上下文体积，优先复用既有文档与测试资产。

## 1. 项目真实架构与技术栈

- **前端与全栈框架**：Next.js `14.2.24`（App Router）、React `18.2.0`、TypeScript `^5`、Tailwind CSS `^4`、Framer Motion `^12.23.26`、Zod `^4.4.3`、Sharp `^0.35.5`
- **认证与数据层（当前运行态）**：已全面迁移至 **CloudBase Auth**（`@cloudbase/js-sdk`，服务端校验 `src/lib/auth-server.ts`）与 **CloudBase PostgreSQL / PostgREST**（`src/lib/server/pg.ts`）
- **本地媒体存储（成员 C 开发态）**：`src/lib/server/member-c/media-storage.ts`（`LocalDevCommunityMediaStorageAdapter`，`local_dev_only`，图片存 `uploads/community-media/`，不暴露于 `public/`）
- **独立推理服务**：`inference_service/`（FastAPI + PyTorch 季型分类与人脸裁剪）
- **历史归档提示**：根目录 [README.md](README.md)、[MEMORY.md](MEMORY.md)、[firestore.rules](firestore.rules) 及 `work/` 中仍保留早期 Firebase 阶段记录，**不作为当前主运行链路依据**；当前业务开发与核验以 `src/`、`db/` 与 `docs/member-c/` 为准

## 2. 常用开发、检查与测试命令

- 启动开发服务：`npm run dev`
- 生产构建：`npm run build` / 启动：`npm run start`
- 静态检查：`npm run lint`、`npx --no-install tsc --noEmit`、`git diff --check`
- 成员 C 专项单测：`npm run test:member-c`（覆盖 domain / api / migration / admin-auth / media）
- 全仓库离线核心测试：`npm run test:offline`
- 全量离线测试：`npm run test:all`（`test:offline` + `test:member-c`，按需使用，不默认对局部改动全量重跑）
- 创建成员 C 管理员/审核员账号：`npm run admin:create`
- 真实 Chrome E2E 与 CDP 测试规范：以 [.agents/rules/verification-standard.md](.agents/rules/verification-standard.md) 为主规范（优先读取 `CHROME_EXECUTABLE_PATH` 与不提交 Git 的 `.tools/chrome-local.json`，再回退 `%LOCALAPPDATA%` 等可移植路径；优先核实并复用 `127.0.0.1:9231/9232/9235/9237` CDP 实例，禁止未经授权以 Edge 替代或将沙盒权限受限误报为 Chrome 未安装）

## 3. 成员 C 业务归属与跨成员模块边界

- **成员 C 负责域**（用户体系、个人画像、美学社区、内容治理与管理后台）：
  - `C01–C09`（统一账号与权限、人设与隐私、社区 5 信息流/搜索推荐、投稿/详情/本机多图代理、互动/收藏/公开主页、举报/屏蔽/独立审核与管理后台/复刻鉴权/个人中心、关注与通知、推荐 V2、回归测试）；`C10`（运营看板/多套人设/授权统计）**待团队确认排期**。
  - 核心目录：`src/lib/member-c/*`、`src/lib/server/member-c/*`、`src/lib/client/{member-c,admin,community-draft}.ts`、`src/app/{community,me,moderation,admin}/**`、`src/app/api/{me,community,admin}/**`、`src/components/{community,profile}/**`、`db/migrations/20261203_member_c_*` 与 `20261205_member_c_admin_auth_*`。
- **严禁擅自修改的其他成员模块**：
  - **成员 A**（诊断与衣橱）：`/upload`、`/processing`、`/result/**`、`/history`、`/wardrobe`、`/api/diagnose*`、`/api/diagnoses/**`、`/api/wardrobe/**`、`inference_service/**`
  - **成员 B**（穿搭灵感与生图）：`/outfit/**`、`/api/outfit*`、`/api/generate-*`
  - **成员 D**（公共环境与部署/外发）：环境变量、部署脚本、公共存储 K02/K03、外部渠道 OAuth 与发布

## 4. 核心文档与测试资产索引

- 正式开发实施指南：[docs/ColorSense_成员C_用户体系与美学社区_Agent开发实施指南.md](docs/ColorSense_成员C_用户体系与美学社区_Agent开发实施指南.md)
- 成员 C 文档索引（`docs/member-c/`）：
  - `00-audit.md`（阶段 0 代码盘点）、`01-implementation.md`（架构与 C10 预留）、`02-api-contract.md`（接口与跨成员契约）
  - `03-data-migration.md`（增量迁移与回滚）、`04-test-plan.md` / `05-test-report.md`、`06-delivery-report.md`（交付总览）
  - `07-manual-test-guide.md`、`08-admin-auth-guide.md`（独立管理员认证）
  - `ux-implementation/`（UX 重构与媒体隔离、`04-chrome-e2e-regression-report.md`、`06-remaining-risks-and-d-contract.md`）
  - `ui-style-unification/`（`01-style-analysis.md` 视觉基线、`04-regression-test-report.md` 回归报告）
- 独立核验与真实 Chrome E2E 标准：[.agents/rules/verification-standard.md](.agents/rules/verification-standard.md)
- 工作流说明：[docs/agent-workflow.md](docs/agent-workflow.md)
- 专项测试：`tests/member-c-{domain,api,migration,admin-auth,media}.test.ts`

## 5. 存量优先、最小修改与安全红线

- **存量优先**：不重新开发、重构或删除已交付且有测试证据的业务模块、测试脚本与项目文档；优先复用现有服务、组件、数据结构与接口契约。
- **最小修改**：仅修改当前任务直接相关的文件；不降级测试断言、不跳过测试、不将 Mock 测试或历史报告冒充当前真实联调/实测结果。
- **安全与 Git 红线**：严禁读取或输出 `.env.local` 及任何密钥（`CLOUDBASE_APIKEY`、`ADMIN_SESSION_SECRET` 等）；未经用户明确授权，禁止修改环境变量、写入真实生产数据库、切换/覆盖/提交/推送/重置 Git 分支或执行部署；禁止将浏览器 Cookie、Token、账号密码、Profile 目录及含敏感信息的本地配置提交至 Git；保留工作区已有未提交变更。

## 6. 默认单 Agent 与手动调用原则（摘要）

- 普通开发、排障、单测与代码检查**默认由当前主 Agent 独立完成**。
- **严禁**主 Agent 因任务复杂自行调用 `planner`、`implementer`、`verifier` 或开启 Swarm / Boost / Teamwork 等多 Agent 流程。
- 仅在用户明确点名角色或明确授权多 Agent 组合时才允许启动对应自定义 Agent；详细规则见 [.agents/rules/agent-invocation.md](.agents/rules/agent-invocation.md)。
