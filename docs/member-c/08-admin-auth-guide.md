# ColorSense 成员 C｜独立管理员认证与社区管理后台使用及验收指南

> 本文档说明第二轮新增的独立管理员 / 审核员账号认证方案、增量数据库迁移 SQL、首个管理员账号创建命令、后台访问地址以及完整人工端到端验收流程。

---

## 一、认证架构与 CloudBase 自定义登录评估结论

### 1.1 CloudBase 自定义登录方案评估
在设计阶段优先评估了 CloudBase Custom Login（`auth.signInWithTicket`），结论如下：
- CloudBase 自定义登录需要在控制台额外配置 RS256 自定义登录私钥、引入服务端 `@cloudbase/node-sdk` 签发 ticket，并且会在客户端复用/覆盖同一套 `@cloudbase/js-sdk` `localStorage` 会话（同一浏览器测试普通用户与管理员时容易产生会话冲突）。
- 当前本地项目 `.env.local` 中未配置自定义登录私钥。

### 1.2 最终落地架构（复用 `cs_users.role` 与现有审核接口）
采用 **服务端 Argon2id 凭据校验 + HMAC-SHA256 HttpOnly 会话 Cookie + `cs_users.role` 统一权限体系**：
1. **普通用户链路零改动**：继续使用 CloudBase Auth（`/login`、邮箱注册/验证码/密码、`AuthProvider`、`useAuth`、`verifyAuth`）。
2. **管理员 / 审核员独立登录（无邮箱/手机号，无公开注册）**：
   - 登录页 `/admin/login` 仅提供「管理员用户名 + 密码」输入。
   - 凭据存储在 `cs_admin_accounts`，通过 `user_id` 外键关联 `cs_users(user_id)`，角色沿用 `cs_users.role`（`admin` / `moderator` / `user`）。
   - 密码使用 Node.js 24 原生 **Argon2id**（PHC 标准格式 `$argon2id$v=19$m=65536,t=3,p=1$...`）加盐哈希存储，对比使用 `crypto.timingSafeEqual`，绝不存储明文、绝不向前端返回 `password_hash`。
3. **安全与防刷机制**：
   - 会话使用 `HttpOnly`、`SameSite=Lax`、`Path=/`（生产环境 `Secure`）的签名 Cookie `cs_admin_session`（默认 8 小时过期，可通过 `ADMIN_SESSION_TTL_HOURS` 调整，签名密钥优先读取 `ADMIN_SESSION_SECRET`，未设置时由 `CLOUDBASE_APIKEY` 派生）。
   - 连续输错密码 **5 次** 自动锁定 **15 分钟**（返回 `429 ACCOUNT_LOCKED`）。
   - 支持禁用账号（`is_active = false`）、退出登录、修改密码，均立即递增 `token_version`，使历史已签发 Cookie 即刻失效。
   - `/api/admin/**` 强制调用 `requireAdminSession()`；普通用户（即便携带有效 CloudBase Token 或伪造 `X-Admin-Context`）访问任何后台接口均被服务端拒绝（`401` / `403`）。
   - 第一轮全部审核能力（`GET /api/community/moderation/queue`、`POST .../review`、`POST .../reports/:id/resolve`、`POST .../appeals/:id/resolve`）通过 `src/lib/server/member-c/auth.ts` 自动识别合法管理员会话 Cookie，实现零重复建设与完整复用。

---

## 二、数据库增量迁移 SQL（CloudBase SQL 编辑器）

> ⚠️ 迁移前请先确认已完成首轮迁移 `db/migrations/20261203_member_c_up.sql`（如尚未执行，请先执行首轮迁移，再执行本轮管理员增量迁移）。未经授权不会自动修改远程数据库。

1. 打开 **腾讯云 CloudBase 控制台 → 数据库（PostgreSQL）→ SQL 编辑器**。
2. 复制并执行新增脚本 [20261205_member_c_admin_auth_up.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261205_member_c_admin_auth_up.sql)：
   ```sql
   create extension if not exists pgcrypto;

   alter table cs_users
     add column if not exists role text not null default 'user';

   alter table cs_users
     drop constraint if exists cs_users_role_check;

   alter table cs_users
     add constraint cs_users_role_check
     check (role in ('user', 'moderator', 'admin'));

   create table if not exists cs_admin_accounts (
     id                    uuid primary key default gen_random_uuid(),
     username              text not null,
     password_hash         text not null,
     user_id               text not null unique references cs_users (user_id) on delete cascade,
     is_active             boolean not null default true,
     failed_login_attempts integer not null default 0,
     locked_until          timestamptz,
     token_version         integer not null default 1,
     last_login_at         timestamptz,
     password_changed_at   timestamptz not null default now(),
     created_by            text,
     created_at            timestamptz not null default now(),
     updated_at            timestamptz not null default now(),
     constraint cs_admin_accounts_username_format_check
       check (username ~ '^[a-zA-Z0-9_.-]{3,32}$')
   );

   create unique index if not exists cs_admin_accounts_username_lower_uidx
     on cs_admin_accounts (lower(username));

   create index if not exists cs_admin_accounts_user_id_idx
     on cs_admin_accounts (user_id);

   create index if not exists cs_admin_accounts_active_updated_idx
     on cs_admin_accounts (is_active, updated_at desc);

   alter table cs_admin_accounts enable row level security;

   do $$
   begin
     if exists (select 1 from pg_roles where rolname = 'service_role') then
       execute 'grant usage on schema public to service_role';
       execute 'grant all privileges on table cs_admin_accounts to service_role';
       execute 'drop policy if exists cs_admin_accounts_service_all on cs_admin_accounts';
       execute 'create policy cs_admin_accounts_service_all on cs_admin_accounts for all to service_role using (true) with check (true)';
     end if;
   end $$;
   ```
3. 如需回滚本轮管理员表，执行 [20261205_member_c_admin_auth_down.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261205_member_c_admin_auth_down.sql)（仅删除 `cs_admin_accounts`，保留 `cs_users` 与全部社区数据）。

---

## 三、创建首个管理员 / 审核员账号命令（Windows PowerShell）

脚本文件：[scripts/create-admin-account.ts](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/scripts/create-admin-account.ts)（**无邮箱、无手机号、密码至少 8 位且含字母与数字**）。

### 方式 A：直接通过服务端 CLI 写入 CloudBase PostgreSQL（推荐）
执行目录：`D:\Donghua documents\machine learning\大作业\colorsense`
```powershell
$env:ADMIN_INIT_PASSWORD = "请替换为你的8位以上字母加数字密码"
npm run admin:create -- --username csadmin --role admin --password-env ADMIN_INIT_PASSWORD
Remove-Item Env:ADMIN_INIT_PASSWORD
```
如需再创建一个仅审核角色账号（`moderator`）：
```powershell
$env:MOD_INIT_PASSWORD = "请替换为审核员密码"
npm run admin:create -- --username csmod --role moderator --password-env MOD_INIT_PASSWORD
Remove-Item Env:MOD_INIT_PASSWORD
```
其他运维常用参数：
- 重置密码：`npm run admin:create -- --username csadmin --reset-password --password-env ADMIN_INIT_PASSWORD`
- 禁用 / 启用账号：`npm run admin:create -- --username csmod --disable` / `--enable`

### 方式 B：生成 SQL 手动在 CloudBase SQL 编辑器执行（`--sql-only`）
若希望先审阅 SQL 再手动入库，可追加 `--sql-only`（脚本现场计算 Argon2id 哈希并输出幂等 SQL，不访问网络）：
```powershell
$env:ADMIN_INIT_PASSWORD = "请替换为你的8位以上字母加数字密码"
npm run admin:create -- --username csadmin --role admin --password-env ADMIN_INIT_PASSWORD --sql-only
Remove-Item Env:ADMIN_INIT_PASSWORD
```

---

## 四、管理后台页面与接口访问清单

| 入口 | URL | 用途 | 权限要求 |
|---|---|---|---|
| **管理员独立登录页** | `http://localhost:3000/admin/login` | 用户名 + 密码登录（无邮箱/手机号，无公开注册） | 公开访问 |
| **社区管理后台控制台** | `http://localhost:3000/admin` | 待审核、已发布、拒绝/下架、举报处理、申诉处理、审核日志、修改密码与账号启停 | 仅 `cs_admin_session` (`admin` / `moderator`) |
| **快速审核工作台** | `http://localhost:3000/moderation` | 兼容管理员 Cookie 与原审核白名单账号的快捷审核页面 | `admin` / `moderator` |
| **普通用户登录页** | `http://localhost:3000/login` | 原有 CloudBase 邮箱登录/注册（不受后台影响） | 公开访问 |

---

## 五、完整人工端到端验收清单

> 建议：正常浏览器窗口登录 **普通用户**，按 `Ctrl + Shift + N` 打开无痕窗口登录 **管理员**，互不干扰。

1. **管理员无邮箱建号与登录**：
   - 执行上述 `npm run admin:create` 创建 `csadmin` 后，在无痕窗口打开 `http://localhost:3000/admin/login`。
   - 确认页面只有「管理员用户名」和「密码」输入框，没有邮箱/手机号、没有注册按钮。
   - 输入 `csadmin` 与密码登录，确认成功跳转至 `http://localhost:3000/admin`。
2. **普通用户原有注册/登录不受影响**：
   - 在普通窗口打开 `http://localhost:3000/login`，验证邮箱登录/注册正常可用。
3. **普通用户提交帖子**：
   - 普通用户打开 `http://localhost:3000/community/publish`，发布一条新帖子并勾选确认提交。
   - 刷新 `http://localhost:3000/community`，确认未过审前公开流**看不到**该帖子；在 `http://localhost:3000/me` 可见其状态为 `待审核`。
4. **管理员审核通过 → 公开社区可见**：
   - 在无痕窗口 `http://localhost:3000/admin` 点击「刷新」→ 在「待审核」标签页找到该帖子 → 填写审核意见 → 点击「审核通过并公开」。
   - 普通窗口刷新 `http://localhost:3000/community`，确认该帖子已进入公开社区。
5. **管理员审核拒绝 → 作者可见原因**：
   - 普通用户再发一篇测试帖；管理员在 `/admin` 的「待审核」标签输入拒绝原因（如 `测试审核拒绝原因`）并点击「审核拒绝」。
   - 确认公开社区不展示该帖子；普通用户打开 `http://localhost:3000/me` 的「我的作品」，确认状态为 `已驳回` 且显示 `审核备注：测试审核拒绝原因`。
6. **普通用户越权访问被拒**：
   - 在已登录普通用户的正常窗口地址栏直接访问 `http://localhost:3000/admin`（跳转到 `/admin/login`）及 `http://localhost:3000/moderation`（显示 `无审核权限（403）`）。
   - 或在 DevTools Console 调用 `fetch('/api/admin/accounts')`，确认返回 `401` / `403`。
7. **退出登录、改密与数据持久化**：
   - 管理员在 `/admin`「账号与安全」修改密码后退出登录，重新用新密码登录成功；退出后直接访问 `/admin` 自动跳回 `/admin/login`。
   - 重启 `npm run dev` 后再次访问 `/admin` 审计日志与社区帖子，确认数据真实保存在 CloudBase PostgreSQL。
