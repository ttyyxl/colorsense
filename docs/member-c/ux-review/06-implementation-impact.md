# 改动影响评估、跨模块契约兼容性与下轮开发清单

---

## 一、本轮已完成代码改动清单（最小必要修复）

| 文件路径 | 改动类型 | 改动目的与边界说明 |
|---|---|---|
| [src/lib/client/admin-session-store.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/client/admin-session-store.ts) | 新增导出函数 `shouldShowNavbarAdminEntry` | 当普通用户登录态加载中或已登录（`authLoading \|\| isAuthenticated`）时强制返回 `false`，防止双会话在普通社区暴露管理后台 |
| [src/components/Navbar.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/components/Navbar.tsx) | 最小条件收口 | 桌面端/移动端「管理后台」按钮受 `showAdminNav` 控制；从普通用户下拉菜单移除 `管理后台 (username)` 分支；保留白名单审核员兼容与各自独立退出作用域 |
| [src/lib/server/member-c/auth.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/auth.ts) | 鉴权函数拆分 | 新增 `getOptionalRegularUser`、`requireModeratorActor`、`requireUserOrModerator`；`requireUser` 禁止回退读取 `cs_admin_session` Cookie（遇纯管理员 Cookie 拒绝 `401 USER_SESSION_REQUIRED`） |
| [src/lib/server/member-c/runtime.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/runtime.ts) | 导出新鉴权包装器 | 导出 `getOptionalMemberCRegularUser`、`requireMemberCModerator`、`requireMemberCUserOrModerator` |
| `src/app/api/community/posts/route.ts`、`users/[id]/route.ts`、`posts/[id]/recreation/route.ts` | 切换 `getOptionalMemberCRegularUser` | 普通读流、公开主页、复刻授权检查不误用后台管理员会话 |
| `src/app/api/community/moderation/{queue,posts/[id]/review,reports/[id]/resolve,appeals/[id]/resolve}/route.ts` | 切换 `requireMemberCModerator` | 保留 `/admin` (`X-Admin-Context: 1`) 与审核白名单调用 |
| `src/app/api/community/posts/[id]/comments/[commentId]/route.ts` | 切换 `requireMemberCUserOrModerator` | 允许评论本人或授权审核员删评 |
| [src/lib/client/api.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/client/api.ts) | 错误文案优化 | `apiJson` 优先抛出服务端中文 `payload.message`（保留 `err.code` 与 `err.status`），避免界面裸露 `POST_NOT_FOUND` |
| [src/lib/client/member-c.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/client/member-c.ts) | 新增可选 `adminPreview` 选项 | `fetchPostDetail` 与 `fetchPostComments` 支持在 `adminPreview: true` 时透传 `X-Admin-Context: 1` |
| [src/app/community/posts/[id]/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/posts/%5Bid%5D/page.tsx) | 修复水合竞态与预览 | 等待 `!authLoading` 后请求详情并透传 `?adminPreview=1` |
| [src/app/admin/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/admin/page.tsx)、[src/app/moderation/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/moderation/page.tsx) | 预览链接带参 | 点击「查看详情页」跳 `/community/posts/[id]?adminPreview=1` |
| [src/app/me/persona/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/me/persona/page.tsx)、[src/lib/server/member-c/service.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/service.ts) | 修复 P0 崩溃 | 对部分 `CreatorPersona` 与 `PrivacySettings` 字段进行默认值数组归一化，消除 `.includes()` 报错 |
| [tests/member-c-admin-auth.test.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/tests/member-c-admin-auth.test.ts) | 新增回归用例 | 覆盖 5 种导航态、5 个普通接口拦截管理员 Cookie、审核删评兼容与双会话隔离 |

---

## 二、跨模块契约（K01–K16）兼容性分析

对照《ColorSense 全组跨模块接口与数据契约 V1.0》与《ColorSense 全组接口确认与联调清单 V1.0》：

| 契约编号 | 契约名称 | 下一轮 UX 重构影响评估 | 兼容保证措施 |
|---|---|---|---|
| **K01** | 统一身份与动作权限 | **增强安全性，完全兼容** | `requireMemberCUser` 与 `requireMemberCModerator` 严格分离普通会话与后台会话，A/B/D 统一 Bearer Token 调用不受任何影响 |
| **K06** | 公开作品与复刻许可 | **前端展示优化，接口零破坏** | `cs_community_posts.allow_recreation`、`outfit_items`、`adapted_seasons`、`color_palette` 保留全部数据库列与 `GET /recreation` / `POST /recreation-events`；仅在无单品/色盘且不可复刻时不突出渲染按钮 |
| **K07** | 私人收藏及灵感引用 | **仅简化详情页交互，接口不变** | `PUT /api/community/posts/:id/favorite` 本身支持默认分类与幂等更新，改为一键收藏完全兼容成员 A 读取 `inspirationRef` |
| **K11** | B/D 作品站内审核投稿 | **页面表单解耦，API 完全兼容** | 普通发帖页精简为 4 项编辑区并移除默认写死的假色盘/场景/风格；`POST /api/community/posts` 仍完整支持 `ai_draft` 与 `canvas_snapshot` 传入 `sourceId`、`sourceVersion`、`outfitItems`、`isAiGenerated` |
| **K12** | 站内结果查询与作者管理 | **增强查询与重提体验，接口兼容** | `GET /api/me/posts`、`PATCH/DELETE /api/community/posts/:id` 与状态机保持不变；新增「修改重提」按钮直接复用现有 `PATCH` 重审流转 |
| **K16** | 创作画像及隐私上下文 | **修复空数组崩溃，增强稳定性** | `GET/PUT /api/me/persona` 与 `creator-context` 结构不变，归一化保障成员 B 读取数组永不为 `undefined` |

---

## 三、数据库与接口影响评估（下一轮实施）

1. **数据库结构**：
   - **无需删除或破坏 `cs_community_posts` / `cs_users` 任何现有字段**；
   - **图片上传与待审访问隔离**：若下一轮采用「本地私有目录 + `/api/community/media/[assetId]` 鉴权代理」作为成员 D 云存储到位前的最小安全过渡方案，可在内存/元数据索引或轻量表 `cs_community_media`（可选：记录 `id`, `uid`, `storage_key`, `mime_type`, `post_id`, `created_at`）中关联归属，或在文件名/清单中维护作者 UID；**不擅自修改共享云端核心表结构**，任何新表迁移需先经团队/用户授权。
2. **后端校验微调（非破坏性）**：
   - `createPostSchema`（[validation.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/member-c/validation.ts#L160)）：建议放宽为 `refine(data => data.content.trim().length > 0 || data.media.length > 0, "请填写正文或至少上传一张图片")`，允许纯晒图带 Tag 投稿，同时兼容历史纯文本帖（`media: []` 且 `content` 非空）。

---

## 四、责任划分：成员 C 独立完成 vs 跨成员依赖

| 事项 | 归属方 | 当前状态 / 阻塞说明 |
|---|---|---|
| **极简 4 项普通发帖页重构（含本地草稿防丢失、标签芯片、默认空值清理）** | **成员 C 独立解决** | 无需等待 A/B/D，下一轮即可全量交付 |
| **社区首页双列瀑布流、单搜索框、卡片减负** | **成员 C 独立解决** | 完全基于现有 `GET /api/community/posts` |
| **详情页媒体轮播、一键收藏、直接关注、更多菜单收纳** | **成员 C 独立解决** | 复用现有点赞/收藏/关注/举报接口 |
| **个人中心 `/me` 信息架构重排（去除研发联调术语、首屏直出我的作品）** | **成员 C 独立解决** | 无需外部接口阻塞 |
| **移动端触控热区（`>=40px`）与底部操作栏适配** | **成员 C 独立解决** | 纯前端样式重构 |
| **社区本地图片上传（最小安全私有代理版）** | **成员 C 可先做最小过渡；生产持久化依赖成员 D** | 若需跨实例云端对象存储持久化与 CDN 分发，**阻塞于成员 D 提供 CloudBase COS 上传凭证与公共资源契约**；成员 C 绝不自建重复存储平台 |
| **个人中心「AI 创作草稿箱」真实列表展示 & 成员 B 快照直投** | **依赖成员 B** | 需 B 对接 `/api/me/persona/creator-context` 与草稿来源接口 |
| **个人中心「心愿单」与帖子「同款复刻」真实闭环消费** | **依赖成员 A** | 需 A 在 `/wardrobe?recreatePostId=...` 消费 `GET /recreation` 并回传 `POST /recreation-events` |
| **个人中心「外部社交账号与多渠道分发」** | **依赖成员 D** | 需 D 对接 OAuth 与分发状态查询 |

---

## 五、下一轮建议集中修改优先级清单（待确认后实施）

1. **第一批（P0 核心闭环）**：
   - 落地本机多图选择 / 拖拽 / 预览 / 排序 / 进度重试组件 + 私有待审隔离代理 `/api/community/media/{upload,[assetId]}`（预留成员 D COS 适配器接口）；
   - 将 `/community/publish` 重构为极简 4 项发布页 + `localStorage` 本地草稿自动保存防丢失 + 高级设置折叠（清除写死的默认假色盘/场景/风格）。
2. **第二批（P1 高频体验升级）**：
   - 重构 `/community` 为紧凑搜索条 + 推荐话题 + 桌面/移动瀑布流卡片；
   - 重构 `/community/posts/[id]` 为媒体轮播优先 + 一键收藏 + 作者栏直出关注 + `···` 更多菜单；
   - 重排 `/me` 首屏为「我的作品（含待审核/已驳回快捷重提）」与收藏/通知，移除研发联调文案。
3. **第三批（P2 细节与性能）**：
   - 全站移动端按钮热区统一 `>= 40px`；
   - `/community/users/[id]` 作品卡补充封面图；
   - `submitPost` 查库改为并行查询降低响应延迟。
