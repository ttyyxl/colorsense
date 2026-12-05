-- ============================================================
-- ColorSense × 腾讯云 CloudBase（PostgreSQL 模式）
-- 成员 C 第二轮：独立管理员 / 审核员认证回滚脚本（DOWN）
-- 注意：仅删除 cs_admin_accounts，不删除 cs_users 或社区数据
-- ============================================================

drop index if exists cs_admin_accounts_active_updated_idx;
drop index if exists cs_admin_accounts_user_id_idx;
drop index if exists cs_admin_accounts_username_lower_uidx;
drop table if exists cs_admin_accounts;
