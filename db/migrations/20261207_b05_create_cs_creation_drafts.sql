-- B05 创作草稿表（幂等）。在 CloudBase 控制台 → 数据库（PostgreSQL）→ SQL 编辑器执行。
-- 不删除/重建任何已有表；已存在则跳过，只补齐索引与权限。
BEGIN;

CREATE TABLE IF NOT EXISTS public.cs_creation_drafts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text NOT NULL,
  title       text NOT NULL DEFAULT '',
  content     text NOT NULL DEFAULT '',
  mode        text NOT NULL DEFAULT 'manual',
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cs_creation_drafts_user_updated_idx
  ON public.cs_creation_drafts (user_id, updated_at DESC);

ALTER TABLE public.cs_creation_drafts ENABLE ROW LEVEL SECURITY;

-- 与 db/schema.sql 保持一致：仅放行 service_role，前端只能经 /api/* 访问。
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO service_role';
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.cs_creation_drafts TO service_role';
    EXECUTE 'DROP POLICY IF EXISTS cs_creation_drafts_service_all ON public.cs_creation_drafts';
    EXECUTE 'CREATE POLICY cs_creation_drafts_service_all ON public.cs_creation_drafts FOR ALL TO service_role USING (true) WITH CHECK (true)';
  ELSE
    RAISE EXCEPTION 'service_role 不存在，请先在目标环境确认 REST 角色后再执行';
  END IF;
END;
$grant$;

COMMIT;
