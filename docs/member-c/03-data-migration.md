# ColorSense 成员 C 数据库迁移与回滚说明

- 适用数据库：腾讯云 CloudBase PostgreSQL（PostgREST 模式，Schema：`public`）
- 迁移脚本：
  - 正向增量脚本：[20261203_member_c_up.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261203_member_c_up.sql)
  - 安全回滚脚本：[20261203_member_c_down.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261203_member_c_down.sql)

---

## 1. 实体变更范围与兼容性原则

1. **零重复建表**：严格复用既有表 `cs_users`、`cs_community_posts`、`cs_post_likes`、`cs_post_comments`；不触碰成员 A/B/D 独立表（`cs_diagnoses`、`cs_outfit_records`、`cs_wardrobe_items`）。
2. **历史数据兼容**：
   - `cs_users` 新增 `bio`、`avatar_url`、`role`（默认 `'user'`）、`legacy_role`、`persona`、`privacy_settings`、`persona_skipped`、`active_persona_id`（P2 预留）。历史用户无需重注册即可正常使用全部创作与社区功能。
   - `cs_community_posts` 新增 `title`、`cover_url`、`media`、`author_season`、`adapted_seasons`、`color_palette`、`scenes`、`styles`、`outfit_items`、`source_type`（默认 `'legacy'`）、`source_id`、`source_version`、`is_ai_generated`、`ai_label`、`status`（默认 `'published'`）、`allow_recreation`、`user_confirmed_at`、`published_at`、`reviewed_by`、`reviewed_at`、`review_note`、`idempotency_key`、`payload_hash`、`revision` 与 5 个统计计数列，并自动安全回填 `published_at` 与 `adapted_seasons`。
   - `cs_post_comments` 新增 `parent_id`、`status`、`updated_at`。
3. **新增 C 域表（全部开启 RLS 并配置 `service_role` 全权策略）**：
   - `cs_post_favorites`：私有收藏夹与分类、失效遮蔽快照。
   - `cs_community_reports`：举报工单（同人同目标活跃举报唯一索引）。
   - `cs_moderation_actions`：审核与治理不可篡改审计日志。
   - `cs_moderation_appeals`：作者申诉单。
   - `cs_user_blocks`：单向发起、服务端双向过滤的屏蔽关系（禁止自屏蔽）。
   - `cs_user_follows`：关注关系（禁止自关注）。
   - `cs_notifications`：站内消息通知（`(recipient_uid, dedupe_key)` 唯一防重）。
   - `cs_engagement_events`：去重浏览与确认复刻事件表（`(post_id, event_type, dedupe_key)` 唯一防刷）。

---

## 2. 关键索引清单

- `cs_community_posts_status_pub_idx`：`(status, published_at desc, id desc)` —— 支撑最新流、可见性过滤与稳定分页。
- `cs_community_posts_uid_status_idx`：`(uid, status, created_at desc)` —— 支撑个人中心与公开主页作品查询。
- `cs_community_posts_adapted_seasons_gin` / `tags_gin` / `scenes_gin` / `styles_gin` —— 支撑多维筛选查询。
- `cs_community_posts_uid_idempotency_uidx`：`(uid, idempotency_key) where idempotency_key is not null` —— 并发投稿幂等防重唯一约束。
- `cs_post_comments_post_parent_created_idx`：`(post_id, parent_id, created_at asc)` —— 评论与回复加载。
- `cs_notifications_recipient_created_idx`：`(recipient_uid, created_at desc)` —— 通知中心读取。

---

## 3. 安全执行步骤（面向 CloudBase 测试/生产环境）

> ⚠️ **重要提醒**：未经明确授权，本轮未对远程 CloudBase 数据库执行任何 DDL 写入。请在确认目标环境（优先测试环境）后按以下步骤执行：

1. 登录 **腾讯云 CloudBase 控制台**，确认左上角环境 ID 为目标环境（切勿误选未备份生产环境）。
2. 进入 **数据库（PostgreSQL）→ SQL 编辑器**，先执行只读基线行数快照（留存迁移前对账基准）：
   ```sql
   select 'cs_users' as tbl, count(*) from cs_users
   union all select 'cs_community_posts', count(*) from cs_community_posts
   union all select 'cs_post_likes', count(*) from cs_post_likes
   union all select 'cs_post_comments', count(*) from cs_post_comments;
   ```
3. 打开本地文件 `db/migrations/20261203_member_c_up.sql`，全选复制并粘贴到 SQL 编辑器执行。
4. 若需要验证幂等性，可再次粘贴执行一次 `20261203_member_c_up.sql`，应无任何报错且现有业务行数不变。
5. 执行迁移后对账检查：
   ```sql
   select table_name
   from information_schema.tables
   where table_schema = 'public'
     and table_name like 'cs_%'
   order by table_name;
   ```
   确认新增 8 张表全部存在，且旧表行数与迁移前一致、无 `published_at is null and status = 'published'` 异常记录。

---

## 4. 影响范围与回滚方案

- **影响范围**：仅扩展 `cs_users`、`cs_community_posts`、`cs_post_comments` 的新增可选列并创建 8 张成员 C 新表。现有成员 A/B/D 接口与旧数据读写完全向后兼容。
- **回滚方式**：如迁移后需要完整撤销成员 C 表结构变更，在 CloudBase SQL 编辑器粘贴执行 `db/migrations/20261203_member_c_down.sql`。该回滚脚本**仅删除**成员 C 新增的 8 张表与新增列，完整保留 `cs_users`、`cs_community_posts`、`cs_post_likes`、`cs_post_comments` 基础结构及历史数据。

---

## 5. 第二轮新增：管理员认证表增量迁移

- **正向脚本**：[20261205_member_c_admin_auth_up.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261205_member_c_admin_auth_up.sql)
  - 幂等确保 `cs_users.role` 与检查约束（`'user' | 'moderator' | 'admin'`）存在。
  - 创建 `cs_admin_accounts` 表（`id`, `username`, `password_hash`, `user_id -> cs_users(user_id)`, `is_active`, `failed_login_attempts`, `locked_until`, `token_version`, `last_login_at`, `password_changed_at`, `created_by`, `created_at`, `updated_at`）。
  - 创建不区分大小写唯一索引 `cs_admin_accounts_username_lower_uidx` 及 `user_id` 唯一外键，开启 RLS 并仅放行 `service_role`。
- **回滚脚本**：[20261205_member_c_admin_auth_down.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261205_member_c_admin_auth_down.sql)（仅删除 `cs_admin_accounts`，不删除 `cs_users` 与社区数据）。

---

## 6. 第三轮新增：C10 多套人设与统计索引增量迁移

> ⚠️ **注意**：本轮同样未对远程 CloudBase 数据库执行 DDL 写入，需按第 3 节相同流程在确认目标环境后执行。

- **正向脚本**：[20261206_member_c_c10_up.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261206_member_c_c10_up.sql)
  - 幂等确保 `cs_users.active_persona_id uuid` 存在。
  - 新建 `cs_creator_personas` 表（`id`, `user_id -> cs_users(user_id) on delete cascade`, `name` 1..40 约束, `description`, `persona jsonb`, `is_default`, `created_at`, `updated_at`），并创建部分唯一索引 `cs_creator_personas_user_default_uidx`（`where is_default = true`）及 `cs_creator_personas_user_updated_idx`。
  - 幂等回填：为 `cs_users.persona` 非空且尚未存在人设记录的用户自动生成 1 条 `"默认创作人设"`（`is_default = true`），并回填 `cs_users.active_persona_id`。
  - 新增时间范围统计索引：`cs_engagement_events_type_created_idx`、`cs_post_likes_post_created_idx`、`cs_post_favorites_post_created_idx`、`cs_post_comments_post_created_idx`、`cs_users_created_at_idx`。
  - 对 `cs_creator_personas` 开启 RLS 并仅放行 `service_role`。
- **回滚脚本**：[20261206_member_c_c10_down.sql](file:///d:/Donghua%20documents/machine%20learning/大作业/colorsense/db/migrations/20261206_member_c_c10_down.sql)
  - 删除表前先将每个用户的当前活跃人设（或默认人设）JSON 回写至 `cs_users.persona` 防止丢失编辑数据；重置 `cs_users.active_persona_id = null`；仅删除 `cs_creator_personas` 与 C10 新增索引，绝不触碰 `cs_users`、`cs_community_posts`、`cs_post_likes`、`cs_post_comments` 或任何 A/B/D 及 C01–C09 表。
