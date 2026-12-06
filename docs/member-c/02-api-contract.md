# ColorSense 成员 C API 接口与跨成员协作契约

- 统一运行时：`export const runtime = "nodejs"`；GET 路由均显式声明 `export const dynamic = "force-dynamic"`。
- 鉴权方式：请求头携带 `Authorization: Bearer <cloudbase_access_token>`（服务端通过 `src/lib/auth-server.ts` 校验）。
- 统一错误格式：
  ```json
  { "success": false, "error": "ERROR_CODE", "message": "人类可读提示" }
  ```
- HTTP 状态码约定：`400` 参数/JSON 错误、`401` 未登录、`403` 无权限/越权、`404` 资源不存在或因屏蔽/未公开隐藏存在性、`409` 幂等冲突或重复举报、`422` 业务前置条件未满足（如未确认提交、非法状态流转）、`503` 数据库尚未执行增量迁移（`SCHEMA_MIGRATION_REQUIRED`）。

---

## 1. 用户与人设接口（C01 / C02）

| 方法与路径 | 鉴权 | 请求要点 | 响应核心字段 |
|---|---|---|---|
| `GET /api/me` | 必须登录 | 无 | `user`: `{ uid, email, nickname, bio, avatarUrl, role, legacyRole, onboardingCompleted, personaSkipped, canPublish, canCreate, latestSeason, seasonUncertain }` |
| `GET /api/me/profile` | 必须登录 | 无 | `profile`: 基础账号资料（不含敏感密钥） |
| `PATCH /api/me/profile` | 必须登录 | `{ nickname?, bio?, avatarUrl?, personaSkipped?, onboardingCompleted? }`（禁止传 `role`/`uid`） | 更新后资料；传 `role`/`uid` 返回 `403` |
| `GET /api/me/persona` | 必须登录 | 无 | `aestheticArchive`, `persona`, `privacySettings`, `personaSkipped`, `multiPersonaSupported`, `c10Status`, `activePersonaId`, `defaultPersonaId`, `personas` |
| `PUT /api/me/persona` | 必须登录 | `{ personaSkipped?, persona?, privacySettings? }`（禁止传 `role`/`diagnosis`） | 持久化后人设与隐私配置，并同步活跃/默认套系 |
| `GET /api/me/personas` | 必须登录 | 无 | 多套人设列表、当前活跃与默认 ID、`multiPersonaStorageReady`、`maxPersonas: 10`（未迁移时自动只读降级） |
| `POST /api/me/personas` | 必须登录 | `{ name, description?, persona?, isDefault?, setActive? }` | 创建新套系（名称 1..40 判重 409，上限 10 套 422，首套自动默认+活跃） |
| `GET/PATCH/DELETE /api/me/personas/:id` | 必须本人 | PATCH 支持 `{ name?, description?, persona?, isDefault?, setActive? }` | 查看/更新/删除人设；跨用户 403、不存在 404；删除活跃/默认/末套自动回退；不改写历史作品 |
| `POST /api/me/personas/:id/select` | 必须本人 | 无 | 切换当前使用人设（同步 `cs_users.active_persona_id` 与 `cs_users.persona`） |
| `POST /api/me/personas/:id/default` | 必须本人 | 无 | 切换默认兜底人设（唯一部分索引保证每用户至多 1 套默认） |
| `GET/POST /api/me/persona/creator-context` | 必须登录 | GET query / POST body 支持可选 `personaId` 及 `overrideStyle?`, `overrideTone?`, `overridePlatform?`, `overrideVisualPreference?` | `context`（`contractVersion: "1.1"`）：最小授权美学档案 + `selectedPersona` + `availablePersonas` + 本次生效配置 + 服务端强制隐私锁 |
| `GET /api/me/stats` | 必须登录 | query: `range?` (`7d\|30d\|90d\|all`, 默认 `30d`), `postId?`（禁止传 `uid`/`userId` 参数，否则 403） | 个人非删除作品的时间窗统计汇总、全时段累计、日粒度对账趋势 `trend`、单篇明细、统计口径与 `unavailable` 跨模块占位 |

---

## 2. 社区信息流、投稿与帖子管理（C03 / C04 / C08）

| 方法与路径 | 鉴权 | 请求参数 / 载荷 | 响应与规则 |
|---|---|---|---|
| `GET /api/community/posts` | 可选登录（`feed=following` 必登） | `feed` (`recommended`/`same_season`/`latest`/`hot`/`following`), `keyword`, `author`, `tag`, `color`, `season`, `scene`, `style`, `aiOnly`, `cursor` (≥0), `limit` (1..30), `algorithm` (`v1`/`v2`) | `{ success, posts, total, nextCursor, viewerSeason, feedNotice }`；仅返回 `published` 且非屏蔽作者帖子；错误参数返回 `400` |
| `POST /api/community/posts` | 必须登录 | `{ title?, content, media[], adaptedSeasons[], colorPalette[], tags[], scenes[], styles[], outfitItems[], sourceType, sourceId?, sourceVersion?, isAiGenerated, aiLabel?, allowRecreation, userConfirmed, idempotencyKey? }` | `userConfirmed !== true` 返回 `422`；注入 `uid`/`status`/`role` 返回 `403`；同 `idempotencyKey` 同载荷返回原帖，不同载荷返回 `409`；初始状态恒为 `pending_review` |
| `GET /api/community/posts/:id` | 可选登录 | Header 可选 `x-view-session` | 返回 `PublicPostDTO`；未过审/隐藏/下架帖仅作者本人与审核员可读，其余返回 `404`；非作者访问已发布帖记录去重浏览事件 |
| `PATCH /api/community/posts/:id` | 必须本人 | `{ title?, content?, media?, adaptedSeasons?, colorPalette?, tags?, scenes?, styles?, outfitItems?, allowRecreation?, visibility? ("hidden"/"visible") }` | 仅作者可操作（他人 `403`）；修改已公开帖实质内容时 `revision+1` 并重回 `pending_review` |
| `DELETE /api/community/posts/:id` | 必须本人 | 无 | 仅作者可软删除（`status="deleted"`, `allowRecreation=false`） |
| `GET /api/me/posts` | 必须登录 | 无 | 当前用户除 `deleted` 外全部状态作品列表及 5 项统计（作者可见 `reviewNote`） |

---

## 3. 互动、收藏与公开主页（C05 / C07）

| 方法与路径 | 鉴权 | 请求要点 | 响应与规则 |
|---|---|---|---|
| `PUT /api/community/posts/:id/like` | 必须登录 | 无 | 幂等点赞，`{ liked: true, likeCount }` |
| `DELETE /api/community/posts/:id/like` | 必须登录 | 无 | 幂等取消点赞，`{ liked: false, likeCount }`（计数永不为负） |
| `GET/POST /api/community/posts/:id/likes` | 必须登录 | 兼容旧前端 toggle | 返回 `{ liked }` / `{ liked, likeCount }` |
| `GET /api/community/posts/:id/comments` | 可选登录 | `cursor`, `limit` | 分页返回树状/嵌套评论，自动过滤屏蔽用户 |
| `POST /api/community/posts/:id/comments` | 必须登录 | `{ content, parentId? }` | 校验 `parentId` 属于同帖且已发布，XSS 安全转义 |
| `DELETE /api/community/posts/:id/comments/:commentId` | 必须本人或审核员 | 无 | 软删除评论并更新 `commentCount` |
| `PUT /api/community/posts/:id/favorite` | 必须登录 | `{ sceneCategory?, styleCategory?, note? }` | 私有分类收藏并保存摘要快照 |
| `DELETE /api/community/posts/:id/favorite` | 必须登录 | 无 | 幂等取消收藏 |
| `GET /api/me/favorites` | 必须登录 | `scene?`, `style?` | 仅返回本人收藏；原帖下架/屏蔽时 `available=false` 且遮蔽 `coverUrl`，附带 `inspirationRef` |
| `GET /api/community/users/:id` | 可选登录 | 无 | 严格按用户 `privacySettings.publicFields` 白名单返回公开主页与公开作品 |
| `PUT/DELETE /api/community/users/:id/follow` | 必须登录 | 无 | 幂等关注/取关；禁止关注自己（400）及已屏蔽用户（403） |
| `GET /api/me/following` | 必须登录 | 无 | 返回我关注的创作者列表 |
| `GET /api/me/notifications` | 必须登录 | 无 | 返回 `{ notifications, unreadCount }`，自动过滤屏蔽及失权内容 |
| `POST /api/me/notifications/read` | 必须登录 | `{ notificationIds?, markAll? }` | 标记指定或全部本人通知为已读 |

---

## 4. 治理、审核、复刻授权与个人中心（C06 / C08）

| 方法与路径 | 鉴权 | 请求要点 | 响应与规则 |
|---|---|---|---|
| `POST /api/community/reports` | 必须登录 | `{ targetType, targetId, reason, detail? }` | 同一用户对同一目标重复活跃举报返回 `409` |
| `GET/POST /api/me/appeals` | 必须登录 | POST `{ postId, reason }` | 仅允许作者对本人 `rejected` / `removed` 帖子申诉 |
| `GET /api/me/blocks` | 必须登录 | 无 | 返回当前用户的屏蔽列表 |
| `PUT/DELETE /api/me/blocks/:targetUserId` | 必须登录 | 无 | 屏蔽/取消屏蔽（禁止屏蔽自己） |
| `GET /api/community/moderation/queue` | 仅审核员 | 无 | 普通用户返回 `403 MODERATOR_REQUIRED` |
| `POST /api/community/moderation/posts/:id/review` | 仅审核员 | `{ decision: "approve"/"reject"/"remove"/"restore", reason }` | 写入 `cs_moderation_actions` 审计日志并发送通知 |
| `POST /api/community/moderation/reports/:id/resolve` | 仅审核员 | `{ decision: "dismiss"/"remove_target", note }` | 处理举报并按需下架目标内容 |
| `POST /api/community/moderation/appeals/:id/resolve` | 仅审核员 | `{ decision: "approve"/"reject", note }` | 审批申诉并按需恢复帖子公开 |
| `GET /api/community/posts/:id/recreation` | 可选登录 | 无 | **成员 A 复刻前必调实时鉴权契约**：校验帖子为 `published`、`allowRecreation=true` 且无屏蔽关系，返回结构化 `outfitItems`、`adaptedSeasons`、`colorPalette` |
| `POST /api/community/posts/:id/recreation-events` | 必须登录 | `{ dedupeKey, recreationId? }` | **成员 A 复刻完成后调用**：基于 `dedupeKey` 幂等累加 `recreationCount` |
| `GET /api/me/dashboard` | 必须登录 | 无 | 聚合个人中心数据，A/B/D 子模块失败单独降级不阻断 C 域 |

---

## 5. 跨成员协作契约与联调状态

| 消费方向 | 契约内容与接入方式 | 当前验证状态 |
|---|---|---|
| **C → B（创作人设读取）** | B 调用 `GET/POST /api/me/persona/creator-context` 获取最小授权美学档案与本次覆盖配置，严格遵守 `privacyLocks`。 | `MOCK_VERIFIED`（契约测试通过，待 B 真实调用联调） |
| **B / D → C（站内投稿快照）** | B（AI/普通草稿）与 D（画布快照）携带 `sourceType`、`sourceId`、`sourceVersion`、`userConfirmed: true`、`idempotencyKey` 调用 `POST /api/community/posts`；D 外部渠道失败不回滚站内帖子。 | `MOCK_VERIFIED`（接口与幂等/隔离测试通过，待 B/D 真实页面传入联调） |
| **C ↔ A（收藏引用与复刻权限）** | A 从 `GET /api/me/favorites` 读取 `inspirationRef`；发起新复刻前调用 `GET /api/community/posts/:id/recreation` 实时验权；复刻确认后调用 `POST /api/community/posts/:id/recreation-events` 入账。 | `MOCK_VERIFIED`（权限与去重计数测试通过，`/wardrobe?recreatePostId=...` 入口已就绪，待 A 端消费联调） |
| **A / B / D → /me（个人中心聚合）** | `/api/me/dashboard` 已实盘读取现有 `cs_wardrobe_items`、`cs_diagnoses`、`cs_outfit_records` 计数；B 草稿箱、A 心愿单、D 社交账号状态暂以 `pending_integration` 明确标注待联调。 | 部分真实接入（衣橱/诊断/穿搭记录已接库），其余 `待联调` |

---

## 6. 第二轮新增：独立管理员认证与后台管理接口

| 方法与路径 | 鉴权 | 请求要点 | 响应与规则 |
|---|---|---|---|
| `POST /api/admin/auth/login` | 公开 | `{ username, password }`（无需邮箱/手机号） | 校验 Argon2id 哈希；5 次失败锁 15 分钟（`429`）；禁用返回 `403`；成功签发 `HttpOnly` Cookie `cs_admin_session` |
| `POST /api/admin/auth/logout` | 可选 | 无 | 递增 `token_version` 吊销历史会话并清空 Cookie |
| `GET /api/admin/auth/me` | 必须管理员会话 | Cookie `cs_admin_session` | 校验签名、过期、`is_active`、`token_version` 与 `cs_users.role`；普通用户返回 `403` |
| `POST /api/admin/auth/change-password` | 必须管理员会话 | `{ currentPassword, newPassword }` | 强度校验、更新 Argon2id 哈希、递增 `token_version` 并轮换 Cookie |
| `GET /api/admin/accounts` | 仅 `role='admin'` | 无 | 返回管理员/审核员列表（绝不返回 `passwordHash`） |
| `PATCH /api/admin/accounts/:id` | 仅 `role='admin'` | `{ isActive }` | 启用/禁用其他管理员账号（禁止禁用自己） |
| `GET /api/admin/analytics` | 仅 `role='admin'`（`moderator` 返回 `403 ADMIN_ROLE_REQUIRED`） | query: `range?` (`7d\|30d\|90d\|all`, 默认 `30d`) | 全站 C 域真实聚合（用户/作品/互动/治理/可对账日趋势）及显式 `unavailableModules`（A/B/D 与全局登录 DAU） |

<a id="c10-placeholders"></a>
### 6.1 C10 跨模块指标占位约定（A / B / D）

个人作品统计（`/api/me/stats`）与管理员运营看板（`/api/admin/analytics`）中的未接入跨模块指标统一使用 `UnavailableMetricDTO`：
```json
{
  "key": "member_d_external_channels",
  "label": "成员 D 外部渠道分发与账号绑定统计",
  "ownerMember": "D",
  "available": false,
  "status": "unavailable",
  "value": null,
  "reason": "成员 D 外部 OAuth 授权与跨平台发布统计尚未接入，不可用。",
  "contractRef": "docs/member-c/02-api-contract.md#c10-placeholders"
}
```
严禁使用 `0`、模拟随机数或站内导出次数冒充真实跨模块或外部渠道数据。

> 审核接口复用说明：第一轮 `GET /api/community/moderation/queue`（第二轮已扩展返回 `publishedPosts`、`rejectedPosts`、`removedPosts`、`resolvedReports`、`resolvedAppeals` 与 `counts`）、`POST /api/community/moderation/posts/:id/review`、`POST .../reports/:id/resolve` 与 `POST .../appeals/:id/resolve` 均支持通过 `cs_admin_session` Cookie 鉴权。
