# C10 真实 CloudBase 环境与登录态 Chrome 验收报告

- **验收时间**：`2026-12-06T08:59:26Z` ~ `2026-12-06T09:04:29Z`
- **运行环境**：本地 Next.js `14.2.24`（`http://localhost:3000`）直连真实 **CloudBase Auth** 与 **CloudBase PostgreSQL (PostgREST)**，通过 Chrome DevTools Protocol（CDP）驱动 **4 个独立真实浏览器会话**：
  - **普通用户 A（作者）**：独立 Profile `%TEMP%\cs-c10-qa-a`（CDP `9251`，`uid: 2126861194697379840`，`role: user`）
  - **普通用户 B（读者/互动方）**：独立 Profile `%TEMP%\cs-c10-qa-b`（CDP `9252`，`uid: 2129223641320132608`，`role: user`）
  - **内容审核员（`qa_c10_mod`）**：临时独立 Profile `%TEMP%\cs-c10-qa-mod`（CDP `9253`，`role: moderator`，测后已销毁）
  - **超级管理员（`qa_c10_admin`）**：临时独立 Profile `%TEMP%\cs-c10-qa-admin`（CDP `9254`，`role: admin`，测后已销毁）
- **遵守边界声明**：本轮验收未修改任何业务代码、已有测试断言、环境变量或数据库结构（未执行任何 DDL SQL），亦未调用付费外部 API 或执行 Git commit/push/部署；未接入的成员 A/B/D 模块如实标为 `NOT_RUN` / `unavailable`。

---

## 一、数据库迁移生效检查与前后基线对账

### 1.1 CloudBase C10 迁移只读检查
在测试前通过只读 PostgREST 查询确认 C10 增量结构已生效：
- `cs_users.active_persona_id` 列可读（采样 5 行正常）。
- `cs_creator_personas` 表已存在（测试前 `0` 行）。
- `cs_admin_accounts`（基线 `1` 行）、`cs_community_posts`（基线 `3` 行）、`cs_engagement_events`（基线 `4` 行）均正常可读。

### 1.2 测前与测后清理全表基线对比（`exactBaselineRestored: true`）
测试结束后已清理全部 `[QA-C10]` 测试帖及关联点赞/评论/收藏/浏览事件/通知/审核日志、临时多套人设（并精确恢复用户 A 原有 `persona: {}` 与 `active_persona_id: null`）以及临时账号 `qa_c10_admin`、`qa_c10_mod`：

| 数据表 | 测前基线行数 | 测后清理行数 | 差值 |
|---|---:|---:|---:|
| `cs_users` | 6 | 6 | 0 |
| `cs_creator_personas` | 0 | 0 | 0 |
| `cs_community_posts` | 3 | 3 | 0 |
| `cs_post_likes` | 0 | 0 | 0 |
| `cs_post_comments` | 0 | 0 | 0 |
| `cs_post_favorites` | 1 | 1 | 0 |
| `cs_community_reports` | 0 | 0 | 0 |
| `cs_moderation_actions` | 2 | 2 | 0 |
| `cs_moderation_appeals` | 0 | 0 | 0 |
| `cs_user_blocks` | 0 | 0 | 0 |
| `cs_user_follows` | 0 | 0 | 0 |
| `cs_notifications` | 1 | 1 | 0 |
| `cs_engagement_events` | 4 | 4 | 0 |
| `cs_admin_accounts` | 1 | 1 | 0 |

---

## 二、本轮真实 Chrome 与接口验收矩阵

> 说明：以下状态严格遵循真实执行结果定义（`PASS` / `FAIL` / `BLOCKED` / `NOT_RUN`），并与既有离线/历史测试基线明确区分。

| 编号 | 模块 | 验证场景与实际观测结果 | 状态 |
|---|---|---|---|
| **C10-E2E-01** | `/me/persona` | 用户 A 登录打开 `/me/persona`：`multiPersonaStorageReady === true`（未进入降级模式），顶部只读真实季型档案（`夏型` + 推荐色盘 + 不确定性提示）与人设列表/隐私底线清晰分离；因用户 A 原 `persona` 为 `{}`，初始人设数为 `0`。 | **PASS** |
| **C10-E2E-02** | `/me/persona` | 旧单套兼容 `GET /api/me/persona` 返回 `200`（`multiPersonaSupported: true`, `c10Status: "independent_ready"`）；同时实测 **Low #2**：`PUT /api/me/persona` 传入 `{ uid: uidB, persona: ... }` 返回 `200`，Zod 白名单过滤 `uid`，用户 A `user_id` 与用户 B 数据均未受影响。 | **PASS** |
| **C10-E2E-03** | `/me/persona` | UI 创建 `QA-C10-职场极简` 后强刷页面持久化保留；创建 `QA-C10-学院复古`（`201`）；重名 `qa-c10-职场极简` 拦截（`409`）；注入 `role: "admin"` 拦截（`403`）；`PATCH` 改名（`200`）；切换活跃 `/select`（`200`）与设为默认 `/default`（`200`）强刷持久；成员 B `GET/POST /api/me/persona/creator-context`（`contractVersion: "1.1"`）支持 `personaId` 与活跃回退，传入 `noFace: false` 被服务端 `privacyLocks` 锁定覆盖。 | **PASS** |
| **C10-E2E-04** | `/me/persona` | 跨用户隔离：用户 B 请求用户 A 人设 `GET/PATCH/DELETE /api/me/personas/:id`、`/select`、`/default` 与 `creator-context?personaId=` 全部返回 **`403`**（6/6 拦截）。 | **PASS** |
| **C10-E2E-05** | `/me/persona` | 发布 `[QA-C10] 作品一` 并审核公开后，编辑人设、删除活跃非默认人设（自动回退至默认人设 `c84d8093-...`）、删除默认人设（顺延至保留人设），随后复查已发布作品标题/正文/适配季型完全不变。 | **PASS** |
| **C10-E2E-06** | `/me` 作品统计 | 用户 B 实机访问作品一详情并刷新（同小时去重 `views=1`）、重复点赞（`likes=1`）、收藏并更新备注（`cs_post_favorites.created_at` 保持不变，`favorites=1`）、评论（`comments=1`）；作品二执行赞后取消、评后删除（`likes=0, comments=0, views=1`）。`/api/me/stats` 支持 `7d`/`30d`/`90d`/`all`（均 `200`）、单篇筛选与 `trend` 加和严格对账；非法 `range=14d`（`400`）、URL 注入 `?uid=`（`403`）、跨用户查他人作品（`403`）、不存在 `postId`（`404`）均拦截；3 项 A/B/D 扩展指标均为 `available: false, status: "unavailable", value: null`。 | **PASS** |
| **C10-E2E-07** | `/admin` 运营看板 | `qa_c10_mod` 登录后侧栏隐藏“运营看板”，直访 `/admin?tab=analytics` 展示 403 拒绝卡片，`GET /api/admin/analytics` 返回 `403`，`GET /api/me/stats` 返回 `401`；普通用户 A 请求 `/api/admin/analytics` 返回 `403`；`qa_c10_admin` 登录后 `/api/admin/analytics`（`30d`/`all`）返回 `200`（非法 `range` 返回 `400`，请求 `/api/me/stats` 返回 `401`），全站聚合（`users=8, nonDeletedPosts=5, allTimeLikes=1, allTimeFavorites=2, allTimeComments=1`）及 `trend` 日桶加和与实库完全一致，4 项跨模块/外部指标均显式 `unavailable`。 | **PASS** |
| **C10-E2E-08** | 3 项 Low 实库复核 | 实库验证此前 Verifier 提出的 3 项 Low 问题当前影响（详见第四节）；无阻塞性权限或计账异常。 | **PASS** |
| **C10-E2E-09** | 响应式与稳定性 | 桌面 `1360×880` 与移动端 `375×812` 下 `/me`（统计 Tab）、`/me/persona`、`/community`、`/admin?tab=analytics` 均 **无横向溢出**（`scrollWidth=375, innerWidth=375, overflow: false`）；全流程 4 个浏览器上下文 **Console Error = 0**、**Page Error = 0**、**非预期 HTTP 5xx = 0**。 | **PASS** |
| **C10-DEP-ABD** | 跨模块真实联调 | 成员 A 衣橱复刻转化、成员 B 消费 `creator-context` v1.1 与 AI 生图统计、成员 D 外部社交分发与全站登录 DAU（外部尚未接入，页面与接口均已明确标为 `不可用 / 未接入`）。 | **NOT_RUN** |

---

## 三、脱敏实测截图证据

1. **`/me/persona` 桌面端初始视图（真实夏型档案 + 0/10 多套人设空态）**：
   ![/me/persona 桌面端初始视图](./c10-live-e2e/screenshots/01-me-persona-multi-desktop.png)
2. **`/me/persona` 桌面端创建、切换活跃与设为默认后强刷持久化**：
   ![/me/persona 多套人设切换与默认持久化](./c10-live-e2e/screenshots/02-me-persona-switched.png)
3. **审核员 `qa_c10_mod` 访问 `/admin?tab=analytics` 权限隔离与侧栏隐藏**：
   ![审核员访问运营看板被 403 拒绝](./c10-live-e2e/screenshots/04-moderator-analytics-denied.png)
4. **超级管理员 `qa_c10_admin` 访问 `/admin?tab=analytics` 全站运营看板与显式不可用卡片**：
   ![超级管理员运营看板桌面端](./c10-live-e2e/screenshots/05-admin-analytics-desktop.png)
5. **`/me`「作品统计」Tab（桌面端与 375px 移动端框架与无横向溢出，注：截屏瞬间处于骨架加载态，实际接口 200 对账数据见 `C10-E2E-06`）**：
   ![/me 作品统计桌面端](./c10-live-e2e/screenshots/03-me-stats-desktop.png)
   ![/me 作品统计移动端 375px](./c10-live-e2e/screenshots/06-me-stats-mobile.png)
   ![/admin 运营看板移动端 375px](./c10-live-e2e/screenshots/07-admin-analytics-mobile.png)

---

## 四、实库新发现及此前 3 项 Low 问题影响评估

### 4.1 此前 3 项 Low 问题在真实 CloudBase 下的实测影响
1. **Low #1（软删除作品的历史互动统计口径差异）**：
   - **实测结果**：对包含 1 次浏览的 `[QA-C10] 作品二` 执行作者软删除（`DELETE /api/community/posts/:id`）后，`/api/me/stats` 个人作品统计立即减少 `postCount: -1`、`views: -1`；而 `/api/admin/analytics` 统计 `postSummary.totalNonDeleted: -1`，但 `engagementSummary.inRange.views` 变化为 `0`（保留了历史已发生浏览事件）。
   - **影响判定**：**Low**（对账可解释、不出现负数或越权；待后续产品确认是否需要在全局运营看板排除已删帖历史互动）。
2. **Low #2（`PUT /api/me/persona` 未显式对 `uid` 抛 `403`）**：
   - **实测结果**：携带 `{ uid: uidB }` 调用 `PUT /api/me/persona` 返回 `200`，Zod schema 自动剥离未知字段，服务端始终使用登录态 `actor.uid`，用户 A 与用户 B 数据均未被篡改。
   - **影响判定**：**Low**（无越权风险，仅提示风格与 `/api/me/personas` 的 `403` 略不一致）。
3. **Low #3（PostgREST 全表限额拉取规模）**：
   - **实测结果**：当前测试库规模为 `8` 用户 / `5` 帖子 / `6` 事件（清理后基线 `6` / `3` / `4`），远低于 `2000` / `1000` / `10000` 上限，无截断风险。
   - **影响判定**：**Low**（现阶段充足，中长期数据增长后需下推 SQL 聚合）。

### 4.2 本轮真实浏览器验收新发现的问题（未自动修改代码）
1. **【Medium】运营看板与个人统计趋势柱状图 CSS 高度塌陷问题**（观察自截图 `05-admin-analytics-desktop.png`）：
   - **现象**：`/admin?tab=analytics` 中虽然顶部 KPI（`浏览 6 · 赞 1 · 评 1 · 藏 2`）与趋势日期范围渲染正常，但趋势柱状图区域柱体视觉上未显示高度。
   - **代码定位**：[src/app/admin/page.tsx](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/app/admin/page.tsx#L1291-L1311) 与 [src/app/me/page.tsx](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/app/me/page.tsx#L849-L869) 中，`h-32` 容器的直接子列 `<div className="group flex min-w-[10px] flex-1 flex-col items-center justify-end gap-1">` 未设置 `h-full`，导致内部柱条 `style={{ height: '${pct}%' }}` 在父元素高度为 `auto` 时按 CSS 规范解析为 `0px`。
   - **修复建议**：为上述两处柱状图子列容器补充 `h-full`（或对外层 `items-stretch` + 子列 `h-full`），即可正确显示按比例渲染的柱状图。
2. **【Low】`POST /api/community/posts` 首次携带 `idempotencyKey` 时返回 `200` 而非 `201`（C04 存量行为）**：
   - **现象**：携带全新 `idempotencyKey` 投稿至真实 CloudBase PostgREST 时，帖子正常入库且防重生效，但 HTTP 状态码为 `200`（`deduplicated: true`）。
   - **代码定位**：[src/lib/server/member-c/service.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/service.ts#L1087-L1092) 通过字符串直接对比 `created.userConfirmedAt !== now`（PostgREST 返回 ISO 字符串带 `+00:00`，而 `now` 为 JS `.toISOString()` 带 `Z`），导致首创时恒判定为 `deduplicated: true`。
   - **修复建议**：改用 `Date.parse()` 时间戳比较或依据数据库是否首次插入返回标志，避免 `+00:00` 与 `Z` 字符串差异误判。

---

## 五、与历史测试证据的区分说明

- **本轮真实实测**：以上 `C10-E2E-01`–`09` 全部基于本轮本地 Next.js 服务连接真实 CloudBase Auth / PostgreSQL 与 4 个独立 Chrome 会话实测得到。
- **历史基线证据（本轮未重复跑全量离线套）**：C01–C09 既有全量回归与视觉统一基线参见 [04-chrome-e2e-regression-report.md](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/ux-implementation/04-chrome-e2e-regression-report.md)、[04-regression-test-report.md](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/ui-style-unification/04-regression-test-report.md) 以及上轮隔离单测交付说明 [09-c10-independent-report.md](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/09-c10-independent-report.md)。

---

## 六、Verifier 独立核验结论

- **最终验收结论**：**`[rejected]`**
- **独立核验事实摘要**：
  - **已核实合规项**：本轮未修改业务源码、测试断言、迁移 SQL 或 `.env*`；CloudBase 真实数据库已启用 `cs_creator_personas` 与 `cs_users.active_persona_id` 且测后 14 张表基线行数 100% 恢复无残留；`C10-E2E-01`–`09` 报告与原始 JSON 证据一致，无敏感信息泄露；此前 3 项 Low 观察在实库复核准确，无安全越权；未接入的 A/B/D 模块如实标为 `NOT_RUN` / `unavailable`。
  - **阻塞性缺陷（Medium）与证据缺口**：
    1. **【Medium（阻塞验收）】`/admin?tab=analytics` 与 `/me`「作品统计」趋势柱状图 CSS 高度塌陷为空白**：[src/app/admin/page.tsx](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/app/admin/page.tsx#L1291-L1311)（L1299 缺 `h-full`）与 [src/app/me/page.tsx](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/app/me/page.tsx#L849-L869)（L857 缺 `h-full`）的直接子列缺少 `h-full`，导致百分比高度柱体在真实 Chrome 中渲染为 `0px` 空白。
    2. **【Medium】`/me` 统计桌面/移动端与 `/admin?tab=analytics` 移动端截屏处于骨架加载态**：`03`/`06`/`07` 均捕获到 `animate-pulse` 骨架屏，缺少数据加载完成后趋势柱状图与单篇明细表的直观视觉实证。
    3. **【Low】**：[src/lib/server/member-c/service.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/service.ts#L1087-L1092) 字符串对比 `created.userConfirmedAt !== now` 导致带 `idempotencyKey` 首创投稿返回 `200`（`deduplicated: true`）而非 `201`（上述第 4.2 节行号已同步更正为 `#L1087-L1092`）。
- **修复建议（待用户确认是否安排修复后复验）**：
  1. 为 `src/app/admin/page.tsx#L1299` 与 `src/app/me/page.tsx#L857` 柱状图子列容器补充 `h-full`（或外层 `items-stretch` + 子列 `h-full`）并重跑静态检查与构建。
  2. 在真实登录态 Chrome 中等待骨架屏消失且趋势柱状图与明细完全渲染后，补充复测并更新 `03`/`05`/`06`/`07` 截图，测后继续恢复基线。
  3. 顺带将 `src/lib/server/member-c/service.ts#L1087` 时间对比改为 `Date.parse()` 毫秒级数值比较。
