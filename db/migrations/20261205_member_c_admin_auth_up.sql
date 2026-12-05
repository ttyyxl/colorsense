-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C 第二轮：独立管理员 / 审核员认证增量迁移脚本（UP）
-- 原则：
--   1. 在 20261203_member_c_up.sql 基础上增量追加，不修改或删除已有用户及社区数据
--   2. 幂等可重复执行（IF NOT EXISTS / DROP POLICY IF EXISTS）
--   3. 角色仍由 cs_users.role ('admin' | 'moderator' | 'user') 统一治理
--   4. 管理员账号支持仅用户名 + 密码登录，不要求邮箱或手机号
-- ============================================================

create extension if not exists pgcrypto;

-- 1. 幂等确保 cs_users.role 及约束存在（兼容尚未执行首轮全量迁移的测试环境）
alter table cs_users
  add column if not exists role text not null default 'user';

alter table cs_users
  drop constraint if exists cs_users_role_check;

alter table cs_users
  add constraint cs_users_role_check
  check (role in ('user', 'moderator', 'admin'));

-- 2. 新增独立管理员账号凭据表 cs_admin_accounts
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

-- 3. 开启 RLS 并仅放行 service_role 服务端访问（禁止前端直连读取 password_hash）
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
