-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C 第三轮（C10）安全回滚脚本（DOWN）
-- 原则：
--   1. 回滚前先将当前活跃/默认人设 JSON 回写到 cs_users.persona，避免丢失用户编辑
--   2. 重置 cs_users.active_persona_id = null
--   3. 仅移除 C10 新增表与统计索引，绝不删除 cs_users / cs_community_posts /
--      cs_post_likes / cs_post_comments 或任何 A/B/D 与 C01–C09 业务表
-- ============================================================

do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'cs_creator_personas'
  ) then
    update cs_users u
    set persona = coalesce(
      (
        select p.persona
        from cs_creator_personas p
        where p.user_id = u.user_id
          and p.id = u.active_persona_id
        limit 1
      ),
      (
        select p.persona
        from cs_creator_personas p
        where p.user_id = u.user_id
        order by p.is_default desc, p.updated_at desc
        limit 1
      ),
      u.persona
    )
    where exists (
      select 1
      from cs_creator_personas p
      where p.user_id = u.user_id
    );
  end if;
end $$;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'cs_users'
      and column_name = 'active_persona_id'
  ) then
    update cs_users
    set active_persona_id = null
    where active_persona_id is not null;
  end if;
end $$;

drop index if exists cs_users_created_at_idx;
drop index if exists cs_post_comments_post_created_idx;
drop index if exists cs_post_favorites_post_created_idx;
drop index if exists cs_post_likes_post_created_idx;
drop index if exists cs_engagement_events_type_created_idx;

drop index if exists cs_creator_personas_user_updated_idx;
drop index if exists cs_creator_personas_user_default_uidx;
drop table if exists cs_creator_personas;
