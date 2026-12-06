# ColorSense 社区模块 UX 与缺陷分级清单（P0 / P1 / P2）

> 说明：以下每一项均来自本轮真实 Chrome 操作与源码对照；对于本轮已按边界最小修复的 P0 缺陷，均明确标注 **[已在本轮最小修复并回归]**，其余待用户确认后在下一轮集中实施。

---

## P0 级问题（功能不可用、数据丢失、身份混淆、权限/崩溃问题）

### P0-01｜双会话共存时普通用户界面展示「管理后台」且服务端允许管理员 Cookie 穿透普通接口（2.2）**[已在本轮最小修复并回归]**
1. **问题编号**：`P0-01`
2. **所属页面及功能**：全站顶栏导航（[Navbar.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/components/Navbar.tsx)）、账号下拉菜单及所有普通用户业务接口（[auth.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/auth.ts)）
3. **实际 Chrome 操作复现步骤**：
   - 修复前在 `9231` 浏览器窗口先访问 `/admin/login` 登录 `qa_ux_admin`，再打开 `/login` 登录普通用户 A 并访问 `/community`；
   - 刷新社区首页后展开右上角账号下拉菜单或切换至 `390×844` 移动端视图，可看到「管理后台 (qa_ux_admin)」菜单项与顶部「管理后台」胶囊；
   - 在无普通用户登录的 `9234` 浏览器窗口（仅持有 `cs_admin_session` Cookie），直接通过 DevTools `fetch('/api/me/posts')` 返回 `200`，`fetch('/api/community/posts', {method:'POST', body:...})` 返回 `422 CONFIRMATION_REQUIRED`（证明通过了身份认证）。
4. **截图与测试证据**：
   - 修复前：`02-bug22-before-dual-session-dropdown.png`、`03-bug22-before-dual-session-mobile.png`、`baseline-results.json`
   - 修复后：`24-bug22-after-dual-session-desktop.png`、`25-bug22-after-dual-session-dropdown.png`、`26-bug22-after-dual-session-mobile.png`、`postfix-results.json`（5 个普通写接口全返回 `401 USER_SESSION_REQUIRED`）
5. **用户体验与安全影响**：普通用户登录后看到管理后台入口，产生严重身份混淆；管理员会话可误用于普通用户发帖、点赞、评论、收藏，污染 `cs_community_posts` / `cs_post_likes` 的业务归属。
6. **实际代码位置**：
   - [Navbar.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/components/Navbar.tsx#L36-L200)
   - [admin-session-store.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/client/admin-session-store.ts#L41-L60)
   - [auth.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/auth.ts#L116-L185)
   - [runtime.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/runtime.ts#L33-L60)
7. **问题根因**：
   - 前端：`Navbar` 仅依据 `canShowAdminNav && adminSession` 渲染管理入口，未判断普通用户是否处于已登录或加载态（`!authLoading && !isAuthenticated`），且账户下拉菜单中主动分支显示了管理员后台入口；
   - 服务端：`getOptionalUser` 与 `requireUser` 在 `verifyAuth()` 返回空时自动回退至 `verifyAdminCookieSession(store)`，导致 `cs_admin_session` 越界充当普通用户身份。
   - **定性结论**：本异常**不是正常双会话残留**，而是 **「前端渲染未按普通用户态收口 + 服务端鉴权函数职责混用导致越界回退」** 的真实会话隔离缺陷（但尚未导致普通用户提权成为管理员）。
8. **修改建议（本轮已实施）**：
   - 新增 `shouldShowNavbarAdminEntry` 与服务端 `getOptionalRegularUser` / `requireModeratorActor` / `requireUserOrModerator`；普通接口 `requireUser` 禁止回退管理员 Cookie（遇纯管理员会话明确返回 `401 USER_SESSION_REQUIRED`）；保留双会话架构与各自独立退出作用域。
9. **修改涉及的文件**：`admin-session-store.ts`、`Navbar.tsx`、`auth.ts`、`runtime.ts`、及 8 个社区/审核路由文件、`tests/member-c-admin-auth.test.ts`。
10. **是否需要后端或数据库改动**：需要服务端 Route/Auth 改动，**不需要数据库结构改动**。
11. **是否影响其他成员联调**：无破坏性影响；A/B/D 仍通过统一 `Authorization: Bearer` 鉴权（K01 更安全）。
12. **优先级及预计改动复杂度**：`P0` · 中等（已完成最小修复）。
13. **修复后的验收标准**：
    - 双会话状态下普通社区顶栏、下拉菜单、移动端均不显示「管理后台」；
    - 无普通用户 Token 仅带管理员 Cookie 调用 `/api/community/posts`（POST）、`/like`、`/comments`、`/favorite`、`/api/me/posts` 均返回 `401 USER_SESSION_REQUIRED`；
    - `/admin` 独立管理与退出、普通用户退出均互不干扰。

---

### P0-02｜社区发帖无法选择本机图片，仅支持公开 HTTPS / 相对路径（2.1）
1. **问题编号**：`P0-02`
2. **所属页面及功能**：社区发布页（`/community/publish`）与媒体上传校验链路
3. **实际 Chrome 操作复现步骤**：
   - 普通用户 A 进入 `/community/publish`，滚动检查整页表单，查找图片上传区；
   - 页面仅显示「公开图片链接（可选，最多 9 张）」文本输入框与「图片替代描述（Alt）」框，无「选择图片」按钮，无 `<input type="file">`，无桌面端拖拽上传区；
   - 尝试填入含临时签名的链接 `?token=secret123` 提交，触发 `VALIDATION_ERROR` 拒绝。
4. **截图与测试证据**：`04-publish-form-desktop.png`、`05-publish-form-mobile-390.png`、`baseline-results.json`（`publishAudit.fileInputs === 0`，场景 S3/S4/S7 均 `BLOCKED`）。
5. **用户体验影响**：99% 的普通用户手机/电脑中只有本地照片，没有自建 HTTPS 图床能力，导致实际无法发布带图穿搭帖，社区图文闭环阻断。
6. **实际代码位置**：
   - [publish/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/publish/page.tsx#L303-L346)
   - [validation.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/member-c/validation.ts#L27-L48)
   - 现有衣橱上传对照：[api/wardrobe/upload/route.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/api/wardrobe/upload/route.ts)（直接写入公开 `public/uploads/wardrobe/`，无待审访问隔离且依赖单机磁盘）
7. **问题根因**：成员 D 统一对象存储上传与媒体资源契约尚未交付，社区发帖页暂以手动输入公开 URL 作为临时替代，且未接通安全的分权媒体代理或受控上传端点。
8. **修改建议**：保留 `isSafePublicMediaUrl` 安全校验，新增本地多图选择器 + 拖拽区 + 压缩/预览/排序/删除 + 失败重试前端组件，并按 [04-simple-post-redesign.md](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/docs/member-c/ux-review/04-simple-post-redesign.md) 第 3 节方案对接安全持久化媒体接口（待审隔离 + 过审公开）。
9. **修改涉及的文件**：`src/app/community/publish/page.tsx`、新建 `src/components/community/MediaUploader.tsx`、新建 `src/app/api/community/media/upload/route.ts` 及受控访问路由 `src/app/api/community/media/[assetId]/route.ts`。
10. **是否需要后端或数据库改动**：需要新增媒体上传/鉴权代理 API；如完全兼容成员 D，可沿用 `postMediaSchema` 或新增可选媒体表/对象键字段。
11. **是否影响其他成员联调**：涉及与成员 D 公共对象存储服务（K11 / 媒体存储）衔接，本轮先输出方案待确认。
12. **优先级及预计改动复杂度**：`P0` · 高。
13. **修复后的验收标准**：桌面端支持点击多选与拖拽、移动端支持相册多选；支持预览、删除、调整顺序（首图自动为封面）；上传失败保留正文可重试；刷新页面及跨设备访问已公开帖图片正常加载；待审图片非作者/非审核员返回 `403/404`。

---

### P0-03｜`/me/persona` 历史/部分人设数据导致运行时白屏崩溃 **[已在本轮最小修复并回归]**
1. **问题编号**：`P0-03`
2. **所属页面及功能**：个人创作人设与隐私页（`/me/persona`）
3. **实际 Chrome 操作复现步骤**：
   - 修复前以普通用户 A 登录并访问 `http://localhost:3000/me/persona`；
   - 页面先发出 React `setState-in-render` 警告，随后立即弹出 Next.js `Unhandled Runtime Error: TypeError: Cannot read properties of undefined (reading 'includes')`。
4. **截图与测试证据**：`16-persona-settings.png`（修复前白屏错误截图）、`27-persona-after-fix.png`（修复后正常渲染截图）。
5. **用户体验影响**：所有曾写入部分 `persona` 对象或非完整结构的账号点开「创作人设与隐私」即整页崩溃，无法查看美学档案或调整公开隐私范围。
6. **实际代码位置**：
   - [me/persona/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/me/persona/page.tsx#L53-L60)
   - [service.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/service.ts#L183-L233)
7. **问题根因**：服务端 `account.persona ?? DEFAULT_CREATOR_PERSONA` 与前端 `res.persona ?? DEFAULT_CREATOR_PERSONA` 仅在 `null/undefined` 时兜底；当数据库 `cs_users.persona` 存有 `{}` 或缺省字段时，`persona.positioning` 为 `undefined`，直接调用 `.includes()` 抛出异常。
8. **修改建议（本轮已实施）**：在服务端 `getMyPersona` 与前端 `useEffect` 均对 `CreatorPersona` 与 `PrivacySettings` 的全部数组字段执行结构归一化合并。
9. **修改涉及的文件**：`src/lib/server/member-c/service.ts`、`src/app/me/persona/page.tsx`。
10. **是否需要后端或数据库改动**：仅需服务端 DTO 归一化，**不需要改库**。
11. **是否影响其他成员联调**：无影响，反而保证成员 B 读取 `creator-context` 时数组字段更稳定。
12. **优先级及预计改动复杂度**：`P0` · 低（已完成最小修复）。
13. **修复后的验收标准**：无论 `cs_users.persona` 为 `null`、`{}` 或部分键，打开 `/me/persona` 均 0 报错渲染。

---

### P0-04｜待审核帖详情页存在认证水合竞态、双会话管理员预览失败与裸错误码 `POST_NOT_FOUND` **[已在本轮最小修复并回归]**
1. **问题编号**：`P0-04`
2. **所属页面及功能**：帖子详情页（`/community/posts/[id]`）、后台预览跳转（`/admin`、`/moderation`）、客户端请求层（`api.ts`）
3. **实际 Chrome 操作复现步骤**：
   - 修复前用户 B 访问待审帖 `/community/posts/[id]` 时，页面中央直接渲染红字 `POST_NOT_FOUND`；
   - 同时若在双会话下从 `/admin` 点击「查看详情页」，或作者在 `AuthProvider` 尚未水合完成时直接刷新待审帖，请求未带 `X-Admin-Context: 1` 或无 Token，触发 `404 POST_NOT_FOUND`。
4. **截图与测试证据**：`19-post-not-found-unauthorized.png`（修复前裸码）、`28-post-not-found-after-chinese-msg.png`（修复后中文提示）、`postfix-results.json`（`adminPreviewLoaded: true`, `authorLoaded: true`）。
5. **用户体验影响**：普通用户看不懂英文错误码 `POST_NOT_FOUND`；管理员双会话预览待审帖报错；作者刚发帖点击预览偶发误报不存在。
6. **实际代码位置**：
   - [api.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/client/api.ts#L30-L47)
   - [community/posts/[id]/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/posts/%5Bid%5D/page.tsx#L50-L120)
   - [admin/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/admin/page.tsx#L1397-L1403)
7. **问题根因**：`apiJson` 优先提取 `payload.error` 而忽略中文 `payload.message`；详情页未等待 `useAuth().loading` 完成即发出请求；后台预览跳转未传递 `X-Admin-Context: 1`。
8. **修改建议（本轮已实施）**：`apiJson` 优先返回 `payload.message`；详情页等待 `!authLoading` 且支持 `?adminPreview=1` 透传 `X-Admin-Context: 1`；`/admin` 与 `/moderation` 预览链接追加 `?adminPreview=1`。
9. **修改涉及的文件**：`src/lib/client/api.ts`、`src/lib/client/member-c.ts`、`src/app/community/posts/[id]/page.tsx`、`src/app/admin/page.tsx`、`src/app/moderation/page.tsx`。
10. **是否需要后端或数据库改动**：无。
11. **是否影响其他成员联调**：所有调用 `apiJson` 的错误文案更友好，不破坏成功响应结构。
12. **优先级及预计改动复杂度**：`P0/P1` · 低（已完成最小修复）。
13. **修复后的验收标准**：作者刷新待审帖稳定可见；双会话管理员点「查看详情页」可正常预览；无权用户见「帖子不存在或当前不可访问。」等可读中文提示。

---

## P1 级问题（高频操作复杂、强制填写过多、关键入口不明显、草稿丢失）

### P1-01｜普通图文发帖表单过度复杂（13 个控件 + 9 组专业/技术字段）
1. **问题编号**：`P1-01`
2. **所属页面及功能**：社区发帖页（`/community/publish`）
3. **实际 Chrome 操作复现步骤**：用户 A 访问 `/community/publish` 发一条普通 OOTD，必须先面对「内容来源模式（含成员 B/D 契约模式）」卡片，再穿过标题、正文、链接添加、帖子适配季型（强调与自身季型区分）、色盘 Hex 选色器、场景、风格、Tag、结构化单品清单、AI 生成声明、允许复刻、确认授权共 13 个输入与 27 个按钮。
4. **截图与测试证据**：`04-publish-form-desktop.png`、`05-publish-form-mobile-390.png`、`baseline-results.json`。
5. **用户体验影响**：普通发帖学习成本极高、移动端需多次长滚动，导致创作者发帖意愿严重下降。
6. **实际代码位置**：[publish/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/publish/page.tsx#L13-L602)
7. **问题根因**：将成员 B/D 跨模块调试/契约字段与高级穿搭结构化表单全部直接摊平在普通用户的发帖首页。
8. **修改建议**：重构为「图片 + 标题 + 正文 + Tag + 发布按钮」4 项极简主界面，其余字段按需自动获取或折叠进「高级设置（可选）」；详见 [04-simple-post-redesign.md](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/docs/member-c/ux-review/04-simple-post-redesign.md)。
9. **修改涉及的文件**：`src/app/community/publish/page.tsx`、`src/lib/member-c/validation.ts`（放宽普通发帖标题/非必填兼容性）、`src/lib/server/member-c/service.ts`（自动关联可用季型/合法空值）。
10. **是否需要后端或数据库改动**：轻微（保留 `cs_community_posts` 全部列，仅后端适配默认值/合法空值与 `userConfirmed` 语义兼容）。
11. **是否影响其他成员联调**：不影响 B/D 通过 API 传入快照字段。
12. **优先级及预计改动复杂度**：`P1` · 中等。
13. **修复后的验收标准**：普通发帖首屏仅见图片、标题、正文、Tag 与发布按钮，3 步以内完成发布。

---

### P1-02｜发帖中途离开页面或刷新即丢失已编辑内容
1. **问题编号**：`P1-02`
2. **所属页面及功能**：社区发帖页（`/community/publish`）
3. **实际 Chrome 操作复现步骤**：在 `/community/publish` 输入标题 `[QA-UX] 草稿保留测试` 与正文后，点击返回 `/community`，再重新进入 `/community/publish`，标题与正文框均为空（`title: "", content: ""`）。
4. **截图与测试证据**：`baseline-results.json`（场景 `S6` 实测 `FAIL`）。
5. **用户体验影响**：用户误触返回、浏览器刷新或切页面查图片时，已编辑的图文内容全部丢失，极易引起挫败感。
6. **实际代码位置**：[publish/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/publish/page.tsx#L38-L66)（仅使用 React `useState`，无持久化草稿与离开拦截）。
7. **问题根因**：缺少按 `uid` 隔离的 `localStorage` 自动草稿保存、恢复提示与 `beforeunload` 提醒。
8. **修改建议**：实现按用户 UID 隔离的本地草稿自动防抖持久化（每 800ms 写入 `cs:draft:post:<uid>`），重进页面提示恢复或清空，提交成功后清除，上传失败保留草稿。
9. **修改涉及的文件**：`src/app/community/publish/page.tsx`。
10. **是否需要后端或数据库改动**：不需要（站内纯前端本地草稿，不与成员 B AI 草稿箱混淆）。
11. **是否影响其他成员联调**：无。
12. **优先级及预计改动复杂度**：`P1` · 低。
13. **修复后的验收标准**：输入内容后跳转或刷新重进 `/community/publish`，已填标题、正文、Tag 与已上传图片引用可完整恢复。

---

### P1-03｜详情页收藏强制先选分类（3 步完成），且与首页一键收藏不一致
1. **问题编号**：`P1-03`
2. **所属页面及功能**：帖子详情页（`/community/posts/[id]`）
3. **实际 Chrome 操作复现步骤**：用户 B 在帖子详情页点击「收藏 (0)」，按钮并未直接收藏，而是在下方展开黄色面板「选择私有收藏分类...」，需再次点击「确认收藏」才完成请求。
4. **截图与测试证据**：`13-post-detail-favorite-picker.png`、`baseline-results.json`（`favoriteActionClicks: 3`）。
5. **用户体验影响**：打断高频轻量化收藏心智，且与社区首页卡片的一键收藏体验矛盾。
6. **实际代码位置**：[community/posts/[id]/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/posts/%5Bid%5D/page.tsx#L550-L564) 与 `#L608-L639`。
7. **问题根因**：将私有分类（`sceneCategory`、`styleCategory`）绑定在了收藏动作前置步骤上，而非收藏后可选整理。
8. **修改建议**：点击「收藏」直接调用 `PUT /api/community/posts/:id/favorite`（默认使用帖子首场景/首风格或 `日常`/`通用`）一键完成，Toast/提示条提供「移至分类 / 添加备注」可选入口（以及在 `/me?tab=favorites` 中支持二次归类）。
9. **修改涉及的文件**：`src/app/community/posts/[id]/page.tsx`、`src/app/me/page.tsx`（可选补充编辑分类）。
10. **是否需要后端或数据库改动**：无（`PUT /favorite` 本身已支持幂等覆盖更新分类）。
11. **是否影响其他成员联调**：完全兼容 K07（成员 A 读取 `inspirationRef`）。
12. **优先级及预计改动复杂度**：`P1` · 低。
13. **修复后的验收标准**：详情页点击收藏 1 次即变「已收藏」并计数 +1，分类整理为非强制可选动作。

---

### P1-04｜个人中心 `/me` 将研发态「待联调」集成卡片置于首屏，「我的作品」被挤出首屏
1. **问题编号**：`P1-04`
2. **所属页面及功能**：个人中心（`/me`）
3. **实际 Chrome 操作复现步骤**：用户 A 登录后访问 `/me`，首屏上方是个人概览与 5 项统计，紧接着是 6 张带 `成员 A`、`成员 B`、`成员 D 联调预留`、`待联调` 黄色标签的卡片，「我的作品」标签页位于 `y = 757px` 处，首屏仅露出一角，移动端更需大幅下滑才能看到待审核/被驳回作品。
4. **截图与测试证据**：`15-personal-center-me.png`、`21-me-mobile-375.png`、`baseline-results.json`（`worksSectionOffsetTop: 757`）。
5. **用户体验影响**：普通用户看不明白「成员 A/B/D 联调预留」含义，且查不到自己刚提交的「待审核」或「已驳回」作品。
6. **实际代码位置**：[me/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/me/page.tsx#L298-L355)
7. **问题根因**：将开发阶段的跨团队接口联调监控看板直接放到真实用户个人中心主工作区顶部。
8. **修改建议**：将「我的作品 / 待审核 / 已拒绝 / 我的收藏 / 消息通知」提升到统计卡下方首屏核心 Tabs；已接通的衣橱/诊断/穿搭改为精简快捷工具条，未联调完成的占位模块（B 草稿箱/A 心愿单/D 社交账号）收起或标注用户可理解的「即将上线」，移除所有「成员 A/B/D」研发术语。
9. **修改涉及的文件**：`src/app/me/page.tsx`。
10. **是否需要后端或数据库改动**：无。
11. **是否影响其他成员联调**：不影响 `/api/me/dashboard` 接口结构。
12. **优先级及预计改动复杂度**：`P1` · 低-中。
13. **修复后的验收标准**：进入 `/me` 首屏即可见作品列表与待审核/驳回状态筛选，界面无「成员 A/B/D」「联调预留」技术字样。

---

### P1-05｜社区首页顶部 Chrome 过重、重复账号按钮多，未能突出穿搭视觉内容
1. **问题编号**：`P1-05`
2. **所属页面及功能**：社区首页（`/community`）
3. **实际 Chrome 操作复现步骤**：游客或用户 B 访问 `/community`，`1440×900` 桌面端前 `330px` 被 Hero 大卡片（重复的账号按钮/登录按钮）与搜索栏占据；`375×812` 移动端首屏几乎被 Hero + 5 Tab + 3 个搜索输入框占满，只能看到第一条帖子的极小顶部边缘。
4. **截图与测试证据**：`06-community-home-desktop-1440.png`、`20-community-mobile-375.png`、`23-community-laptop-1280.png`。
5. **用户体验影响**：首屏信息比极低，缺乏穿搭社区的视觉沉浸感。
6. **实际代码位置**：[community/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/page.tsx#L183-L401)
7. **问题根因**：Hero 头部信息重复了 `Navbar` 的账号与登录入口，且将 8 个搜索/筛选控件全部显式堆在信息流上方。
8. **修改建议**：精简为紧凑单行顶部条（5 个信息流 Tab + 合并搜索框 + 唯一「发布」CTA + 轻量级「筛选」抽屉），下方改用桌面 3–4 列 / 移动端 2 列瀑布流卡片（以图为主、仅保留标题/作者/季型/点赞数）。
9. **修改涉及的文件**：`src/app/community/page.tsx`。
10. **是否需要后端或数据库改动**：无。
11. **是否影响其他成员联调**：无。
12. **优先级及预计改动复杂度**：`P1` · 中等。
13. **修复后的验收标准**：移动端 `375×812` 与桌面端 `1440×900` 首屏可直接浏览到完整图文作品卡片，无重复登录/用户按钮。

---

### P1-06｜帖子详情页图文顺序颠倒，缺少关注按钮且暴露内部技术字段
1. **问题编号**：`P1-06`
2. **所属页面及功能**：帖子详情页（`/community/posts/[id]`）
3. **实际 Chrome 操作复现步骤**：用户 B 打开 `post1Id` 详情页，先看到作者+`修订 v1`、标题、正文，再看到固定高度裁剪的图片，下方卡片显示 `作者自身季型：未知`、`来源：manual`，底部操作栏平铺 `同款复刻入口 (0)`、`举报`、`屏蔽作者`，作者旁没有「关注」按钮。
4. **截图与测试证据**：`11-post-detail-desktop.png`、`12-post-detail-mobile-390.png`、`baseline-part2.json`（`hasRevisionLabel: true`, `hasSourceTypeRaw: true`, `hasFollowBtnOnDetail: false`）。
5. **用户体验影响**：视觉重心弱、技术术语出戏、关注作者需二次跳转。
6. **实际代码位置**：[community/posts/[id]/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/posts/%5Bid%5D/page.tsx#L343-L605)
7. **问题根因**：详情页按「接口 DTO 字段平铺」而非「媒体消费优先级」设计信息架构。
8. **修改建议**：改为「媒体画廊/轮播优先 + 标题正文 + 轻量化季型/Tag + 右侧/顶部作者关注按钮 + 更多(`···`)菜单收纳举报/屏蔽/隐藏/删除」；`同款复刻` 仅在 `allowRecreation && outfitItems.length > 0`（或已公开可复刻）时高亮呈现；移除 `修订 v1`、`来源：manual`。
9. **修改涉及的文件**：`src/app/community/posts/[id]/page.tsx`。
10. **是否需要后端或数据库改动**：无（详情页可直接复用 `setFollowUser` 与 `fetchPublicUserProfile` 的关注状态，或由 `PublicPostDTO.viewerState` 补充 `isFollowingAuthor` 可选字段）。
11. **是否影响其他成员联调**：无（仅当 `allowRecreation` 与可用数据满足时展示 K06 复刻入口）。
12. **优先级及预计改动复杂度**：`P1` · 中等。
13. **修复后的验收标准**：有图帖首屏以完整比例展示多图轮播；作者栏直接可点关注；举报与屏蔽收敛至 `···` 菜单；无内部枚举字符串外露。

---

## P2 级问题（视觉布局、信息密度、低频交互及体验细节）

### P2-01｜社区主页搜索输入框过多（3 框 + 5 下拉），缺少常用话题快捷点击
- **问题编号**：`P2-01`
- **所属页面及功能**：`/community` 搜索与话题栏
- **实际 Chrome 操作复现步骤**：社区首页同时展示「搜索关键词」「作者昵称」「Tag 标签」三个框与「筛选维度」按钮（展开后再多 5 个控件）。
- **截图与测试证据**：`07-community-filters-expanded.png`、`20-community-mobile-375.png`
- **用户体验影响**：用户不知该填哪个框；Tag 在页面无推荐入口。
- **实际代码位置**：[community/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/page.tsx#L274-L401)、[ranking.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/member-c/ranking.ts)
- **问题根因**：前端直接 1:1 映射 `CommunityFeedQuery` 所有查询参数。
- **修改建议**：前端合并为一个智能搜索框（支持 `#标签` 与关键词/作者模糊匹配），下方增加可点击推荐话题条（不伪造热度数据），高级筛选收进抽屉。
- **修改涉及的文件**：`src/app/community/page.tsx`、`src/lib/member-c/ranking.ts`。
- **是否需要后端或数据库改动**：无需改库；`ranking.ts` 支持 `keyword` 同时匹配作者/Tag 即可。
- **是否影响其他成员联调**：无。
- **优先级及预计改动复杂度**：`P2` · 低。
- **修复后的验收标准**：单搜索框可搜标题/正文/Tag/作者；话题标签一键过滤并支持清空。

### P2-02｜移动端 `375px`/`390px` 存在多处交互小目标（高度 `< 36px`）
- **问题编号**：`P2-02`
- **所属页面及功能**：全站移动端顶栏（`Navbar.tsx`）、`/community/publish`、`/me`
- **实际 Chrome 操作复现步骤**：在 `375×812` 与 `390×844` 下检查按钮尺寸，顶栏「社区」「我的」「诊断」仅 `46×30px`，`/community/publish` 季型胶囊 `82×30px`，`/me` 卡片链接 `66×16px`。
- **截图与测试证据**：`baseline-results.json` (`viewports` 数组测量结果)、`20-community-mobile-375.png`、`21-me-mobile-375.png`。
- **用户体验影响**：手指单手触控易误触或点空。
- **实际代码位置**：`src/components/Navbar.tsx`、`src/app/community/publish/page.tsx`、`src/app/me/page.tsx`。
- **问题根因**：移动端按钮仅用 `py-1.5` / `text-xs`，未设 `min-h-[40px]` 或 `min-h-[36px]` 触控热区。
- **修改建议**：移动端主要交互按钮统一至少 `min-h-[40px]`（内联链接至少 `py-2` 扩大点击热区）。
- **修改涉及的文件**：`Navbar.tsx`、`community/page.tsx`、`me/page.tsx`、`community/publish/page.tsx`。
- **是否需要后端或数据库改动**：无。
- **是否影响其他成员联调**：无。
- **优先级及预计改动复杂度**：`P2` · 低。
- **修复后的验收标准**：移动端主按钮与表单选项热区高度均 `>= 40px`。

### P2-03｜`/admin` 与 `/moderation` 审核功能双入口重复
- **问题编号**：`P2-03`
- **所属页面及功能**：`/admin` 与 `/moderation`
- **实际 Chrome 操作复现步骤**：登录后可见两个后台页面（`/admin` 与 `/moderation`），均加载 `/api/community/moderation/queue` 并执行相同的审帖、举报、申诉逻辑。
- **截图与测试证据**：`09-admin-dashboard-desktop.png` 及源码对照。
- **用户体验影响**：增加管理员认知与后续维护成本。
- **实际代码位置**：[moderation/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/moderation/page.tsx)、[admin/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/admin/page.tsx)
- **问题根因**：第一轮开发了 `/moderation`（兼容环境变量白名单审核员），第二轮开发了完整后台 `/admin`（独立 Cookie 认证）。
- **修改建议**：保留 `/moderation` 兼容旧白名单，但视觉与操作统一导向 `/admin`（或 `/moderation` 作为轻量快捷入口并在顶部明确说明与 `/admin` 关系）。
- **修改涉及的文件**：`src/app/moderation/page.tsx`。
- **是否需要后端或数据库改动**：无。
- **是否影响其他成员联调**：无。
- **优先级及预计改动复杂度**：`P2` · 低。
- **修复后的验收标准**：两入口功能边界清晰、无矛盾状态。

### P2-04｜`/community/users/[id]` 公开作品卡片缺失封面图，且「作品投稿 API」串行查库耗时偏长（~3.6s）
- **问题编号**：`P2-04`
- **所属页面及功能**：`/community/users/[id]` 与 `POST /api/community/posts`
- **实际 Chrome 操作复现步骤**：打开用户 A 公开主页 `14-public-user-profile.png`，含图帖子在个人公开主页仅展示标题+正文两行字；发帖接口实测 `3678ms`。
- **截图与测试证据**：`14-public-user-profile.png`、`baseline-results.json`。
- **用户体验影响**：个人主页缺少视觉辨识度；发帖等待感偏长。
- **实际代码位置**：[community/users/[id]/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/community/users/%5Bid%5D/page.tsx#L183-L195)、[service.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/server/member-c/service.ts#L372-L492)
- **问题根因**：公开主页卡片未渲染 `post.coverUrl`；`submitPost` 顺序调用 `ensureUserAccount`、`findPostByIdempotencyKey`、`getLatestDiagnosis`、`createPost`。
- **修改建议**：公开主页复用统一瀑布流作品卡片组件；`submitPost` 中 `ensureUserAccount` 与 `getLatestDiagnosis` 改为 `Promise.all` 并行查询。
- **修改涉及的文件**：`src/app/community/users/[id]/page.tsx`、`src/lib/server/member-c/service.ts`。
- **是否需要后端或数据库改动**：无需改库。
- **是否影响其他成员联调**：无。
- **优先级及预计改动复杂度**：`P2` · 低。
- **修复后的验收标准**：公开主页展示封面图；发帖等待时按钮防重并展示清晰状态进度。

### P2-05｜被驳回/下架作品缺少「一键修改重提」与「撤回待审」快捷操作
- **问题编号**：`P2-05`
- **所属页面及功能**：`/me`「我的作品」与 `/community/posts/[id]`
- **实际 Chrome 操作复现步骤**：帖子被驳回后（`17-me-rejected-post-reason.png`），`/me` 列表仅提供「查看/编辑」「删除」，作者必须点进详情再找「作者管理 -> 编辑正文」或「提交申诉」；待审帖只能删除，无法直接撤回编辑。
- **截图与测试证据**：`17-me-rejected-post-reason.png`。
- **用户体验影响**：创作者修正被拒稿件路径偏长。
- **实际代码位置**：[me/page.tsx](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/app/me/page.tsx#L378-L420)、[state-machine.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/src/lib/member-c/state-machine.ts)
- **问题根因**：前端未对 `rejected` / `pending_review` 区分明确的操作按钮文案（如「修改并重新提交」「申诉」）。
- **修改建议**：在 `/me` 的作品卡片上根据状态提供直达按钮：待审核 →「查看 / 撤回（转隐藏或删）」，已驳回 →「修改重提」「申诉」，已下架 →「申诉」。
- **修改涉及的文件**：`src/app/me/page.tsx`、`src/app/community/posts/[id]/page.tsx`。
- **是否需要后端或数据库改动**：已有 `PATCH /api/community/posts/:id`（修改被驳回帖自动重进 `pending_review`）已支持，仅需前端透出或补充 `pending_review -> hidden` 撤回（如团队需要）。
- **是否影响其他成员联调**：无。
- **优先级及预计改动复杂度**：`P2` · 低。
- **修复后的验收标准**：被拒帖可从 `/me` 一步直达编辑重提或申诉弹窗。
