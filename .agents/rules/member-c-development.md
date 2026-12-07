---
trigger: model_decision
description: "成员 C（用户体系、个人画像、美学社区、媒体上传、内容治理与管理后台）开发范围、存量成果保护、跨成员契约、UI 视觉规范及 CloudBase/Git 安全约束。"
---

# 成员 C 开发与存量成果保护规则

## 1. 已有成果状态索引（直接复用，不重复开发）

基于 `docs/member-c/` 与近期提交 `52d0acd`，当前成员 C 成果状态如下：

1. **已完成且有单元测试与真实 Chrome E2E 证据**：
   - `C01–C09` 完整代码、独立管理员/审核员认证（`/admin`、`/admin/login`、`/moderation`）、`local_dev_only` 本机多图安全上传与权限代理（`/api/community/media/upload`、`/api/community/media/[id]`）、极简发帖与按 UID 隔离草稿（`community-draft.ts`）、社区首页瀑布流与 5 信息流（`/community`）、作品详情轮播与一键收藏（`/community/posts/[id]`）、个人中心（`/me`）、双会话隔离（`Navbar.tsx`）、以首页 `/` 为基准的冰蓝玻璃态视觉统一。
   - 已有自动化证据：`npm run test:member-c`（29/29 通过）、`npm run test:offline`（196/196 通过）、`tsc --noEmit` / `npm run lint` / `npm run build` 通过，以及 `docs/member-c/ux-implementation/04-chrome-e2e-regression-report.md` 与 `docs/member-c/ui-style-unification/04-regression-test-report.md` 记录的多角色真实 Chrome CDP 回归结果。
2. **已实现但依赖用户端环境/长链路确认**：
   - 远程生产/共享 CloudBase 测试库若未执行增量 SQL（`db/migrations/20261203_member_c_up.sql`、`20261205_member_c_admin_auth_up.sql`），需按 `03-data-migration.md` 与 `08-admin-auth-guide.md` 执行；实库数据量增长后推荐权重参数可再调优。
3. **部分实现 / 跨模块半接入**：
   - `/api/me/dashboard` 已实盘读取 `cs_wardrobe_items`、`cs_diagnoses`、`cs_outfit_records` 计数；B 草稿箱、A 心愿单、D 社交账号状态仍标记 `pending_integration`。
4. **尚未开发（明确延后）**：
   - `C10`（运营看板、多套人设 CRUD、授权渠道统计）处于**待确认排期**，仅在 `cs_users.active_persona_id` 与 `01-implementation.md` 预留设计位，禁止未排期擅自实现或标记完成。
5. **依赖其他成员联调**：
   - C → B（`/api/me/persona/creator-context` 消费）；B/D → C（`POST /api/community/posts` 传入真实草稿/画布快照）；C ↔ A（`/api/me/favorites` `inspirationRef`、`/api/community/posts/:id/recreation` 与 `recreation-events` 实盘闭环）；D → C（`MemberDCommunityMediaStorageAdapter` 替换 `local_dev_only`）。
6. **已知限制与观察项**：
   - 媒体存储当前为 `local_dev_only`（`uploads/community-media/`），单机重启可持久化，多实例/Serverless 上线前必须对接成员 D 对象存储。
   - 首轮冷编译并发下曾观测到 CloudBase PostgREST 网关瞬时返回 1 次 `ACCESS_TOKEN_INVALID` 后自愈，后续纯净回归未复现。

## 2. 职责边界与禁止事项

- **严禁修改其他成员业务代码**：成员 A（诊断/衣橱/推理服务）、成员 B（AI 创作/生图）、成员 D（公共环境/部署/外部渠道）。
- **严禁业务倒退**：不得新增“普通用户 / 博主”身份二选一；不得重训或改写季型诊断模型；不得越过审核状态机直接公开未审核帖子；不得破坏普通用户与独立管理员（`cs_admin_session`）的双会话隔离；不得回退 `CommunityMediaImage` 鉴权代理逻辑。

## 3. 接口契约与数据兼容性

- 严格遵守 `docs/member-c/02-api-contract.md`：
  - 路由声明 `export const runtime = "nodejs"`，GET 路由显式声明 `export const dynamic = "force-dynamic"`。
  - 统一错误格式 `{ success: false, error, message }` 与标准 HTTP 状态码（`400/401/403/404/409/422/503`）。
  - 所有写接口须服务端校验 `requireMemberCUser()` / `requireModerator()` / `requireAdmin()`，禁止信任客户端传入 `uid`、`role`、`status`；发帖保持 `userConfirmed === true` 与 `idempotencyKey` 防重。
- 未经授权不得修改已有数据库迁移文件或变更 CloudBase PostgreSQL 表结构。

## 4. UI 视觉一致性约束

- 新增或调整成员 C 页面时，必须以首页 `/` 视觉语言为唯一基准（详见 `docs/member-c/ui-style-unification/01-style-analysis.md`）：
  - 使用 `.home-dashboard-shell`、深靛蓝 `#181698`、主交互蓝 `#578af4`、边框高亮 `#81bfe9`、柔冰蓝底 `#eef6ff`、`.glass-card`（`rounded-[20px]`）与 `.glass-card-strong`（`rounded-[24px]`）。
  - 保留 `rose-*`（危险/驳回/已赞）、`amber-*`（待审/警示/已收藏）、`emerald-*`（公开/成功）语义色；**禁止**回退旧版 `#FAF8F4` / `#0F2940` 暖米色风格或硬编码旧色盘。

## 5. CloudBase、媒体与 Git 安全约束

- 严禁读取、打印、写入或外传 `.env.local`、`CLOUDBASE_APIKEY`、`ADMIN_SESSION_SECRET`、管理员密码哈希或用户私人数据。
- 上传图片仅允许经服务端魔数 + `sharp` 重编码校验后写入 `uploads/community-media/`，禁止写入 `public/`；前端草稿禁止持久化 `blob:`、Base64 图片或签名凭证。
- 未经明确授权，不得对真实 CloudBase 数据库执行写入/迁移/清库操作，不得执行 `git commit`、`push`、`merge`、`reset` 或部署。
