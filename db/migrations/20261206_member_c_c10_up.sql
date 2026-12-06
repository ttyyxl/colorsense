-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C 第三轮（C10）：多套创作人设与运营统计增量迁移脚本（UP）
-- 原则：
--   1. 在 20261203_member_c_up.sql 与 20261205_member_c_admin_auth_up.sql 基础上增量追加
--   2. 幂等可重复执行（IF NOT EXISTS / NOT EXISTS 回填 / DROP POLICY IF EXISTS）
--   3. 不修改或删除成员 A/B/D 表及 C01–C09 核心表
--   4. cs_creator_personas 开启 RLS 并仅放行 service_role
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. 幂等确保 cs_users.active_persona_id 字段存在
-- ------------------------------------------------------------
alter table cs_users
  add column if not exists active_persona_id uuid;

-- ------------------------------------------------------------
-- 2. 新建多套创作人设表 cs_creator_personas
-- ------------------------------------------------------------
create table if not exists cs_creator_personas (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null references cs_users (user_id) on delete cascade,
  name        text not null,
  description text not null default '',
  persona     jsonb not null default '{}'::jsonb,
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint cs_creator_personas_name_length_check
    check (char_length(btrim(name)) between 1 and 40)
);

create unique index if not exists cs_creator_personas_user_default_uidx
  on cs_creator_personas (user_id)
  where is_default = true;

create index if not exists cs_creator_personas_user_updated_idx
  on cs_creator_personas (user_id, updated_at desc);

-- ------------------------------------------------------------
-- 3. 历史单套人设幂等兼容回填
-- ------------------------------------------------------------
insert into cs_creator_personas (user_id, name, description, persona, is_default)
select
  u.user_id,
  '默认创作人设',
  '由历史单套人设自动兼容迁移',
  u.persona,
  true
from cs_users u
where u.persona is not null
  and u.persona <> '{}'::jsonb
  and not exists (
    select 1
    from cs_creator_personas p
    where p.user_id = u.user_id
  );

update cs_users u
set active_persona_id = (
  select p.id
  from cs_creator_personas p
  where p.user_id = u.user_id
  order by p.is_default desc, p.updated_at desc
  limit 1
)
where u.active_persona_id is null
  and exists (
    select 1
    from cs_creator_personas p
    where p.user_id = u.user_id
  );

-- ------------------------------------------------------------
-- 4. 统计时间范围查询索引（个人作品统计 & 管理员运营看板）
-- ------------------------------------------------------------
create index if not exists cs_engagement_events_type_created_idx
  on cs_engagement_events (event_type, created_at desc);

create index if not exists cs_post_likes_post_created_idx
  on cs_post_likes (post_id, created_at desc);

create index if not exists cs_post_favorites_post_created_idx
  on cs_post_favorites (post_id, created_at desc);

create index if not exists cs_post_comments_post_created_idx
  on cs_post_comments (post_id, created_at desc);

create index if not exists cs_users_created_at_idx
  on cs_users (created_at desc);

-- ------------------------------------------------------------
-- 5. 开启 RLS 并配置 service_role 全权策略
-- ------------------------------------------------------------
alter table cs_creator_personas enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema public to service_role';
    execute 'grant all privileges on table cs_creator_personas to service_role';
    execute 'drop policy if exists cs_creator_personas_service_all on cs_creator_personas';
    execute 'create policy cs_creator_personas_service_all on cs_creator_personas for all to service_role using (true) with check (true)';
    execute 'grant usage, select on all sequences in schema public to service_role';
  end if;
end $$;
