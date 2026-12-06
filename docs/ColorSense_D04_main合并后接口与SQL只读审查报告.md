# ColorSense D04 main 合并后接口与 SQL 只读审查报告

审查日期：2026-12-06。目录：`D:\codex\colorsense`。分支：`feature/d02-outfit-studio`。HEAD：`70935fc0ecd8cb910b799669b50de0a396f7dde9`。

**最终状态：2. SQL 需要调整，暂时不能执行。**

D04 表结构与合入的 C 迁移未发现命名或字段冲突，但 D04 开启 RLS 后仅授予表权限，没有显式的 `service_role` 行访问策略。项目其他迁移专门配置该策略，避免依赖角色具有 BYPASSRLS。真实角色属性、表所有者、既有云端结构本轮均未查询，不能据此批准原 SQL 直接执行。此外，C 已有真实投稿实现，但 D04 草案不能原样提交；B 正式消费接口仍未发现。

本轮只读取代码、Git 历史和 SQL，运行隔离测试及不输出文件的类型检查；仅新增本报告。没有执行迁移、连接 CloudBase 验收、读取 `.env.local` 秘密值、修改代码/配置/既有文档、暂存、提交、推送或启动子 Agent。本文的“已实现”表示存在完整实现路径，不代表已通过当前云环境验收；仓库中的历史截图、历史 live 报告不作为本轮实测结果。

## A. Git 合并完整性

### A1. 分支、合并和工作区

| 检查 | 实际结果 |
|---|---|
| 当前分支 / HEAD | `feature/d02-outfit-studio` / `70935fc0ecd8cb910b799669b50de0a396f7dde9` |
| 本地 `origin/main` 跟踪引用 | 同为 `70935fc0ecd8cb910b799669b50de0a396f7dde9`；本轮未联网重新 fetch，不宣称检查时远程服务器必然仍相同 |
| 最新 main 合并提交 | `70935fc`，`Merge pull request #11 from ttyyxl/feature/member-c`；父提交 `1b883b0`、`c515836` |
| 前一整合提交 | `1b883b0`，合入 D01 的 PR #10 |
| 本地合入方式 | reflog 为 `70935fc merge origin/main: Fast-forward`；从 `dd63ac6` 快进，没有额外本地 merge commit |
| 合并引入范围 | `git diff dd63ac6..HEAD --stat`：200 个文件，新增 29,584 行、删除 755 行；`HEAD^1..HEAD` 统计相同 |
| 暂存区 | 空，无未解决冲突条目 |
| 已跟踪但未提交 | `context.md` 追加 47 行；`src/components/Navbar.tsx` 追加 4 行，保留桌面/移动端搭配创作入口 |
| 未跟踪 | D02–D04 代码、测试、Mock、迁移、交付及截图；三份前期报告/契约仍在。详见下表。不能将“未跟踪”误判为合并遗漏或本轮新建 |

合入文件按职责归类：C 的社区/投稿/媒体/审核/用户和画像 API、管理端及 C10；C 的 6 份 up/down SQL；相应页面、组件、测试及交付材料；公共 `src/lib/client/api.ts`、`src/lib/server/pg.ts`、Navbar、`tsconfig.json` 和 `package.json` 等。上述是**既有 main 合入内容**，并非本轮修改。

审查开始时的未跟踪范围：

| 范围 | 文件或目录 |
|---|---|
| SQL | `db/migrations/20261206_d04_create_cs_compositions.sql` 及 `.rollback.sql` |
| D 交付说明 | D02、D03、D03.1 旋转、D03.1 视觉补充、D03.2 横向图层、D03.2 工具箱自然高度、D04 共 7 份 |
| 前期报告/契约 | `docs/ColorSense_D01_公共基础与跨模块依赖只读审查报告.md`；`docs/contracts/ColorSense_全组跨模块接口与数据契约_V1.0.md`；`docs/contracts/ColorSense_全组接口确认与联调清单_V1.0.md` |
| 素材和证据 | `docs/artifacts/`、`mocks/d02/`、`mocks/d04/`、`public/mock/` |
| 功能源码 | `src/app/studio/`、`src/app/api/compositions/`、`src/components/composition/`、`src/lib/composition/`、`src/lib/server/compositions/` |
| 检查脚本/测试 | `scripts/check-d04-unauthenticated.mjs`；D02、D03、D031、D032、D04 五份测试 |

### A2. D02–D04 保留情况

| 阶段 | 现存实现依据 | 交付文档 |
|---|---|---|
| D02 | `src/app/studio/page.tsx`、`WardrobePicker.tsx`、`selection.ts`、`demo-assets.ts` | `ColorSense_D02_服装自由拼贴交付说明.md` |
| D03 | `editor.ts`、`CollagePreview.tsx`、`BackgroundSettings.tsx`、背景/未保存 hooks | `ColorSense_D03_画布自由编辑与背景创作交付说明.md` |
| D03.1 | `RotationControls.tsx`、`StudioTools.module.css` | 旋转与视觉精修、视觉精修补充两份说明 |
| D03.2 | `LayerStrip.tsx`、`layer-view.ts`、`CompositionStudio.tsx` | 横向图层管理与布局重构、工具箱自然高度两份说明 |
| D04 | `persistence/`、服务端 `compositions/`、4 个 Route Handler 文件、`CompositionPersistence.tsx`、2 份 SQL、3 份 Mock 和 D04 测试 | `ColorSense_D04_搭配持久化与创作衔接交付说明.md` |

将现存文件与合并前备份 `.tmp/main-merge-backup-20261206-212722/manifest.json` 比较：113 个文件全部存在，111 个 SHA-256 完全一致；差异仅为 `context.md` 和 Navbar，分别对应合并记录和导航整合。D02–D04 实现、交付说明、SQL、三份前期文档未被合入覆盖。D 系列 58 项测试本轮通过。

**结论：本地工作区保留完整；这些未提交文件不属于 HEAD 已提交内容，不能仅靠 HEAD 恢复它们。**

## B. C 接口审查

### B1. 实现路径和调用边界

存在完整的 `Route Handler → MemberCService → PgMemberCStore → pg.ts → CloudBase PostgreSQL REST` 路径。依据：`src/lib/server/member-c/runtime.ts:18` 默认创建 `PgMemberCStore`；内存 Store 切换仅供 `NODE_ENV=test`。因此社区投稿不是只有类型或 Mock；但迁移和服务端配置未在本轮真实验证，不能写成“当前云环境保证可调用”。

以下“可调用”仅指实现和协议是否齐备。C 数据库需要既有基础表及 C 的三份 up SQL。写入通常使用 `requireMemberCUser()`：验证普通用户 CloudBase 身份；单独的管理员 Cookie 不能替代普通用户投稿。审核使用 C 的 moderator/admin 规则。D 不应复制该角色体系。

| 接口 | 实际路径 | 实现状态 | D04 字段匹配 | 是否可直接调用 |
|---|---|---|---|---|
| POST `/api/community/posts` | `src/app/api/community/posts/route.ts:37`；`service.ts:973` | 真实 PG 投稿、确认、幂等、待审 | 支持扁平来源字段和图片 URL；不接收 D 草案结构 | 其他调用方可按 C 协议调用；**D04 不能原样调用**，尚未接线 |
| GET `/api/community/posts` | 同文件 `:14` | 真实信息流及筛选 | 公开社区 DTO，不是搭配列表 | 有实现；不替代 D 私人作品库 |
| GET/PATCH/DELETE `/api/community/posts/[id]` | `src/app/api/community/posts/[id]/route.ts` | 详情可见性、作者编辑/隐藏、软删除 | 接受 C 帖子 ID；PATCH 无布局/来源更新字段 | D 取得真实帖子 ID 后可按 C 契约访问；目前未接线 |
| GET `/api/me/posts` | `src/app/api/me/posts/route.ts` | 当前用户投稿列表 | 返回 C 帖子及状态 | 有实现；不是 `/api/compositions` |
| POST `/api/community/media/upload` | `src/app/api/community/media/upload/route.ts:15` | 真实图片校验、净化、本地写入 | multipart 文件，不是 `resourceId` | 开发存储可用路径已实现；D04 尚无导图/上传衔接 |
| GET `/api/community/media/[id]` | `src/app/api/community/media/[id]/route.ts:21` | 图片二进制、身份及帖子状态控制 | C 的 asset UUID/URL，不是 D01 资源解析器 | 有实现；生产存储及 B4 权限问题待确认 |
| POST `/api/community/moderation/posts/[id]/review` | 对应 `route.ts`；`service.ts:1673` | 审核及审计实现 | C 的 decision/reason；D 不设置审核结果 | 仅 C 授权审核者使用，D 无权直接代审 |
| GET `/api/community/moderation/queue` | 对应 `route.ts`；`service.ts:1623` | 待审/已发/处置队列 | 与 D 草案无直接映射 | 仅 C 审核权限 |
| 作品快照直接投稿接口 | 未发现单独 composition/publication snapshot Route | D01 有类型、D04 有导出草案 | 未实现资源 ID → C 媒体转换 | **没有现成专用接口**，不能因有契约就称已联调 |
| 服务端社区草稿 API | 未发现 | C 只有浏览器草稿工具 | 不接收 D 私人草案保存 | **没有**服务端 draft 状态/接口 |

### B2. 正式投稿协议、响应、状态及幂等

请求依据：`src/lib/member-c/validation.ts:164–211`、`service.ts:973–1092`。

| 字段 | C 已实现规则 |
|---|---|
| `title` / `content` | 标题可选 1–120；正文最多 5000；正文和图片不能同时为空 |
| `media` | 最多 9 张；每项 `url, alt, order, width?, height?, isAiGenerated?`；无视频/音频上传实现 |
| `sourceType` | `manual / ai_draft / canvas_snapshot / legacy` |
| `sourceId` / `sourceVersion` | 可选字符串，分别最多 120/64；版本不是 number；只存标记，没有读取 D 作品验证 ID、版本或归属 |
| `outfitItems` | 最多 20 项：`name, category, colorHex?, seasonTag?, owned, wardrobeItemId?`；不是画布 items |
| 其他内容 | `adaptedSeasons, seasonType?, colorPalette, tags, scenes, styles, isAiGenerated, aiLabel?, allowRecreation` |
| `userConfirmed` | 必填 boolean；false 返回 422 `CONFIRMATION_REQUIRED`；必须真实用户明确授权投稿 |
| `idempotencyKey` | 可选 8–128；按当前 uid + key 去重；相同键不同归一化内容返回 409 |
| 受保护字段 | 输入 `uid/status/reviewedBy/role` 被拒绝；身份和初始审核状态由 C 生成 |

成功返回 `{success:true,id,post,deduplicated}`：新建 201，重复 200。`post` 含 `id, author, title, content, coverUrl, media, sourceType, sourceId, sourceVersion, status, revision, publishedAt, createdAt, updatedAt, stats, viewerState`，以及季型、标签、单品摘要、AI 标记等；`reviewNote` 根据作者/审核身份过滤。完整 DTO 见 `src/lib/member-c/dto.ts:180`。

错误为 `{success:false,error:string,message:string,details?}`，不是 D01 的 `error.code` 嵌套结构，也没有 D01 `data/meta` 包络。应使用 C 的 `src/lib/client/member-c.ts:130` 中 `submitCommunityPost()` 或做明确适配，不能复用 D04 专用响应读取器直接解析 C。

新投稿一律 `pending_review`，不是 published。C 状态为 `pending_review/published/rejected/hidden/removed/deleted`；作者 PATCH 只能按状态机切换 `hidden/visible`，实质编辑已公开/被拒内容会重新待审；删除为软删除。审核 approve/reject/remove/restore 由 C 执行并记录审计。依据：`src/lib/member-c/state-machine.ts`、`service.ts:1141–1226,1673`。**没有 `draft` 或 `private` 作为投稿状态；C 的帖子状态也不能与 D01 异步任务/外部分发渠道状态混用。**

幂等不仅是注释：`pg-store.ts:504–568` 有 uid/key 查询和 23505 并发重放处理；`20261203_member_c_up.sql:191` 有 `(uid,idempotency_key)` 部分唯一索引；服务层比对 payloadHash。PATCH 不接受 D 的 revision 乐观锁字段，不能将 C `post.revision` 当成与 D CAS 相同的写保护。

### B3. D → C 精确字段映射

| D04 导出字段 | C 正式字段/能力 | 必要处理及边界 |
|---|---|---|
| `source.type="composition"` | `sourceType="canvas_snapshot"` | 显式转换；C 不解析嵌套 source |
| `source.id` | `sourceId` | 传 D 的 compositionId；D 仍保留作品归属验证 |
| `source.version` number | `sourceVersion` string | `String(revision)`；不得混用 canvas schema 版本与作品 revision |
| `coverResourceId` | 无对应入参；返回 `coverUrl` | 需真实导图、授权与存储；C 当前取 `media[0].url` 作封面 |
| `mediaResourceIds` | `media[].url` | 资源 ID 不能拼成假公开 URL；C upload 返回真实 asset URL 后才能使用 |
| `captionSnapshot` | `content` | 文案必须经用户确认；当前 D 导出为空，不满足纯文字投稿条件 |
| `sourceMark="D_COMPOSITION"` | 无该字段 | C 已有 sourceType；是否增加额外标记待 C 确认，D 不改 C schema |
| `requestedVisibility="private"` | POST 不支持 | 不能静默变成投稿；先保留 D 私人作品，明确确认进入 C 待审流程 |
| `itemsSummary` | `outfitItems` | 要补 name 等映射；仅 ownership=owned 才置 owned=true，心愿/未知不得标已拥有 |
| `ownerUserId` | C 由认证 actor.uid 生成 | 不当作作者身份输入；C 不据此授权 |

把现有 `publicationDraft` 原样 POST 会缺少 `userConfirmed`，并且嵌套来源/资源字段不是 C 入参。C create schema 不是 strict，其他未知字段可能被剥离；**不能将“未报未知字段错误”误判为来源/资源已经保存。**

后续可采用 C 已实现的结构，以下仅为映射示意，未执行、未产生帖子；图片 URL 必须来自真实授权上传结果，确认值必须来自真实用户操作：

```ts
// 建议的 D 侧适配形态，不是当前已接入代码。
await submitCommunityPost({
  title: saved.name,
  content: userConfirmedCaption,
  media: [{ url: uploadedAsset.url, alt: saved.name, order: 0 }],
  tags: userConfirmedTags,
  sourceType: "canvas_snapshot",
  sourceId: saved.compositionId,
  sourceVersion: String(saved.revision),
  isAiGenerated: false,
  allowRecreation: false,
  userConfirmed: explicitSubmissionConfirmation,
  idempotencyKey: submissionKey, // 固定同次提交，内容改变须重新确认
});
// 读取 post.status；pending_review 不能显示为“已公开”。
```

### B4. 图片存储及需要 C 确认的权限风险

1. 上传真实实现支持 JPEG/PNG/WebP/GIF，单张 8 MiB，检查文件内容并用 sharp 解码/净化、限制尺寸；返回 `{success:true,asset:{id,url,mimeType,sizeBytes,width,height,storageMode}}`。当前默认 `LocalDevCommunityMediaStorageAdapter` 保存到 `uploads/community-media/*.bin` 和元数据 JSON，位于 public 之外。它是实际本地文件存储，不是纯 Mock，也不是已确认的 CloudBase Storage。
2. 默认 `storageMode="local_dev_only"`；有 `putObject/getObject/deleteObject` 接口但没有已接好的生产云适配器，不能依赖多实例持久化。与 D01 `StorageAdapter` 不是同一个接口，不能直接互换。依据：`media-storage.ts:233–333`。D04 封面/背景仍未接通，不能因为 C 新增 upload 就称已完成。
3. GET 媒体根据关联帖子状态、媒体 owner、作者和 C 审核权限决定访问；公开帖子允许公开读取，未公开媒体原则上限作者/owner/审核人员；仅关联已删除帖子时普通访问返回 404。返回二进制及相应缓存头，不是临时签名 URL。
4. **静态权限风险，需 C 配合确认：**投稿及作者 PATCH 接受 `media[].url`，仅校验 URL 形态，没有查当前 C 媒体 owner 或授权；媒体 GET 的非公开分支又允许“引用该媒体的帖子作者”访问。若用户取得他人的私有媒体 UUID/URL 并把它写入自己的待审帖子，现有调用链可能把引用者当作可读作者。依据：`validation.ts:26–52,164`、`service.ts:973–1092,1141–1216`、媒体 GET `:40–85`。本轮没有真实请求复现，不宣称已经发生数据泄漏；现有内存测试通过也不能排除该风险。应由 C 验证并完善本域提交媒体授权/引用规则，D 不代改 C 业务。
5. `sourceId/sourceVersion` 当前仅长度校验，不能作为 D 作品所有权证明。正式衔接必须明确 D 验证快照归属、C 接受来源的信任边界；不能因来源字符串存在就将 D 私人资源公开。

C 浏览器草稿位于 `src/lib/client/community-draft.ts`，按 uid 保存文字及已上传媒体元数据；不是服务端投稿草稿。现有 `community/publish/page.tsx:271` 使用 `sourceType:"manual"`，未发现接收 D composition 查询参数/导出并转换为 canvas_snapshot 的实现。

### B5. 其余 community 路由逐项记录

下表均已跟读 Handler 对应服务方法，不只依据文件名；路径均对应 `src/app/api` 下同名目录的 `route.ts`。除媒体二进制外，成功均另含 `success:true`；错误统一采用 B2 的 C 错误结构。它们不是 D04 作品保存/投稿的替代接口。

| 接口和方法 | 请求/成功响应主要字段 | 认证与归属 / 数据落点 |
|---|---|---|
| GET `/community/posts/[id]/comments` | cursor、limit；comments,total,nextCursor | 可选用户，受帖子可见性控制；cs_post_comments |
| POST 同上 | content,parentId?；id,comment | 普通用户，作者取 token；cs_post_comments |
| DELETE `/community/posts/[id]/comments/[commentId]` | 路径 IDs；id,status | 评论 owner 或 C 审核角色；软删除/移除 |
| PUT/DELETE `/community/posts/[id]/like` | 路径 ID；liked,likeCount | 普通用户，按 uid 设置/取消，cs_post_likes |
| GET/POST `/community/posts/[id]/likes` | GET→liked；POST→liked,likeCount | 旧兼容入口；POST 为切换语义，不能当幂等设置 |
| PUT/DELETE/POST `/community/posts/[id]/favorite` | PUT/POST：sceneCategory,styleCategory,note；favorited,favoriteCount,favorite? | 普通用户；POST 是 PUT 别名；cs_post_favorites |
| GET `/community/posts/[id]/recreation` | 路径 ID；recreation（allowed/reason/authorUid/单品/来源/checkedAt/contractVersion） | 可选用户；校验公开、allowRecreation、屏蔽关系；不是 AI 生图入口 |
| POST `/community/posts/[id]/recreation-events` | dedupeKey,recreationId?,actorUid?；postId,recorded,recreationCount | 普通用户及复刻授权；实际 actor 取认证 uid；cs_engagement_events 幂等事件 |
| POST `/community/reports` | targetType,targetId,reason,detail；report（201） | 普通用户，cs_community_reports |
| GET `/community/users/[id]` | 路径用户 ID；profile,posts | 可选用户，公开画像及帖子按隐私/屏蔽过滤 |
| PUT/DELETE `/community/users/[id]/follow` | 路径 ID；following,followerCount | 普通用户，cs_user_follows，不能前端指定 follower |
| POST `/community/moderation/reports/[id]/resolve` | decision=dismiss/remove_target,note；report,audit | C 审核角色，报告与审计表 |
| POST `/community/moderation/appeals/[id]/resolve` | decision=approve/reject,note；appeal,audit | C 审核角色，申诉与审计表 |

审核队列返回 pendingPosts、publishedPosts、flaggedPosts、rejectedPosts、removedPosts、open/resolvedReports、open/resolvedAppeals、recentActions、counts；审核帖子请求 `{decision,reason}`，响应 `{post,audit}`。这些权限和状态仍由 C 维护。互动/媒体接口没有 D04 的 compositionVersion、布局或作品资源 ID 入参，也没有新增 D 业务表。

## C. B 接口与 D04 当前对接

本轮检索覆盖当前 `src/app/api`、`src/lib` 中 community/publication/publish/draft/moderation/review/post/sourceMark/composition 及 main 引入路由。**未发现 main 新增 B 的“接收 D 搭配方案并创建 AI 创作任务”正式 API。**

| 对象 | 合并后实际情况 | 对 D04 的影响 |
|---|---|---|
| `/api/outfit-inspiration` | 既有季型、profile、scene、occasion 等输入；与合并前相比该目录无改动 | 不接收 D04 画布，不是 composition 消费入口 |
| `/api/generate-style-image` | 既有按 diagnosisId 查询当前用户诊断、处理可选参考图的接口；本次合并未改 | 不接收 Composition 结构/assetAuthorization，不能强行当 B 联调入口 |
| GET/POST `/api/me/persona/creator-context` | main 新增 C 维护的创作偏好上下文；personaId、overrideStyle/Tone/Platform/VisualPreference，返回 `{success:true,context}` | 是 C→创作端偏好接口，不是 B 接收 D 布局；仍受 C 隐私规则 |
| C10 统计 | `service.ts:2360,2634` 明确将 B 生图/草稿、D 外部渠道指标标为 unavailable/null | 没有新接好的 B/D 成果汇总，不得填假统计 |
| D04 B 导出 | `src/lib/composition/persistence/export.ts:10`；GET `/api/compositions/[id]/export?target=B` | 已实现 owner-only 布局导出，但始终 pending_integration，不触发生图 |

D04 B 导出的字段逐项核对：compositionId=服务端作品 UUID；version=作品 revision（即语义上的 compositionVersion，并没有另加同名顶层字段）；canvas 保留尺寸、背景色和 canvasVersion；items 保留 itemId/category、位置、宽高、scale/rotation/zIndex/visible/locked/ownership。**resourceId、coverResourceId、previewResourceId 全为 null**，逐项 `assetAuthorization.authorized=false,purpose="ai_reference",reason="demo_only"`。这是刻意限制演示素材，不能误读为丢失字段或已授权参考图。非 demo 来源导出当前拒绝。

B 可读取符合 D01 `OutfitCompositionSchema` 的布局；尚不能据此完成真实试穿/生图。待 B 确认：实际消费路由、是否同时需要原始单品引用/完整拼贴图/布局、授权凭据及版本失效策略、任务回执。D 不修改 B 的 Prompt、生成流程、额度和任务表。

### C1. D04 本身的真实路径与调用

用户提示中的 `src/lib/contracts/composition.ts`、`src/lib/server/compositions.ts` 不存在；实际为 `src/lib/composition/persistence/contracts.ts` 与 `src/lib/server/compositions/{repository,http}.ts`。

| D04 接口 | 已实现行为 |
|---|---|
| POST `/api/compositions` | `{name,snapshot,clientRequestId}`；服务端生成 id/user_id；按用户和 key 幂等创建 |
| GET `/api/compositions` | 当前用户 active 列表，最新 100 项 |
| GET `/api/compositions/[id]` | 当前用户 active 作品，隐藏其他用户记录 |
| PATCH 同上 | `{name,snapshot,revision}`；按 id/user_id/revision/active 条件更新，revision+1 |
| DELETE 同上 | `{revision}`；相同条件软删除，不删 A/C 数据或图片 |
| GET `/api/compositions/[id]/export?target=B\|C` | 先鉴权及查当前用户作品，再返回降级导出；无 B/C POST 副作用 |
| GET `/api/compositions/capabilities` | 鉴权后返回 databaseReady/storage/B/C；无数据库连通性检查 |

客户端复用 `src/lib/client/api.ts` 携带当前 CloudBase Token，私有 D API 复用 D01 `requireAuthenticatedUser()`→`verifyAuth()`；不会接受前端 userId 作身份。作品 owner 与演示目录 sourceOwnerUserId 含义不同。保存/恢复逻辑分别在 `CompositionPersistence.tsx`、`persistence/mapping.ts`；本轮回归保留拖动、旋转、图层、横向卡片及保存基线。

## D. SQL 兼容性

### D1. 全部迁移与表空间

静态扫描 `db/schema.sql`、`db/colorsense_init.sql` 及 `db/migrations/` 的全部 8 份 SQL，并核对 main 引入的 6 份 C SQL。基础两份 SQL 是同一基础建库方向，不能把二者当成必须依次重复执行的迁移。

| SQL | 表/变更 | 与 D04 的关系 |
|---|---|---|
| 基础 schema/init | cs_diagnoses、cs_users、cs_outfit_records、cs_community_posts、cs_post_likes、cs_post_comments | 无 cs_compositions；cs_outfit_records 是既有穿搭记录，不应挪用为 D 拼贴表 |
| `20261203_member_c_up.sql` / down | 扩展用户、社区帖子/评论；新建 favorites、reports、moderation_actions、appeals、blocks、follows、notifications、engagement_events | 无 D04 表、索引、策略同名；C 投稿需要此升级，down 会撤回 C 字段，不应为验 D04 执行 |
| `20261205_member_c_admin_auth_up.sql` / down | cs_admin_accounts、用户 role 约束及索引/策略 | 外键到 cs_users；不依赖/修改 D04 |
| `20261206_member_c_c10_up.sql` / down | cs_creator_personas、用户活动画像字段/回填、统计索引 | 依赖 C 基础升级；不涉及 D04 表 |
| `20261206_d04_create_cs_compositions.sql` / rollback | 仅 public.cs_compositions、其主键/唯一约束/活动列表索引及权限 | 无 A/B/C 业务对象写入 |

没有任何其他 SQL 引用 `cs_compositions`。C 的 source_id/source_version 是文本来源标记，没有指向 D 表的外键或建表顺序依赖。D04 自身也没有外键，不依赖 C 的 cs_users 记录先创建。

### D2. 逐项检查

| 检查项 | 结论及依据 |
|---|---|
| 同名表 | 仓库未发现；真实云库是否存在未知。D up 第 3 行直接 CREATE TABLE，已有同名表会失败，不能覆盖 |
| 重复索引 | `cs_compositions_owner_updated` 未与其他 SQL 重名；隐含主键/唯一索引属于 D 自己。基础脚本相互重复不是 D 冲突 |
| 字段类型 | id/client_request_id 为 UUID；name/user_id/resource ref 为 text；snapshot JSONB；版本/revision integer；时间 timestamptz；与 Repository Row 和显式写入匹配 |
| 用户字段 | D user_id text 与基础 cs_users.user_id、C 帖子 uid text 兼容；命名不同，通过认证 uid 映射，不需要改 C 字段 |
| 主外键 | D 主键 id；唯一(user_id,client_request_id)；无外键，无跨成员级联删除 |
| schemaVersion | SQL=1，应用 canvasSchemaVersion=1；JSONB SQL 只检查 object，深层约束依赖应用 Zod，不宣称数据库已验证全部布局 |
| RLS 启用 | 第 18 行确实启用；未 FORCE RLS，所有者/特权绕过情况取决于真实角色 |
| 用户隔离 | 应用所有读/写条件使用认证 uid；SQL 没有逐用户策略，因为设计为服务端管理员 REST，普通用户不得直连 |
| service role 权限 | 第 21 行只 GRANT SELECT/INSERT/UPDATE；**无 CREATE POLICY**，普通受 RLS 限制的 service_role 会遇到默认拒绝。GRANT 不能替代 RLS 策略 |
| 与既有 RLS 的一致性 | `db/schema.sql:141–165`、C up `:355–390`、admin up `:56–62`、C10 up `:95–107` 都显式建 service_role 策略。它们枚举固定表，不会自动覆盖 D 新表 |
| schema/role 前提 | D 脚本直接引用既有 public/service_role，没有角色存在检查或 schema USAGE 授权。基础迁移可能已授予，但本轮不能验证；不应创建另一套角色或暴露匿名权限 |
| updated_at | 没有触发器及函数依赖；插入用默认/应用时间，PATCH/DELETE 由 Repository 设置 updated_at。手工 SQL 更新不会自动维护；当前应用路径兼容 |
| UUID 扩展 | 应用 randomUUID 显式供值；无需新增 uuid 扩展或默认函数 |
| 重复执行 | up 的表/index 没有 IF NOT EXISTS；首次事务可回滚失败，但成功后二次执行会报同名。rollback 也非幂等。应通过迁移记录及结构预检防重复，不能盲加 IF NOT EXISTS 掩盖不兼容 |
| rollback 范围 | 仅 DROP TABLE public.cs_compositions，无 CASCADE，不主动删除其他表；但会永久删除该表所有 D 作品及其附属索引/约束。若未来有跨表依赖，默认 RESTRICT 会阻止，不可擅改 CASCADE |
| 顺序 | C 路径为既有基础库→C03→admin auth→C10；D04 与 C 业务表无依赖，但仍需要基础角色/schema/REST 条件。不能把“仓库已有迁移”当成“云端已执行” |
| REST 兼容 | 使用现有 `pg.ts` 服务端 CloudBase REST；main 把环境变量读取改成运行时函数，未改 pgSelect/pgInsert/pgUpdate 调用签名；类型检查及离线回归通过 |

### D3. SQL 阻塞的具体解释与建议

D04 up 第 18–21 行：

```sql
ALTER TABLE public.cs_compositions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cs_compositions FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.cs_compositions TO service_role;
```

没有行访问策略时，受 RLS 限制的角色默认拒绝；若实际 REST 角色具有 BYPASSRLS、superuser 或适用的所有者绕过，则现脚本可能工作。**本轮无法确认这些条件，不能将“缺策略”说成所有 CloudBase 环境必然执行失败，也不能凭变量名/代码注释证明角色可绕过。**

建议后续经批准，仅调整 D04 自己的 SQL：按项目基线显式配置仅适用于 cs_compositions 的 service_role 访问策略，并核对 schema 权限；仍由应用逐请求强制 owner 过滤，不开放 PUBLIC/匿名/前端用户。不要改 C 表、C 策略、全局角色 BYPASSRLS 或数据库架构。本轮未作上述调整。

执行前应由数据库维护者只读确认：实际目标环境；表是否存在及 columns/constraints/indexes；RLS 开启情况与 pg_policies；实际 REST 角色、rolbypassrls、表所有者、schema/table grants；C 各迁移执行记录及真实结构；可恢复备份。随后才决定一次性迁移/受控修复，迁移失败不得直接关闭 RLS。静态检查与字符串迁移测试都不能代替 PostgreSQL 执行或 CloudBase REST 权限验收。

## E. 真实验收条件及未完成依赖

### E1. D04 就绪核对

| 条件 | 当前代码结果 | 本轮真实验证边界 |
|---|---|---|
| 数据库开关 | `repository.ts:38` 要求 `COMPOSITIONS_DB_READY === "true"` 且 `isDatabaseConfigured()` | 代码及开关拒绝测试通过；不读取 .env.local，不证明运行进程当前值 |
| 开关关闭 | endpoint 先鉴权再 ready 检查，阻止 Repository 调用，不退回假保存 | 隔离测试通过；capabilities 本来就不查 DB |
| 开关开启 | 生产 Repository 使用 `pg.ts`，不是 Memory；REST 地址由现有 CloudBase env ID 生成，服务端密钥仅服务端使用 | 未向真实库请求；存在配置不等于表/权限可用 |
| Mock/真实区分 | Mock JSON 明确 mock；demo 是素材来源，保存库则只走真实 PG 或明确失败 | Demo 衣橱不等于 Mock 数据库；未保存不能称成功 |
| CRUD 隔离 | list/get/byRequest/update 过滤认证 user_id；新增 owner 来自 token；DELETE 为 owner+revision 条件软删除 | 内存 Repository 隔离/冲突测试通过；真实 DB 双用户未验 |
| revision | update/delete 比较 id+user_id+revision+active，再递增；0 行返回 CONFLICT | 隔离并发测试通过；待真实 REST 确认返回行为 |
| 退出重新登录恢复 | GET 列表/记录和 hydrate 已实现；UID 稳定且 DB/素材可读时可恢复 | **本轮未验收**登出、重登、跨进程、另一用户隔离 |
| 保存结构 | 1080×1350 logical-center，保留 scale/rotation/layer/locked/visible，最多 6 类且连衣裙互斥 | D02–D04 回归通过；8/15 件不属当前真实规则验收 |
| 封面/背景图片 | resourceId=null、cover.status=unavailable；浏览器背景不入 JSON，显式确认仅保存布局 | 仍未完成真实存储/恢复，不能标完整媒体保存 |
| B/C 提示 | capabilities 和 export 始终 pending_integration；UI 没有真实 C 提交或 B 生图 | 提示仍明确；其中“待 C 确认投稿接口”表述已滞后，应在后续适配时更新 |
| 超时/重试 | 15 秒等待边界；不自动重试；底层 pg fetch 未取消，超时写入仍可能完成 | 必须用原 clientRequestId/列表与 revision 核实；不能换 key 直接重发 |

保存、列表、读取、更新、删除服务端代码已具备；**当前最多可以认定“纯色背景 + Demo 单品布局”的真实 DB 验收待准备，不能认定完整 D04 云端/媒体/B/C 已验收。**

### E2. 按维护人拆分后续依赖

| 维护人 | 待完成事项 | 优先级 / 验收影响 |
|---|---|---|
| D 自己 | 经批准补齐本表 RLS 策略及预检/执行说明；保持版本与 owner 检查 | 进入真实 DB 验收前阻塞 |
| D 自己 | 按 B3 新增 D→C 适配、真实确认/幂等、结果状态读取；更新旧 D04 说明中的 C 接口现状 | 当前没有接线，不能宣称已投稿；不改 C 内部 API |
| D 自己 | 真实封面/预览导出、资源适配及背景资源保存恢复 | 需先确认存储配置；现有空引用必须保持诚实提示 |
| C 配合 | 确认 media URL 引用者授权风险、来源 ID/version 信任边界、private 与送审语义；确认 C 迁移/审核账号及媒体存储接入规则 | 正式私人素材→社区联调前必要；D 不能代修 C 权限业务 |
| B 配合 | 提供实际消费 API、任务回执、素材授权需求、版本/失效处理；确认原素材/拼贴图/布局分别用途 | B 生成业务尚不能联调；不得使用 demo_only 素材生图 |
| A 配合 | 真实衣橱 Provider/API、稳定 item/resource 引用、归属/拥有/失效及用途授权验证 | 当前新真实 wardrobe 素材保存/导出受限；D 只读 A，不替代衣橱逻辑 |
| 用户/数据库维护者 | 确认测试目标库和备份、现有对象与角色权限、审核并手工执行修订后 D SQL；确认 C 迁移已执行及 REST schema cache | 本轮不代执行 SQL；不要先在生产试验 |
| 用户/部署维护者 | 确认现有 CloudBase 服务端凭据/存储供应商与桶/权限；迁移验证后再配置开关并重启 | 不改 .env.local，不虚构桶或签名 URL |

完成 SQL 调整及测试库权限确认后，可以先做 D 自己的布局 CRUD 双账号验证，不要求等 B/C 全部联调才验 D 表；媒体完整性和跨模块链路必须单列未通过项。建议真实验收顺序：账号 A 创建→列表/读取→更新同 ID/revision→旧 revision 冲突→账号 B 读取/更新/删除拒绝→账号 A 重新登录恢复→软删除不可见→网络未知结果幂等核实。以上为待人工批准的验收计划，本轮未执行。

## F. 本轮验证记录与最终结论

### F1. 可重复执行命令和结果

以下均在合并后的当前工作区实际运行，不沿用旧报告结果：

```powershell
node --import tsx --test tests/d01-shared.test.ts tests/d01-contracts.test.ts tests/d02-selection.test.ts tests/d03-editor.test.ts tests/d031-rotation.test.ts tests/d032-layers.test.ts tests/d04-persistence.test.ts
npm run test:offline
node --import tsx --test tests/member-c-domain.test.ts tests/member-c-api.test.ts tests/member-c-migration.test.ts
npm run lint
node scripts/check-d01-types.mjs
git diff --check
```

| 验证 | 本轮结果 | 限制 |
|---|---|---|
| D01–D04 测试 | 58/58，通过；D04 15 组包含在内 | Repository/鉴权替身，不连接真实 DB |
| 项目 offline | 196/196，通过 | 离线回归，不证明外部模型或云服务可用 |
| C domain/api/migration | 12/12，通过 | API 测试用隔离 Memory Store；SQL 测试为静态/模拟，未执行迁移 |
| ESLint | exit 0 | 无代码修改；不等于权限链全部正确 |
| 当前项目 TypeScript | exit 0，307 个 root files | 脚本使用 noEmit、incremental=false；work 旧快照排除；无生成类型缓存 |
| Git diff whitespace | exit 0 | 仅提示既有两文件未来 Git 处理时 LF/CRLF 转换，不是本轮改动 |
| SQL 静态对象核对 | 基础 2 份 + migrations 8 份；无外部脚本声明/引用 D 表，无 D 索引重名 | 自定义文本/代码核对，不是 SQL 引擎解析、迁移执行或数据库结构查询 |
| 真实 CloudBase / 登录恢复 / C 投稿 | 未执行 | 任务只读，不能把缺少实测写成通过 |

未运行生产构建、全量含媒体落盘的 C 测试、带真实账号的 HTTP 投稿/浏览请求。部分 C GET 详情会记浏览事件，本轮也没有调用，避免只读审查触发业务写入。

只读完整性复核：审查开始与结束对既有 671 个 Git 跟踪/未跟踪文件（排除环境秘密文件）逐一比较 SHA-256，全部未变、无缺失；仅多出本报告。context.md、Navbar、原三份文档、代码、测试和 SQL 均保持审查开始时内容。

### F2. 最终选择

**2. SQL 需要调整，暂时不能执行。**

依据是 D04 上线所需的 service_role/RLS 行访问尚缺明确保障，且真实云库结构及权限未确认；不是发现同名表，也不是要求迁移到另一数据库。先在 D 自有 SQL 范围补齐与既有项目一致的策略及执行前检查，再申请测试库执行验收。

C 已有真实 PG 投稿、图片和审核实现，D04 需要明确字段映射和媒体授权衔接；C 私有媒体引用权限风险须由 C 核实。B 的正式搭配消费接口仍未发现。它们都不能由“SQL 执行成功”替代验收。

本轮停止于报告交付；没有修复以上问题，也没有开始 D05。后续修改 SQL、D 适配或真实数据库验收，等待人工确认范围后再执行。
