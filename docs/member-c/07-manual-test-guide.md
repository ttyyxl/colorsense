# ColorSense 成员 C 本地运行与人工功能验收指南

> 本文档面向需要亲自在本地启动、访问并逐项验收成员 C（用户体系、个人画像、美学社区、内容治理、个人中心）功能的开发者，无需阅读大量源代码即可按步骤完成全流程验证。

---

## 一、从零开始启动项目（Windows PowerShell）

### 1.1 运行环境要求
- **Node.js**：`v20+`（当前开发与验证环境实测为 `v24.14.0`）
- **npm**：`10+`（当前实测为 `11.9.0`）
- **独立后端服务（FastAPI）说明**：
  - 成员 C 的所有用户、人设、社区信息流、发帖、互动、收藏、关注、通知与审核均由 **Next.js 服务端 Route Handlers + CloudBase Auth + CloudBase PostgreSQL (PostgREST)** 直接完成，**不需要启动 FastAPI** 即可完整运行与测试。
  - 若你需要同时测试成员 A 的人脸色彩诊断（`/upload`）或衣橱主色推算，才需要额外启动 `inference_service/` 的 FastAPI（默认端口 `8000`）。

### 1.2 启动前准备与服务启停步骤（共 11 步）

#### 第 1 步：进入项目目录
在 Windows PowerShell 中执行（以下未特别说明时，默认均在项目根目录执行）：
```powershell
cd "D:\Donghua documents\machine learning\大作业\colorsense"
```

#### 第 2 步：确认当前开发分支与代码状态
执行目录：`D:\Donghua documents\machine learning\大作业\colorsense`
```powershell
git branch --show-current
git status --short
```
预期输出当前分支为 `feature/member-c`。

#### 第 3 步：安装项目依赖
执行目录：`D:\Donghua documents\machine learning\大作业\colorsense`
```powershell
npm install
```
若本地 `node_modules` 已存在且无缺包，可直接跳过或用于校验依赖完整性。

#### 第 4 步：检查与配置 `.env.local`
执行目录：`D:\Donghua documents\machine learning\大作业\colorsense`

成员 C 运行必需及可选环境变量说明如下（**切勿在公共文档或仓库中填入真实密钥**）：

| 变量名 | 是否必需 | 用途 | 获取方式 |
|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | 必需 | 本地应用访问根地址，默认 `http://localhost:3000` | 本地开发固定填 `http://localhost:3000` |
| `NEXT_PUBLIC_CLOUDBASE_ENV_ID` | 必需 | 腾讯云 CloudBase 环境 ID（前后端鉴权与 PostgREST 网关共用） | 腾讯云 CloudBase 控制台 → 环境总览 → 环境 ID |
| `NEXT_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY` | 必需 | CloudBase 前端匿名/公开访问密钥（用于邮箱登录/注册 SDK） | CloudBase 控制台 → 环境设置 / 安全配置 → Publishable Key |
| `NEXT_PUBLIC_CLOUDBASE_REGION` | 必需 | CloudBase 所在地域，如 `ap-shanghai` | CloudBase 控制台环境信息 |
| `CLOUDBASE_APIKEY` | 必需 | 服务端管理员密钥（`service_role`，仅服务端读写 PostgreSQL 使用） | CloudBase 控制台 → 安全配置 → 服务端 API Key（勿加 `NEXT_PUBLIC_`） |
| `MEMBER_C_MODERATOR_EMAILS` | 审核测试必需 | 独立审核员测试账号邮箱白名单（多个以英文逗号分隔） | 填写你用于测试审核工作的邮箱，如 `mod@example.com` |
| `MEMBER_C_MODERATOR_UIDS` | 可选 | 独立审核员用户 UID 白名单（与邮箱白名单二选一或并用） | 登录后可在 `/api/me` 返回或 `cs_users.user_id` 查看 |

可用下方只读命令检查当前 `.env.local` 变量是否已设置（仅打印 `SET` / `EMPTY`，不泄露密钥值）：
```powershell
Get-Content .env.local | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*=' } | ForEach-Object { $p = $_.Split('=',2); "$($p[0])=$(if ($p[1].Trim()) {'SET'} else {'EMPTY'})" }
```

#### 第 5 步：确认 CloudBase 配置有效
1. 确认上述 `NEXT_PUBLIC_CLOUDBASE_ENV_ID`、`NEXT_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY`、`CLOUDBASE_APIKEY` 均为 `SET`。
2. 登录 **腾讯云 CloudBase 控制台 → 身份认证 → 登录方式**，确认已开启 **邮箱密码登录 / 注册**。

#### 第 6 步：检查数据库是否满足运行条件
进入 **腾讯云 CloudBase 控制台 → 数据库（PostgreSQL）→ SQL 编辑器**，执行以下只读查询：
```sql
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name like 'cs_%'
order by table_name;
```
- 最低原有基线包含：`cs_users`、`cs_diagnoses`、`cs_outfit_records`、`cs_wardrobe_items`、`cs_community_posts`、`cs_post_likes`、`cs_post_comments`。
- 如果尚未看到 `cs_post_favorites`、`cs_community_reports`、`cs_moderation_actions`、`cs_moderation_appeals`、`cs_user_blocks`、`cs_user_follows`、`cs_notifications`、`cs_engagement_events`，说明**需要执行第 7 步增量迁移**。

#### 第 7 步：安全执行成员 C 数据库增量迁移
> ⚠️ 请在**测试/开发数据库**中执行；未经备份和确认切勿直接操作生产库。

1. 在 CloudBase SQL 编辑器中先运行基线计数留底：
   ```sql
   select 'cs_users' as tbl, count(*) from cs_users
   union all select 'cs_community_posts', count(*) from cs_community_posts
   union all select 'cs_post_likes', count(*) from cs_post_likes
   union all select 'cs_post_comments', count(*) from cs_post_comments;
   ```
2. 打开项目文件 `db/migrations/20261203_member_c_up.sql`，全选复制全部内容到 CloudBase SQL 编辑器执行。该脚本幂等，不删除旧数据、不重建旧表。
3. 执行完成后再次查看 `cs_%` 表清单，确认新增 8 张表已建立且旧表行数未丢失。
4. 若需完整回滚成员 C 增量结构，可在 SQL 编辑器执行 `db/migrations/20261203_member_c_down.sql`。

#### 第 8 步：启动前端服务（以及可选 FastAPI）
执行目录：`D:\Donghua documents\machine learning\大作业\colorsense`
```powershell
npm run dev
```
看到输出 `✓ Ready in ...` 与 `- Local: http://localhost:3000` 即启动成功。

> （可选）仅当需要同时测 `/upload` 拍照诊断时，另开一个 PowerShell 窗口启动 FastAPI：
> ```powershell
> cd "D:\Donghua documents\machine learning\大作业\colorsense\inference_service"
> .\venv\Scripts\Activate.ps1
> uvicorn main:app --reload --port 8000
> ```

#### 第 9 步：通过浏览器访问项目
打开 Chrome / Edge，访问：`http://localhost:3000/community` 或 `http://localhost:3000/login`。

#### 第 10 步：查看运行日志
- **服务端日志**：直接查看运行 `npm run dev` 的 PowerShell 终端输出（含 `[auth-debug]` 与接口报错摘要）。
- **浏览器端日志**：在浏览器按 `F12` 打开开发者工具 → **Console** 查看脚本异常，切换到 **Network**（勾选 `Fetch/XHR`）查看 `/api/...` 状态码与返回 JSON。

#### 第 11 步：停止服务和重新启动项目
- **停止服务**：在运行 `npm run dev` 的 PowerShell 窗口按 `Ctrl + C`，确认进程退出。
- **重新启动**：每次修改 `.env.local` 后，必须先按 `Ctrl + C` 停止服务，再重新执行 `npm run dev` 使环境变量生效。

---

## 二、成员 C 完整页面访问清单

| 页面名称 | 实际访问 URL | 对应源代码文件 | 是否需要登录 | 页面入口 | 所属任务 | 主要功能 | 当前状态 | 依赖条件 |
|---|---|---|---|---|---|---|---|---|
| 登录 / 注册页 | `http://localhost:3000/login` | `src/app/login/page.tsx` | 否 | 顶栏「登录/注册」 | C01 | 邮箱登录、注册与验证码校验，无普通/博主分流 | 已完成并经本地浏览器验证 | CloudBase Auth 配置 |
| 形象问卷与跳过引导页 | `http://localhost:3000/onboarding/style-profile` | `src/app/onboarding/style-profile/page.tsx` | 是 | 首次登录自动引导 / 个人档案入口 | C02 | 填写形象问卷或点击「暂不填写，跳过并逛社区」 | 已完成（需登录后手测跳过） | 登录态 + `cs_users` 扩展列 |
| 美学社区首页 | `http://localhost:3000/community` | `src/app/community/page.tsx` | 否（发帖/互动/关注流需登录） | 顶栏「美学社区」 | C03 / C07 / C08 | 5 类信息流（推荐/同季型/最新/热门/关注）、搜索、多维筛选、分页、快捷点赞收藏 | 已完成并经本地浏览器验证 | `GET /api/community/posts` |
| 站内投稿发布页 | `http://localhost:3000/community/publish` | `src/app/community/publish/page.tsx` | 是 | 社区首页「发布穿搭作品」 / 顶栏菜单 | C04 | 普通图文与 B/D 快照契约接入、适配季型、色盘、单品清单、AI 标识、确认提交审核 | 已完成（待真库发布验证） | 登录态 + 迁移 SQL |
| 帖子详情与作者管理页 | `http://localhost:3000/community/posts/<帖子ID>` | `src/app/community/posts/[id]/page.tsx` | 否（仅已公开帖；互动/编辑需登录） | 点击社区卡片标题或封面 | C04 / C05 / C06 / C08 | 多图/文本详情、作者与适配季型分离展示、点赞、分类收藏、评论回复、分享、复刻实时验权、举报屏蔽、作者编辑/隐藏/删除/申诉 | 已完成（待真库数据验证） | 真实帖子记录 + 迁移 SQL |
| 公开用户主页 | `http://localhost:3000/community/users/<用户UID>` | `src/app/community/users/[id]/page.tsx` | 否 | 点击帖子卡片或详情页作者头像/昵称 | C05 / C07 | 仅按隐私白名单展示公开资料、关注/取关、屏蔽/取消屏蔽、Ta 的公开作品 | 已完成（待真库数据验证） | 迁移 SQL |
| 个人中心聚合页 | `http://localhost:3000/me` | `src/app/me/page.tsx` | 是 | 顶栏「个人中心」 / 账户下拉菜单 | C06 / C07 | 资料编辑、5 项统计汇总、我的作品、分类收藏、消息通知、关注与屏蔽管理、A/B/D 聚合入口 | 已完成（A/B/D 联调项明确标待联调） | 登录态 + 迁移 SQL |
| 双画像人设与隐私页 | `http://localhost:3000/me/persona` | `src/app/me/persona/page.tsx` | 是 | 个人中心「人设与隐私」 / 顶栏菜单 | C02 | 美学档案查看（无诊断显未知）、创作人设编辑与跳过、生成隐私底线与公开字段授权 | 已完成（待登录后手测保存） | 登录态 + 迁移 SQL |
| 独立内容审核工作台 | `http://localhost:3000/moderation` | `src/app/moderation/page.tsx` | 是（仅审核员可见内容） | 审核员顶栏菜单「内容审核工作台」 | C06 | 待审投稿过审/驳回、举报处置下架、申诉审批恢复、审计日志；普通用户显 403 | 已完成（需配置审核员白名单手测） | 审核员白名单 + 迁移 SQL |
| 账号设置页（已有增强兼容） | `http://localhost:3000/settings` | `src/app/settings/page.tsx` | 是 | 顶栏下拉菜单「设置」 | C01 | 修改密码与退出登录 | 已有功能复用通过 | CloudBase Auth |

---

## 三、逐项人工功能测试步骤（C01–C10）

### 3.1 用户体系（C01 / C02）

#### TC-01：新用户注册、登录、刷新保持与退出登录（C01）
- **测试目的**：确认新用户注册无身份二选一、登录态刷新不丢失、退出后受保护路由拒绝。
- **前置条件**：已配置 CloudBase Auth，服务运行于 `http://localhost:3000`。
- **页面地址**：`http://localhost:3000/login`
- **操作步骤**：
  1. 打开 `/login`，切换至「注册」标签，确认界面无“普通用户/博主”选择框。
  2. 输入未注册邮箱（如 `test_u3@example.com`）与 6 位以上密码点击「邮箱注册」，按邮件验证码完成验证（如 CloudBase 开启邮箱验证）。
  3. 登录成功后按 `F5` 刷新页面。
  4. 点击右上角账户菜单 →「退出登录」，随后在地址栏直接访问 `http://localhost:3000/me`。
- **预期页面表现**：注册与登录流畅；刷新后右上角仍显示当前账号；退出后访问 `/me` 自动跳转至 `/login?next=%2Fme`。
- **预期数据变化**：`cs_users` 自动生成对应 `user_id` 记录，`role='user'`。
- **通过/失败标准**：全程无 500 报错、无身份分流；退出后无法停留受保护页即通过。
- **异常排查**：若注册提示登录方式未开启，检查 CloudBase 控制台身份认证是否开启邮箱登录。

#### TC-02：历史用户登录与原有数据保留（C01）
- **测试目的**：验证迁库前已有账号（含旧普通/博主账号）登录后均可创作发帖，且旧诊断/旧帖子不丢失。
- **前置条件**：测试库已执行 `20261203_member_c_up.sql`；存在历史账号。
- **页面地址**：`http://localhost:3000/login` → `http://localhost:3000/me` → `http://localhost:3000/community/publish`
- **操作步骤**：使用历史账号登录，访问 `/me` 查看作品/诊断数量，再访问 `/community/publish`。
- **预期页面表现**：`/me` 正常展示历史作品与已有诊断记录；`/community/publish` 正常进入表单，无“需要升级博主”拦截。
- **预期数据变化**：无数据丢失或新建重复用户行。
- **异常排查**：核对 CloudBase 登录返回的 `uid` 与 `cs_users.user_id` 是否一致。

#### TC-03：填写、跳过及修改人设问卷与隐私设置（C02）
- **测试目的**：验证跳过问卷不阻断社区与发布，人设与隐私开关可持久化且不改写旧帖子。
- **前置条件**：使用无诊断新账号登录。
- **页面地址**：`http://localhost:3000/onboarding/style-profile` 与 `http://localhost:3000/me/persona`
- **操作步骤**：
  1. 在 `/onboarding/style-profile` 点击「暂不填写，跳过并逛社区」，确认跳回 `/community`。
  2. 进入 `/me/persona`，观察「当前有效季型」显示「未知（未诊断不虚构）」。
  3. 勾选人设定位 `极简`、`职场`，常用词填 `留白, 显白`，取消勾选「公开作品/粉丝统计」，保留「生成时不露脸」勾选，点击「保存人设与隐私配置」。
  4. 按 `F5` 刷新 `/me/persona`，确认表单值保持。
- **预期数据变化**：`cs_users.persona_skipped`、`persona`、`privacy_settings` 更新；已发布历史帖 `author_season` 或正文不变。

### 3.2 美学社区（C03 / C04 / C08）

#### TC-04：信息流切换、搜索与多维筛选（C03 / C08）
- **测试目的**：验证 5 类信息流、组合搜索、清空筛选与「作者季型 ≠ 帖子适配季型」。
- **前置条件**：社区中已有至少 2 篇不同适配季型、不同标签/颜色的已公开帖子（含 1 篇历史纯文本帖）。
- **页面地址**：`http://localhost:3000/community`
- **操作步骤**：
  1. 依次点击「为我推荐」「同季型」「最新」「热门」标签，观察列表变化（未诊断用户点「同季型」应看到引导提示与快捷切换按钮）。
  2. 点击「筛选维度」，输入关键词（如 `雾霾蓝`）、选择适配季型 `适配夏型`、场景 `通勤`，核对结果；再点击「清空筛选」。
- **预期页面表现**：历史纯文本帖正常排版，不虚构色盘或假图；筛选准确；Network 中 `GET /api/community/posts?...` 返回 `200`。

#### TC-05：站内发布图文投稿、详情查看与作者管理（C04）
- **测试目的**：验证未勾选确认不可提交、提交后为待审核（公开流不可见）、审核通过后可编辑/隐藏/删除。
- **前置条件**：已登录普通测试账号 A，另有审核员账号 M。
- **页面地址**：`http://localhost:3000/community/publish`
- **建议测试数据**：标题 `冬日雾霾蓝针织搭配`，正文 `低饱和雾霾蓝针织配米白直筒裤，显白柔和。`，适配季型选 `夏型`，勾「允许复刻」，勾选确认发布复选框。
- **操作步骤**：
  1. 先不勾确认框点击提交，确认页面提示必须确认；勾选后提交。
  2. 提交成功后看到 `pending_review（待审核）` 提示，打开另一无痕窗口（未登录或用户 B）刷新 `/community`，确认**看不到**该待审帖。
  3. 用审核员 M 登录 `/moderation`，对刚才的帖子点击「审核通过并公开」。
  4. 用户 A 进入帖子详情页 `/community/posts/<id>`，验证展示「作者自身季型」与「帖子适配季型」分开显示；点击「编辑正文」修改标题并保存，或测试「隐藏帖子」「恢复公开」「删除帖子」。
- **刷新后预期**：隐藏或删除后刷新 `/community` 与详情页，陌生人立即不可见（404）。

### 3.3 社区互动与关注通知（C05 / C07）

#### TC-06：点赞、评论回复、分类收藏、公开主页、关注与通知（C05 / C07）
- **测试目的**：验证全部互动写入真实数据库、刷新后保留、跨页同步，且通知与收藏权限隔离。
- **前置条件**：存在已公开帖子 `P1`（作者为 U2），当前以用户 U1 登录。
- **页面地址**：`http://localhost:3000/community/posts/<P1_ID>` → `/community/users/<U2_UID>` → `/me`
- **操作步骤**：
  1. 在 `P1` 详情页点击「点赞」，连续快速点击两次后刷新页面，确认点赞数只 +1。
  2. 点击「收藏」，选择场景 `通勤`、风格 `简约` 并确认收藏。
  3. 发表一条主评论 `配色好温柔`，再点该评论右侧「回复」发送 `同款蓝色很显白`。
  4. 点击作者头像进入 `/community/users/<U2_UID>`，点击「关注」，确认只展示 U2 勾选公开的字段，不展示邮箱或私人诊断照片。
  5. 切换至 U2 账号登录，查看顶栏未读角标，进入 `/me?tab=notifications`，确认收到点赞/评论/关注通知，点击「全部标为已读」并刷新。
- **通过标准**：所有计数与状态在 `F5` 刷新后依然存在；U2 看不到 U1 的私密收藏夹。

### 3.4 内容治理与权限边界（C06 / C09）

#### TC-07：复刻开关、举报、屏蔽与越权拦截（C06 / C09）
- **测试目的**：验证越权操作、关闭复刻、屏蔽过滤与独立审核角色隔离。
- **页面地址**：`/community/posts/<P1_ID>`、`/moderation`
- **操作步骤**：
  1. 用普通账号 U1 直接访问 `/moderation`，确认页面显示「无审核权限（403）」。
  2. 用 U1 尝试向他人帖子直接通过浏览器 DevTools 发起 `PATCH`/`DELETE` `/api/community/posts/<P1_ID>`，确认返回 `403 FORBIDDEN`。
  3. 作者 U2 在 `P1` 详情页点击「关闭复刻权限」；U1 点击「同款复刻入口」，确认提示「作者已关闭该帖子的复刻授权，禁止发起新的复刻」。
  4. U1 在 `P1` 详情页点击「举报」并提交；再用审核员 M 登录 `/moderation` 将该举报「下架目标内容」。
  5. U1 进入 `/me?tab=favorites`，确认之前收藏的 `P1` 标记为「已失效」，封面图不再展示。
  6. U1 在 `/community/users/<U2_UID>` 点击「屏蔽用户」，确认 `/community` 信息流不再展示 U2 的任何帖子。

### 3.5 个人中心与运营（C06 / C10）

#### TC-08：个人中心聚合与基础统计（C06）
- **页面地址**：`http://localhost:3000/me`
- **操作步骤**：
  1. 查看顶部 5 项统计（作品浏览、累计获赞、累计被收藏、累计评论、确认复刻）是否与下方「我的作品」明细汇总一致。
  2. 检查「个人衣橱」「季型诊断历史」「AI 穿搭记录」卡片能正确显示数量并跳转 `/wardrobe`、`/history`、`/outfit`。
  3. 检查「AI 创作草稿箱」「心愿单与灵感库」「外部社交账号管理」卡片明确标识为「待联调」，未伪造假数据。

#### TC-09：运营看板与多套人设（C10，P2 待开发）
- **当前状态**：**待开发 / 待确认排期（未进入实现阶段）**。
- **说明**：在 `cs_users.active_persona_id` 已预留外键占位，当前 `/me/persona` 明确提示「P0 单套人设 · 多套人设（C10）待排期」，本项不得作为已通过测试项目勾选。

---

## 四、端到端连续业务场景测试

> **双账号隔离测试技巧**：同时测试用户 A 与用户 B（或审核员 M）时，请使用 **正常浏览器窗口登录用户 A**，按 `Ctrl + Shift + N` 打开 **Chrome/Edge 无痕（InPrivate）窗口登录用户 B**（或分别使用 Chrome 与 Edge），避免共用 `localStorage` 导致登录态互相覆盖。

### 场景一：新用户完整使用流程
1. 打开无痕窗口访问 `/login`，注册新账号并登录。
2. 在引导页 `/onboarding/style-profile` 点击「暂不填写，跳过并逛社区」。
3. 在 `/me/persona` 填写人设定位 `极简` 并保存，刷新确认生效。
4. 前往 `/community`，切换「推荐 / 最新 / 热门」，使用搜索框搜索关键词并测试筛选后清空。
5. 点击「发布穿搭作品」进入 `/community/publish`，填写标题、正文、适配季型、色盘并勾选确认提交。
6. （用审核员窗口在 `/moderation` 审核通过该帖后）新用户前往 `/me`「我的作品」查看该帖状态变为 `已公开`。
7. 点进详情页点击「编辑正文」修改内容保存，再回到详情页测试「删除帖子」，确认 `/community` 与 `/me` 中同步消失。

### 场景二：两个用户之间的社区互动
1. **窗口 1（用户 A）**：发布一篇帖子并经审核公开，记录帖子 URL。
2. **窗口 2（用户 B）**：登录账号 B，在 `/community` 找到用户 A 的帖子并进入详情页。
3. 用户 B 依次执行：点赞 → 发表评论与回复 → 收藏（选场景/风格）→ 点击作者头像关注用户 A。
4. **窗口 1（用户 A）**：刷新顶部导航栏，确认未读通知数字增加；进入 `/me?tab=notifications` 核对点赞、评论、关注三条通知内容完整，标记已读；查看顶部 5 项统计中浏览、点赞、评论、收藏计数准确增加。

### 场景三：权限控制与治理全链路
1. **窗口 1（用户 A）**：发布帖子并开启「允许复刻」，之后进入帖子详情页点击「关闭复刻权限」。
2. **窗口 2（用户 B）**：刷新帖子详情页，点击「同款复刻入口」验证被拒绝；尝试打开 `/moderation` 验证返回 403；在帖子详情页提交一次举报。
3. **窗口 3 / 切换审核员 M**：登录具备审核权限的测试账号（邮箱已在 `.env.local` 的 `MEMBER_C_MODERATOR_EMAILS` 中配置），打开 `/moderation`，在「待处理举报」中点击「下架目标内容」。
4. **窗口 1（用户 A）**：在 `/me` 中看到作品变为 `已下架`，提交一条申诉；审核员 M 在 `/moderation` 通过申诉恢复公开，验证闭环恢复正常。

---

## 五、常见问题排查指南

| 现象 | 检查方法与排查命令 / DevTools | 常见原因与解决办法 |
|---|---|---|
| **1. 项目无法启动** | 查看运行 `npm run dev` 的 PowerShell 报错；运行 `node -v` 检查版本 | Node 版本过低或 `node_modules` 损坏；确认 Node ≥ 20 并重新执行 `npm install`；若报 `.next` 锁占用，删除 `.next` 目录（`Remove-Item -Recurse -Force .next`）后重启 |
| **2. 端口 3000 被占用** | PowerShell 执行 `netstat -ano \| findstr :3000` 查看占用 PID | 上一次 `npm run dev` 未关闭；执行 `taskkill /PID <PID> /F` 或改用 `npx next dev -p 3001` |
| **3. CloudBase 登录失败** | 打开 DevTools → Network 查看 CloudBase 认证域名请求返回值与错误码 | 检查 `.env.local` 中 `NEXT_PUBLIC_CLOUDBASE_ENV_ID` 与 `NEXT_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY` 是否正确；确认 CloudBase 控制台已开启「邮箱密码登录」 |
| **4. 登录成功但接口返回 401 / 403** | 查看 Next.js 终端 `[auth-debug]` 日志（`authorizationHeaderPresent`、`cloudbaseEnvPresent`）及 Network 请求头 `Authorization` | ① `401`：Token 过期或未带上 `Bearer` 头，退出重新登录；② `403 MODERATOR_REQUIRED`：访问 `/moderation` 时账号邮箱未加入 `.env.local` 的 `MEMBER_C_MODERATOR_EMAILS`；③ `403 FORBIDDEN`：跨用户编辑他人资源（正常安全拦截） |
| **5. PostgreSQL 数据库连接失败** | 检查 Next.js 终端错误日志；核对 `.env.local` 中的 `CLOUDBASE_APIKEY` 与 `NEXT_PUBLIC_CLOUDBASE_ENV_ID` | `CLOUDBASE_APIKEY` 为空、填成前端 Publishable Key，或本地网络无法连接 `*.api.tcloudbasegateway.com`；更新密钥并重启 `npm run dev` |
| **6. 提示表或字段不存在（503 `SCHEMA_MIGRATION_REQUIRED`）** | 在 DevTools → Network 查看接口响应 JSON 是否含 `"error": "SCHEMA_MIGRATION_REQUIRED"` | 尚未在 CloudBase PostgreSQL 执行增量迁移脚本；按第 1.2 节第 7 步在 CloudBase SQL 编辑器执行 `db/migrations/20261203_member_c_up.sql` |
| **7. 页面可以打开但没有数据** | 查看 Network `GET /api/community/posts` 返回的 `posts` 与 `total`，并在 CloudBase SQL 编辑器运行 `select id, status from cs_community_posts;` | 新发布的帖子处于 `pending_review`（待审核）或被屏蔽/隐藏；用审核员在 `/moderation` 审核通过后即可在公开信息流看到 |
| **8. 帖子发布失败** | 查看 DevTools → Network `POST /api/community/posts` 响应状态码与 `message` | `422 CONFIRMATION_REQUIRED`：未勾选发布确认框；`400`：图片 URL 含私有签名参数或协议非法（改用公开 HTTPS 或 `/...` 路径）；`409`：同幂等键改了内容，刷新页面重试 |
| **9. 点赞、评论或收藏刷新后消失** | 打开 Network 观察操作时 `PUT /like`、`POST /comments`、`PUT /favorite` 是否返回 `200/201`；去 CloudBase SQL 查 `cs_post_likes` / `cs_post_comments` / `cs_post_favorites` | 若接口报错 `503` 说明未建 `cs_post_favorites` 或未扩 `cs_post_comments`；若前端乐观更新后刷新没了，说明对应 API 失败了，按 Network 错误码排查 |
| **10. 浏览器 API 请求返回 404 / 500** | 查看 Next.js 终端堆栈日志与 Browser Network URL 拼写 | `404`：目标帖子被隐藏/下架/屏蔽/删除（权限隐藏规则）或路由拼错；`500`：检查终端 `[api/...]` 日志定位 PostgREST 返回详情 |
| **11. 修改环境变量后没有生效** | 检查 `.env.local` 是否保存成功，确认是否重启了服务 | Next.js 仅在启动时加载 `.env.local`；修改任何环境变量（尤其是 `MEMBER_C_MODERATOR_EMAILS`）后必须 `Ctrl + C` 停止并重新执行 `npm run dev` |
| **12. 自动化测试通过但真实页面无法使用** | 对比测试模式：自动化测试使用的是隔离内存 Store（`InMemoryMemberCStore`），真实页面连接 CloudBase 网关与远程 PostgreSQL | 逐一核对：① 远程 PostgreSQL 是否执行了 `20261203_member_c_up.sql`；② `.env.local` 中服务端 `CLOUDBASE_APIKEY` 是否有效；③ 浏览器是否开启了拦截脚本或过期会话（可清除站内缓存后重新登录） |
