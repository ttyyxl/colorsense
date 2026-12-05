-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C（用户体系与美学社区）回滚脚本（DOWN）
-- 注意：
--   - 仅回滚成员 C 新增表与新增列
--   - 保留基础表 cs_users / cs_community_posts / cs_post_likes / cs_post_comments
--     及其原始字段，确保现有历史数据与成员 A/B/D 表不受影响
-- ============================================================

-- 1. 删除新增表（按外键依赖顺序）
drop table if exists cs_engagement_events;
drop table if exists cs_notifications;
drop table if exists cs_user_follows;
drop table if exists cs_user_blocks;
drop table if exists cs_moderation_appeals;
drop table if exists cs_moderation_actions;
drop table if exists cs_community_reports;
drop table if exists cs_post_favorites;

-- 2. 回滚 cs_post_comments 新增索引与字段
drop index if exists cs_post_comments_post_parent_created_idx;
alter table cs_post_comments drop constraint if exists cs_post_comments_status_check;
alter table cs_post_comments drop column if exists updated_at;
alter table cs_post_comments drop column if exists status;
alter table cs_post_comments drop column if exists parent_id;

-- 3. 回滚 cs_community_posts 新增索引、约束与字段
drop index if exists cs_community_posts_uid_idempotency_uidx;
drop index if exists cs_community_posts_styles_gin;
drop index if exists cs_community_posts_scenes_gin;
drop index if exists cs_community_posts_tags_gin;
drop index if exists cs_community_posts_adapted_seasons_gin;
drop index if exists cs_community_posts_uid_status_idx;
drop index if exists cs_community_posts_status_pub_idx;

alter table cs_community_posts drop constraint if exists cs_community_posts_status_check;
alter table cs_community_posts drop constraint if exists cs_community_posts_source_type_check;

alter table cs_community_posts drop column if exists recreation_count;
alter table cs_community_posts drop column if exists favorite_count;
alter table cs_community_posts drop column if exists comment_count;
alter table cs_community_posts drop column if exists like_count;
alter table cs_community_posts drop column if exists view_count;
alter table cs_community_posts drop column if exists revision;
alter table cs_community_posts drop column if exists payload_hash;
alter table cs_community_posts drop column if exists idempotency_key;
alter table cs_community_posts drop column if exists review_note;
alter table cs_community_posts drop column if exists reviewed_at;
alter table cs_community_posts drop column if exists reviewed_by;
alter table cs_community_posts drop column if exists published_at;
alter table cs_community_posts drop column if exists user_confirmed_at;
alter table cs_community_posts drop column if exists allow_recreation;
alter table cs_community_posts drop column if exists status;
alter table cs_community_posts drop column if exists ai_label;
alter table cs_community_posts drop column if exists is_ai_generated;
alter table cs_community_posts drop column if exists source_version;
alter table cs_community_posts drop column if exists source_id;
alter table cs_community_posts drop column if exists source_type;
alter table cs_community_posts drop column if exists outfit_items;
alter table cs_community_posts drop column if exists styles;
alter table cs_community_posts drop column if exists scenes;
alter table cs_community_posts drop column if exists color_palette;
alter table cs_community_posts drop column if exists adapted_seasons;
alter table cs_community_posts drop column if exists author_season;
alter table cs_community_posts drop column if exists media;
alter table cs_community_posts drop column if exists cover_url;
alter table cs_community_posts drop column if exists title;

-- 4. 回滚 cs_users 新增约束与字段
alter table cs_users drop constraint if exists cs_users_role_check;
alter table cs_users drop column if exists active_persona_id;
alter table cs_users drop column if exists persona_skipped;
alter table cs_users drop column if exists privacy_settings;
alter table cs_users drop column if exists persona;
alter table cs_users drop column if exists legacy_role;
alter table cs_users drop column if exists role;
alter table cs_users drop column if exists avatar_url;
alter table cs_users drop column if exists bio;
