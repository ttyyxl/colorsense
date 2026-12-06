-- D04 only. 未执行。备份并核实实际REST角色/迁移创建者后，由维护者在测试库手工执行。
-- 复用C客户端预期的service_role；用户已确认该角色存在且BYPASSRLS=true。
-- 这不证明当前REST凭据实际使用该角色。先运行../checks/20261206_d041_compositions_readonly_preflight.sql。
-- 不创建角色、不改全局默认权限、其他成员表或序列。已有同名表必须先核对结构，禁止覆盖。
BEGIN;
DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role' AND rolbypassrls) THEN
    RAISE EXCEPTION 'Expected existing BYPASSRLS service_role not confirmed; stop migration';
  END IF;
  IF current_user IN ('anon','authenticated','service_role') THEN
    RAISE EXCEPTION 'Use a verified migration owner, not an application role';
  END IF;
  IF NOT has_schema_privilege('service_role','public','USAGE') THEN
    RAISE EXCEPTION 'Expected REST role lacks schema USAGE; verify configuration without changing shared grants';
  END IF;
END;
$preflight$;
CREATE TABLE public.cs_compositions (
  id uuid PRIMARY KEY,
  user_id text NOT NULL CHECK(length(user_id)>0),
  client_request_id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
  cover_resource_id text,
  canvas_schema_version integer NOT NULL CHECK(canvas_schema_version=1),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,client_request_id)
);
CREATE INDEX cs_compositions_owner_updated ON public.cs_compositions(user_id,updated_at DESC) WHERE status='active';
ALTER TABLE public.cs_compositions ENABLE ROW LEVEL SECURITY;
-- 默认ACL可能赋予anon查询、authenticated/service_role额外权限，必须逐角色清除。
REVOKE ALL ON public.cs_compositions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE ON public.cs_compositions TO service_role;
-- service_role绕过RLS，隔离必须由D每次查询的已验证user_id过滤保证。
-- 普通角色无表权限且无RLS放行策略；不新增不必要的无条件策略。
DO $verify$
BEGIN
  IF has_table_privilege('anon','public.cs_compositions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('authenticated','public.cs_compositions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('service_role','public.cs_compositions','DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Inherited/owner privileges exceed D table scope; stop without changing shared roles';
  END IF;
  IF current_setting('server_version_num')::integer >= 170000 THEN
    IF has_table_privilege('anon','public.cs_compositions','MAINTAIN')
       OR has_table_privilege('authenticated','public.cs_compositions','MAINTAIN')
       OR has_table_privilege('service_role','public.cs_compositions','MAINTAIN') THEN
      RAISE EXCEPTION 'Unexpected inherited MAINTAIN permission; stop migration';
    END IF;
  END IF;
END;
$verify$;
COMMIT;
-- 若平台REST服务需要刷新schema cache，由维护者按平台文档操作。
