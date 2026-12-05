-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C（用户体系与美学社区）增量迁移脚本（UP）
-- 原则：
--   1. 幂等可重复执行（IF NOT EXISTS / DROP CONSTRAINT IF EXISTS 等）
--   2. 不重复创建 cs_users / cs_community_posts / cs_post_likes / cs_post_comments
--   3. 不修改成员 A/B/D 独立表（cs_diagnoses / cs_outfit_records / cs_wardrobe_items）
--   4. 全部业务表开启 RLS 并放行 service_role
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. 扩展 cs_users（C01 统一账号与角色 / C02 创作人设与隐私）
-- ------------------------------------------------------------
alter table cs_users
  add column if not exists bio text not null default '';

alter table cs_users
  add column if not exists avatar_url text not null default '';

alter table cs_users
  add column if not exists role text not null default 'user';

alter table cs_users
  add column if not exists legacy_role text;

alter table cs_users
  add column if not exists persona jsonb;

alter table cs_users
  add column if not exists privacy_settings jsonb;

alter table cs_users
  add column if not exists persona_skipped boolean not null default false;

-- P2（C10）多套人设预留关联字段，当前阶段不启用多套人设逻辑
alter table cs_users
  add column if not exists active_persona_id uuid;

alter table cs_users
  drop constraint if exists cs_users_role_check;

alter table cs_users
  add constraint cs_users_role_check
  check (role in ('user', 'moderator', 'admin'));

-- ------------------------------------------------------------
-- 2. 扩展 cs_community_posts（C03/C04/C06/C08）
-- ------------------------------------------------------------
alter table cs_community_posts
  add column if not exists title text not null default '';

alter table cs_community_posts
  add column if not exists cover_url text;

alter table cs_community_posts
  add column if not exists media jsonb not null default '[]'::jsonb;

alter table cs_community_posts
  add column if not exists author_season text;

alter table cs_community_posts
  add column if not exists adapted_seasons text[] not null default '{}';

alter table cs_community_posts
  add column if not exists color_palette text[] not null default '{}';

alter table cs_community_posts
  add column if not exists scenes text[] not null default '{}';

alter table cs_community_posts
  add column if not exists styles text[] not null default '{}';

alter table cs_community_posts
  add column if not exists outfit_items jsonb not null default '[]'::jsonb;

alter table cs_community_posts
  add column if not exists source_type text not null default 'legacy';

alter table cs_community_posts
  add column if not exists source_id text;

alter table cs_community_posts
  add column if not exists source_version text;

alter table cs_community_posts
  add column if not exists is_ai_generated boolean not null default false;

alter table cs_community_posts
  add column if not exists ai_label text not null default '';

alter table cs_community_posts
  add column if not exists status text not null default 'published';

alter table cs_community_posts
  add column if not exists allow_recreation boolean not null default true;

alter table cs_community_posts
  add column if not exists user_confirmed_at timestamptz;

alter table cs_community_posts
  add column if not exists published_at timestamptz;

alter table cs_community_posts
  add column if not exists reviewed_by text;

alter table cs_community_posts
  add column if not exists reviewed_at timestamptz;

alter table cs_community_posts
  add column if not exists review_note text;

alter table cs_community_posts
  add column if not exists idempotency_key text;

alter table cs_community_posts
  add column if not exists payload_hash text;

alter table cs_community_posts
  add column if not exists revision integer not null default 1;

alter table cs_community_posts
  add column if not exists view_count integer not null default 0;

alter table cs_community_posts
  add column if not exists like_count integer not null default 0;

alter table cs_community_posts
  add column if not exists comment_count integer not null default 0;

alter table cs_community_posts
  add column if not exists favorite_count integer not null default 0;

alter table cs_community_posts
  add column if not exists recreation_count integer not null default 0;

alter table cs_community_posts
  drop constraint if exists cs_community_posts_source_type_check;

alter table cs_community_posts
  add constraint cs_community_posts_source_type_check
  check (source_type in ('manual', 'ai_draft', 'canvas_snapshot', 'legacy'));

alter table cs_community_posts
  drop constraint if exists cs_community_posts_status_check;

alter table cs_community_posts
  add constraint cs_community_posts_status_check
  check (status in ('pending_review', 'published', 'rejected', 'hidden', 'removed', 'deleted'));

-- 安全回填历史帖子兼容字段（仅填充空值，幂等）
update cs_community_posts
set
  published_at = coalesce(published_at, created_at),
  adapted_seasons = case
    when (adapted_seasons is null or cardinality(adapted_seasons) = 0)
      and season_type is not null
      and btrim(season_type) <> ''
      then array[btrim(season_type)]
    else coalesce(adapted_seasons, '{}')
  end
where published_at is null
   or adapted_seasons is null
   or (cardinality(adapted_seasons) = 0 and season_type is not null and btrim(season_type) <> '');

-- 同步历史点赞/评论计数基线（幂等）
update cs_community_posts p
set
  like_count = coalesce((select count(*)::integer from cs_post_likes l where l.post_id = p.id), 0),
  comment_count = coalesce((select count(*)::integer from cs_post_comments c where c.post_id = p.id), 0);

create index if not exists cs_community_posts_status_pub_idx
  on cs_community_posts (status, published_at desc, id desc);

create index if not exists cs_community_posts_uid_status_idx
  on cs_community_posts (uid, status, created_at desc);

create index if not exists cs_community_posts_adapted_seasons_gin
  on cs_community_posts using gin (adapted_seasons);

create index if not exists cs_community_posts_tags_gin
  on cs_community_posts using gin (tags);

create index if not exists cs_community_posts_scenes_gin
  on cs_community_posts using gin (scenes);

create index if not exists cs_community_posts_styles_gin
  on cs_community_posts using gin (styles);

create unique index if not exists cs_community_posts_uid_idempotency_uidx
  on cs_community_posts (uid, idempotency_key)
  where idempotency_key is not null;

-- ------------------------------------------------------------
-- 3. 扩展 cs_post_comments（C05 评论回复与治理）
-- ------------------------------------------------------------
alter table cs_post_comments
  add column if not exists parent_id uuid references cs_post_comments (id) on delete set null;

alter table cs_post_comments
  add column if not exists status text not null default 'published';

alter table cs_post_comments
  add column if not exists updated_at timestamptz not null default now();

alter table cs_post_comments
  drop constraint if exists cs_post_comments_status_check;

alter table cs_post_comments
  add constraint cs_post_comments_status_check
  check (status in ('published', 'deleted', 'removed'));

create index if not exists cs_post_comments_post_parent_created_idx
  on cs_post_comments (post_id, parent_id, created_at asc);

-- ------------------------------------------------------------
-- 4. 新建成员 C 域业务表
-- ------------------------------------------------------------

-- 4.1 私人收藏夹（C05，含分类与 A 灵感库引用快照）
create table if not exists cs_post_favorites (
  post_id        uuid not null references cs_community_posts (id) on delete cascade,
  uid            text not null,
  scene_category text not null default '未分类',
  style_category text not null default '未分类',
  note           text not null default '',
  snapshot       jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (post_id, uid)
);

create index if not exists cs_post_favorites_uid_created_idx
  on cs_post_favorites (uid, created_at desc);

-- 4.2 社区举报（C06）
create table if not exists cs_community_reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_uid    text not null,
  target_type     text not null check (target_type in ('post', 'comment', 'user')),
  target_id       text not null,
  reason          text not null,
  detail          text not null default '',
  status          text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  resolved_by     text,
  resolution_note text,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);

create unique index if not exists cs_community_reports_open_uidx
  on cs_community_reports (reporter_uid, target_type, target_id)
  where status = 'open';

create index if not exists cs_community_reports_status_created_idx
  on cs_community_reports (status, created_at desc);

-- 4.3 审核与治理审计日志（C06）
create table if not exists cs_moderation_actions (
  id            uuid primary key default gen_random_uuid(),
  moderator_uid text not null,
  target_type   text not null check (target_type in ('post', 'comment', 'report', 'appeal', 'user')),
  target_id     text not null,
  action        text not null,
  from_status   text,
  to_status     text,
  reason        text not null default '',
  metadata      jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists cs_moderation_actions_created_idx
  on cs_moderation_actions (created_at desc);

-- 4.4 作者申诉（C06）
create table if not exists cs_moderation_appeals (
  id              uuid primary key default gen_random_uuid(),
  post_id         uuid not null references cs_community_posts (id) on delete cascade,
  author_uid      text not null,
  reason          text not null,
  status          text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  resolved_by     text,
  resolution_note text,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);

create index if not exists cs_moderation_appeals_status_created_idx
  on cs_moderation_appeals (status, created_at desc);

-- 4.5 用户屏蔽关系（C06）
create table if not exists cs_user_blocks (
  blocker_uid text not null,
  blocked_uid text not null,
  created_at  timestamptz not null default now(),
  primary key (blocker_uid, blocked_uid),
  check (blocker_uid <> blocked_uid)
);

create index if not exists cs_user_blocks_blocked_idx
  on cs_user_blocks (blocked_uid);

-- 4.6 用户关注关系（P1 C07）
create table if not exists cs_user_follows (
  follower_uid  text not null,
  following_uid text not null,
  created_at    timestamptz not null default now(),
  primary key (follower_uid, following_uid),
  check (follower_uid <> following_uid)
);

create index if not exists cs_user_follows_following_idx
  on cs_user_follows (following_uid);

-- 4.7 站内消息通知（P1 C07）
create table if not exists cs_notifications (
  id            uuid primary key default gen_random_uuid(),
  recipient_uid text not null,
  actor_uid     text not null,
  type          text not null check (type in ('like', 'comment', 'reply', 'follow', 'moderation')),
  target_type   text not null,
  target_id     text not null,
  dedupe_key    text not null,
  payload       jsonb not null default '{}'::jsonb,
  is_read       boolean not null default false,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);

create unique index if not exists cs_notifications_recipient_dedupe_uidx
  on cs_notifications (recipient_uid, dedupe_key);

create index if not exists cs_notifications_recipient_created_idx
  on cs_notifications (recipient_uid, created_at desc);

-- 4.8 浏览 / 复刻确认等去重统计事件（C06 / C08）
create table if not exists cs_engagement_events (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references cs_community_posts (id) on delete cascade,
  event_type text not null check (event_type in ('view', 'recreation_confirmed')),
  actor_uid  text,
  dedupe_key text not null,
  metadata   jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists cs_engagement_events_dedupe_uidx
  on cs_engagement_events (post_id, event_type, dedupe_key);

create index if not exists cs_engagement_events_post_type_idx
  on cs_engagement_events (post_id, event_type);

-- ------------------------------------------------------------
-- 5. 开启 RLS 并为新增表配置 service_role 全权策略
-- ------------------------------------------------------------
alter table cs_post_favorites     enable row level security;
alter table cs_community_reports  enable row level security;
alter table cs_moderation_actions enable row level security;
alter table cs_moderation_appeals enable row level security;
alter table cs_user_blocks        enable row level security;
alter table cs_user_follows       enable row level security;
alter table cs_notifications      enable row level security;
alter table cs_engagement_events  enable row level security;

do $$
declare
  t text;
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema public to service_role';
    foreach t in array array[
      'cs_post_favorites',
      'cs_community_reports',
      'cs_moderation_actions',
      'cs_moderation_appeals',
      'cs_user_blocks',
      'cs_user_follows',
      'cs_notifications',
      'cs_engagement_events'
    ] loop
      execute format('grant all privileges on table %I to service_role', t);
      execute format('drop policy if exists %I on %I', t || '_service_all', t);
      execute format(
        'create policy %I on %I for all to service_role using (true) with check (true)',
        t || '_service_all',
        t
      );
    end loop;
    execute 'grant usage, select on all sequences in schema public to service_role';
  end if;
end $$;
