# ColorSense 成员 C 代码盘点与基线检查报告（阶段 0）

- 文档版本：V1.0
- 盘点时间：2026-12-03
- 目标分支：`feature/member-c`
- 基准提交：`38220a7`（`Merge pull request #9 from ttyyxl/feature/full-project-sync-20261202`，与 `origin/main` 差异 `0 0`）
- 远程仓库：`https://github.com/ttyyxl/colorsense`（实际 Git 远程仅保留脱敏地址记录）

---

## 1. 运行环境与架构盘点

### 1.1 技术栈与包管理
- 包管理器：`npm`（`11.9.0`），Node.js：`v24.14.0`
- 前端框架：`next@14.2.24`（App Router）、`react@18.2.0`、`tailwindcss@4`、`framer-motion@12.23.26`、`lucide-react@0.561.0`
- 校验与类型：`typescript@^5`、`zod@^4.4.3`、`tsx@^4.23.15`
- 认证 SDK：`@cloudbase/js-sdk@^3.11.1`

### 1.2 认证体系（CloudBase Auth）
- **现状**：`src/` 与 `package.json` 已完全迁移至 CloudBase Auth，无 Firebase Auth 或 Firestore 运行时依赖（根目录 `firestore.rules` 与 `work/colorsense-runtime-20261118/` 仅作历史归档，不参与当前主应用运行）。
- **前端认证链路**：
  - `src/lib/cloudbase.ts`：`getCloudBaseApp()`、`getCloudBaseAuth()`、`isCloudBaseConfigured()`
  - `src/lib/auth-client.ts`：`signInWithPassword`、`signUpWithPassword`（含 OTP 邮箱验证回调）、`signOutUser`、`changePassword`、`sendPasswordReset`、`toAppUserFromSession`
  - `src/components/AuthProvider.tsx`：`AuthProvider` 监听 `auth.onAuthStateChange` 与 `getSession()`，并拉取 `/api/account-profile`
  - `src/components/EmailLoginForm.tsx` & `src/components/EmailRegisterForm.tsx`：纯邮箱登录/注册，无“普通用户 / 博主”身份二选一逻辑
  - `src/components/ProtectedRoute.tsx`：前端登录态校验，并对 `/upload`、`/history`、`/processing`、`/result`、`/outfit` 强制检查 `/api/user-profile` 问卷完成状态
- **服务端鉴权链路**：
  - `src/lib/auth-server.ts`：`verifyAuth()` 与 `requireAuth()` 读取 `Authorization: Bearer <access_token>`，调用 `https://${ENV_ID}.api.tcloudbasegateway.com/auth/v1/user/me` 与 `/auth/v1/token/introspect` 解析 `uid` 与 `email`
- **缺失项**：缺少统一的角色/审核员权限校验（`requireOwner`、`requireModerator`）、可被跨模块复用的角色字段、封禁/屏蔽与越权统一错误格式。

### 1.3 数据访问层与数据库结构（CloudBase PostgreSQL / PostgREST）
- **访问层**：`src/lib/server/pg.ts` 通过 `NEXT_PUBLIC_CLOUDBASE_ENV_ID` + 服务端 `CLOUDBASE_APIKEY` 调用 PostgREST（`https://${ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest`），所有表启用 RLS 并放行 `service_role`。
- **现有核心表（`db/colorsense_init.sql`、`db/schema.sql`、衣橱表）**：
  1. `cs_users`：`user_id`、`email`、`nickname`、`onboarding_completed`、`profile_version`、`profile`、`generated_profile_advice`、`created_at`、`updated_at`
  2. `cs_diagnoses`（成员 A/核心诊断）：季节诊断、融合诊断、`diagnosis_status`、`has_valid_season_result` 等
  3. `cs_outfit_records`（成员 B/穿搭灵感）：`request`、`result`、`source`、`image_url`
  4. `cs_wardrobe_items`（成员 A/衣橱）：`category`、`color_hex`、`color_season`、`wearable_weather`、`image_url`、`material`、`occasions`
  5. `cs_community_posts`：`id`、`uid`、`user_email`、`user_name`、`content`、`season_type`、`tags`、`created_at`、`updated_at`
  6. `cs_post_likes`：`post_id`、`uid`、`user_email`、`created_at`
  7. `cs_post_comments`：`id`、`post_id`、`uid`、`user_email`、`user_name`、`content`、`created_at`
- **缺失项**：
  - `cs_users` 缺少 `bio`、`avatar_url`、`role`、`legacy_role`、`persona`、`privacy_settings`、`persona_skipped`、`active_persona_id`
  - `cs_community_posts` 缺少 `title`、`cover_url`、`media`、`author_season`、`adapted_seasons`、`color_palette`、`scenes`、`styles`、`outfit_items`、`source_type`、`source_id`、`source_version`、`is_ai_generated`、`ai_label`、`status`、`allow_recreation`、`user_confirmed_at`、`published_at`、`reviewed_by`、`reviewed_at`、`review_note`、`idempotency_key`、`payload_hash`、`revision` 与 5 类统计计数列
  - `cs_post_comments` 缺少 `parent_id`、`status`、`updated_at`
  - 缺少表：`cs_post_favorites`、`cs_community_reports`、`cs_moderation_actions`、`cs_moderation_appeals`、`cs_user_blocks`、`cs_user_follows`、`cs_notifications`、`cs_engagement_events`

### 1.4 已有社区、个人画像与公共 UI 盘点
- **社区（`src/app/community/page.tsx`、`src/app/api/community/**`）**：仅支持最基础的单页文本发帖、全量拉取列表、点赞 toggle（非幂等 PUT/DELETE）和单层评论；且 `GET /api/community/posts` 与 `/community` 均被 `ProtectedRoute` 锁住，游客无法浏览；无搜索筛选、无 4/5 类信息流、无推荐算法、无详情页、无投稿审核流、无编辑/隐藏/删除、无收藏、无公开主页、无治理、无关注与通知。
- **个人画像与设置**：
  - `/onboarding/style-profile` + `src/components/profile/StyleProfileForm.tsx`：个人形象问卷（强必填项且无跳过入口）；`/profile/portrait` 与 `/profile/style` 展示形象问卷与 `/api/user-profile/latest-diagnosis`；`/settings` 仅含改密与退出登录。
  - 无创作人设（定位/受众/视觉/文案/发布偏好）、无隐私授权/公开字段配置、无个人中心聚合页 `/me`。
- **公共 UI 设计系统（`src/app/globals.css`、`src/components/Navbar.tsx`、`src/components/home/*`）**：
  - 视觉语言：`.home-dashboard-shell` 浅蓝水彩渐变背景、`.glass-card` / `.glass-card-strong` 毛玻璃卡片、深靛蓝 `#181698`、主蓝 `#578af4`、浅天蓝 `#81bfe9`、辅助灰蓝 `#667694`。
- **其他成员独立模块（严格不擅自改动）**：
  - 成员 A/核心诊断与衣橱：`/upload`、`/processing`、`/result/**`、`/history`、`/wardrobe`、`/api/diagnose`、`/api/diagnoses/**`、`/api/wardrobe/**`
  - 成员 B/穿搭灵感与生图：`/outfit/**`、`/api/outfit-inspiration`、`/api/outfit-records/**`、`/api/generate-style*`、`/api/generate-profile-advice`
  - 成员 D/公共环境：环境变量、部署与跨渠道分发预留

---

## 2. C01–C10 任务完成度矩阵

| 任务 | 阶段 / 点数 | 当前完成状态 | 现有文件与符号 | 缺失项与拟新建/修改路径 | 风险与依赖 | 预计剩余点数 |
|---|---|---|---|---|---|---|
| **C01** | P0 / 5 | 部分实现 | `cloudbase.ts`, `auth-client.ts`, `auth-server.ts`, `AuthProvider.tsx`, `EmailLoginForm.tsx`, `EmailRegisterForm.tsx` | 缺统一 `requireUser`/`requireOwner`/`requireModerator`、独立审核员角色、`/api/me`、历史迁移与对账脚本；拟新建 `src/lib/server/member-c/auth.ts`、`src/app/api/me/route.ts`、`db/migrations/20261203_member_c_*.sql` | 依赖 CloudBase 网关与 `cs_users` 扩展列 | 2.5 |
| **C02** | P0 / 4 | 部分实现 | `/api/user-profile`, `/api/account-profile`, `/api/user-profile/latest-diagnosis`, `StyleProfileForm.tsx`, `/profile/portrait` | 缺跳过问卷、创作人设、隐私授权与公开字段控制、B 最小授权契约；拟新建 `/api/me/profile`, `/api/me/persona`, `/api/me/persona/creator-context`, `/me/persona` | 依赖 C01 身份校验与 `cs_users` 扩展 | 3.0 |
| **C03** | P0 / 6 | 部分实现 | `src/app/community/page.tsx`, `src/app/api/community/posts/route.ts` | 缺 4/5 类信息流、规则推荐排序（含冷启动/去中心化）、多维搜索筛选、分页、可见性与屏蔽过滤；拟新建 `src/lib/member-c/ranking.ts` 并升级社区首页与 API | 依赖 C04 帖子扩展字段与 C06 屏蔽过滤 | 5.0 |
| **C04** | P0 / 5 | 部分实现 | `src/lib/server/community.ts`, `src/app/api/community/posts/route.ts` | 缺多图/搭配/AI 标识/作者季型与适配季型分离、确认+审核状态机、幂等防重、详情页、投稿接入页、编辑/隐藏/删除；拟新建 `/community/publish`, `/community/posts/[id]`, `/api/community/posts/[id]` | 依赖 B/D 快照契约冻结（缺外部服务时以契约验证） | 4.5 |
| **C05** | P0 / 4 | 部分实现 | `/api/community/posts/[id]/likes`, `/api/community/posts/[id]/comments` | 缺幂等 `PUT/DELETE` 点赞与收藏、回复评论（同帖父校验）与删除、私密分类收藏与 A 引用契约、安全分享、公开用户主页 `/community/users/[id]` | 依赖 C04 帖子可见性与 A 灵感库契约 | 3.0 |
| **C06** | P0 / 5 | 未实现 | — | 缺举报、屏蔽、审核/下架、申诉、独立审核台 `/moderation`、复刻实时权限校验、个人中心聚合页 `/me`、5 类可对账统计计数 | 依赖 C01–C05；A/B/D 聚合面板缺实时端时显式标识待联调 | 5.0 |
| **C07** | P1 / 4 | 未实现 | — | 缺关注/取关、关注流、消息通知生成/已读/过滤；拟在 P0 后实现对应表、API 及前端页面集成 | 依赖 C05/C06 | 4.0 |
| **C08** | P1 / 4 | 未实现 | — | 缺推荐 V2 特征优化与对比基准、结构化单品复刻入口增强、作品反馈 | 依赖 C03/C06 及 A 复刻接口 | 4.0 |
| **C09** | P1 / 3 | 未实现 | — | 缺 C01–C08 全链路权限/并发/幂等/迁移/安全回归用例集 | 依赖 C01–C08 | 3.0 |
| **C10** | P2 / 5 | 待确认排期 | — | 运营看板、多套人设 CRUD、授权渠道统计；需团队确认排期与成本收益后进入开发，本轮保留 schema 扩展位与设计契约，不标记为已完成 | 需 P1 验收及团队排期确认 | 5.0 |

---

## 3. 阶段 0 基线测试记录

| 检查项目 | 执行命令 | 退出码 | 结果摘要 | 归属判断 |
|---|---|---|---|---|
| ESLint 检查 | `npm run lint` | `0` | 通过，无告警与错误 | 仓库基线健康 |
| 离线单元测试 | `npm run test:offline` | `0` | 15 个测试文件共 196 条用例全部通过 | 成员 A/B 既有离线基线健康 |
| TypeScript 检查 | `npx --no-install tsc --noEmit` | `1` | 报错全部来自陈旧 `.next/types/` 及归档目录 `work/colorsense-runtime-20261118/`；`src/` 下 0 错误 | 历史遗留 `tsconfig.json` 范围过宽与 `.next` 缓存 |
| 生产构建测试 | `npm run build` | `1` | 沙箱无外网访问导致 `next/font/google` 拉取 `Inter` (`fonts.googleapis.com`) `ENOTFOUND` | 沙箱无网络环境限制，非代码错误 |

---

## 4. 数据迁移与后续实施顺序

1. **迁移文件**：`db/migrations/20261203_member_c_up.sql`（增量扩展 `cs_users`、`cs_community_posts`、`cs_post_comments`，并新建 8 张 C 域表）与 `db/migrations/20261203_member_c_down.sql`（安全回滚）。
2. **实施顺序**：TypeScript 范围清理 → 数据库迁移脚本与域模型 → 统一鉴权与 C01/C02 → C04/C05/C06 治理与互动 → C03 信息流与搜索 → 个人中心与 P0 验收 → P1（C07/C08/C09）→ 本地真实运行与浏览器验证 → 完整交付文档。
