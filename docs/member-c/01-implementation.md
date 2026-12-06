# ColorSense 成员 C 开发方案与实际实现说明

- 分支：`feature/member-c`
- 架构基线：`Next.js 14.2.24 (App Router)` + `CloudBase Auth` + `CloudBase PostgreSQL (PostgREST)`
- 实现范围：P0（C01–C06）、P1（C07–C09）及 **P2（C10 成员 C 独立开发部分）** 已完整实现代码与隔离自动化验证；远程 CloudBase 迁移执行及跨成员 A/B/D 真实联调待环境执行与联调。

---

## 1. 核心分层架构

1. **领域纯逻辑层（`src/lib/member-c/`）**
   - `types.ts`：统一类型定义（`UserRole`、`CreatorPersona`、`PrivacySettings`、`CommunityPostRecord`、`PublicPostDTO`、`PublicUserProfileDTO`、`RecreationAuthorizationDTO`、`PersonalCenterDashboardDTO` 等）。
   - `validation.ts`：Zod 参数校验、公开媒体 URL 安全过滤（拦截 `javascript:` / `data:` 与带临时签名参数的 URL）、纯文本 XSS 转义、幂等载荷 SHA-256 哈希。
   - `state-machine.ts`：帖子生命周期状态机（`pending_review → published / rejected`，`published → hidden / removed / deleted / pending_review`，`rejected → pending_review / published / deleted`，`removed → published / deleted`，`deleted` 终态不可逆）及举报/申诉状态流转校验。
   - `ranking.ts`：V1 基线排序与 V2 优化排序（见第 3 节）。
   - `dto.ts`：白名单 DTO 投影器，确保公开主页、详情、收藏列表及 B 创作上下文不泄露私有字段。

2. **服务端鉴权、存储与业务层（`src/lib/server/member-c/`）**
   - `auth.ts`：`getOptionalUser`、`requireUser`、`requireOwner`、`requireModerator`。所有身份均从 CloudBase 网关校验结果获取，审核员角色仅由服务端 `cs_users.role` 或环境变量 `MEMBER_C_MODERATOR_UIDS` / `MEMBER_C_MODERATOR_EMAILS` 决定，不信任前端传入的 `role` 或 `userId`。
   - `store.ts` / `pg-store.ts` / `memory-store.ts`：统一存储接口 `MemberCStore`。运行时默认使用 `PgMemberCStore`（通过 `src/lib/server/pg.ts` 访问 PostgREST）；当数据库尚未执行增量迁移时，`listPosts` 对旧表字段提供安全降级读取，写操作则返回明确 `503 SCHEMA_MIGRATION_REQUIRED` 提示。`InMemoryMemberCStore` 专供 `NODE_ENV=test` 隔离测试使用。
   - `service.ts`：`MemberCService` 实现 C01–C08 全量业务逻辑，包括统一双向屏蔽过滤（`getBlockedPeerSet`）、原子/幂等投稿、去重浏览与复刻统计、5 项指标对账及个人中心跨模块隔离聚合。

3. **客户端与页面层（`src/lib/client/member-c.ts`、`src/app/**`）**
   - 沿用 `.home-dashboard-shell`、`.glass-card`、`.glass-card-strong` 与 `#181698` / `#578af4` / `#81bfe9` 视觉体系。
   - 页面覆盖：`/community`、`/community/publish`、`/community/posts/[id]`、`/community/users/[id]`、`/me`、`/me/persona`、`/moderation`，并升级 `/onboarding/style-profile`（支持跳过）与 `Navbar`。

---

## 2. 各任务实际实现说明（C01–C10）

| 任务 | 阶段 | 实现要点 |
|---|---|---|
| **C01** | P0 | 复用 CloudBase Auth（`auth-client.ts` / `auth-server.ts`），无普通用户/博主二选一分流；新增 `legacy_role` 仅作历史只读兼容；提供 `requireUser`/`requireOwner`/`requireModerator` 与 `/api/me`；提供幂等 SQL 迁移与回滚脚本。 |
| **C02** | P0 | 双画像架构：美学档案复用 `cs_users.profile` 与 `/api/user-profile/latest-diagnosis`（无诊断显示未知不虚构，不确定态给提示）；创作人设与隐私配置独立存储于 `persona`、`privacy_settings`；`/onboarding/style-profile` 与 `/me/persona` 支持跳过与随时修改；提供 `/api/me/persona/creator-context` 供 B 读取最小授权上下文（隐私底线不可被普通参数覆盖）；修改长期人设不改写历史作品快照。 |
| **C03** | P0 | `/community` 开放游客浏览，实现「为我推荐」「同季型」「最新」「热门」「关注」五类信息流、关键词/作者/Tag 搜索及适配季型/色系/场景/风格/AI 筛选与分页；服务端先过滤未过审/隐藏/下架/删除/屏蔽内容。 |
| **C04** | P0 | `/community/publish` 支持普通图文及 B/D 快照契约提交；强制要求 `userConfirmed: true` 才可入库，初始状态为 `pending_review`；支持 `idempotencyKey` + `payloadHash` 防重（重复返回原帖，篡改载荷返回 409）；详情页 `/community/posts/[id]` 区分展示作者季型与适配季型，兼容历史纯文本帖；支持作者编辑（已公开帖实质修改重入待审）、隐藏/恢复、删除与开关复刻。 |
| **C05** | P0 | 幂等 `PUT/DELETE` 点赞与私密分类收藏（兼容保留 `/likes`）；支持回复评论（校验父评论归属同一帖子且有效）与本人/审核员删除；失效来源收藏自动屏蔽封面图并提示；分享复制安全公开链接；公开用户主页 `/community/users/[id]` 严格按 `publicFields` 白名单投影。 |
| **C06** | P0 | 实现举报（防重复举报）、屏蔽（全链路统一过滤）、独立审核工作台 `/moderation`（过审/驳回/下架/恢复/举报与申诉处理 + 审计日志）、作者申诉、复刻实时权限校验 `/api/community/posts/:id/recreation`、个人中心 `/me`（A/B/D 领域错误隔离与待联调标识）以及可对账 5 类计数（浏览去重、点赞、评论、收藏、确认复刻）。 |
| **C07** | P1 | 实现关注/取关（唯一约束、禁止自关注、屏蔽互斥）、关注流与站内通知（点赞、评论、回复、关注、审核结果，按 `dedupe_key` 去重、支持单条/全量已读、过滤屏蔽与失权目标）。 |
| **C08** | P1 | 完成 V2 推荐特征优化（色盘相似度、结构化单品加分、同作者高频发帖去中心化阻尼、跨季型探索增益）与基线对比；增强结构化搭配复刻入口与实时权限提示；接通确认复刻事件入账接口 `/recreation-events`。 |
| **C09** | P1 | 建立 `tests/member-c-domain.test.ts`、`tests/member-c-api.test.ts`、`tests/member-c-migration.test.ts`，覆盖权限矩阵、并发幂等、状态机、XSS/URL 安全、隐私投影、局部失败隔离、迁移对账与回归校验。 |
| **C10** | P2 | **成员 C 独立部分已完成**（个人作品统计 `/api/me/stats`、管理员运营看板 `/api/admin/analytics`、多套人设 CRUD `/api/me/personas*`、B `creator-context` v1.1 扩展及 `20261206_member_c_c10_{up,down}.sql`）；远程 SQL 执行及 A/B/D 跨模块统计接入仍显式标记为 `unavailable` / 待联调。 |

---

## 3. 推荐排序策略说明（C03 & C08）

```text
score = w1 * seasonPaletteSimilarity
      + w2 * preferenceMatch
      + w3 * contentQuality
      + w4 * engagementHeat
      + w5 * freshness
      (+ V2 diversityAdjustment)
```

- **初值权重**：V1 基线为 `0.30 / 0.25 / 0.15 / 0.20 / 0.10`；V2 优化为 `0.28 / 0.27 / 0.17 / 0.18 / 0.10`。
- **缺失特征重归一化**：无诊断新用户（冷启动）不具备 `seasonPaletteSimilarity` 或 `preferenceMatch` 时，按其余可用特征权重之和重归一化，避免将“未知季型”当作负面分值；历史纯文本帖保留基础质量分。
- **V2 优化点（C08）**：对同一作者连续高分帖子施加温和阻尼（每次最多 -0.06，上限 -0.18），防止单一创作者霸榜；对跨季型优质作品给予 +0.025 探索增益；同季型流严格匹配 `adaptedSeasons`，绝不混淆 `authorSeason`。

---

## 4. C10（P2）实际落地与跨成员边界说明

本轮已完成 C10 成员 C 独立开发部分（详见 [09-c10-independent-report.md](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/docs/member-c/09-c10-independent-report.md)）：
1. 新增 `cs_creator_personas` 表并启用 `cs_users.active_persona_id`，支持单用户最多 10 套人设的创建、命名查重、编辑、切换当前活跃、切换默认及删除边界回退；远端未执行 C10 迁移时读取接口自动只读降级兼容旧单套 `cs_users.persona`。
2. `GET/POST /api/me/persona/creator-context` 升级为 `contractVersion: "1.1"`，向后兼容旧版消费方并新增可选 `personaId`、`selectedPersona` 与 `availablePersonas`，隐私锁仍由服务端强制执行。
3. 个人作品统计 `/api/me/stats`（`/me`「作品统计」Tab）与管理员运营看板 `/api/admin/analytics`（`/admin`「运营看板」，仅 `admin` 可访问）严格基于真实时间戳事件对账，缺失的 A/B/D 跨模块数据及全局登录 DAU 显式返回 `available: false, status: "unavailable", value: null`。
