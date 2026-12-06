-- D04.1 CloudBase只读检查。仅在目标测试库由维护者运行；不是迁移，不含密钥或业务记录。
-- SQL控制台身份不一定等于PostgREST实际执行身份。请另由CloudBase控制台/运维确认REST角色名，
-- 只回传角色名及属性，不回传API Key、JWT、连接串或用户数据。

SELECT current_database() AS database_name, current_user AS sql_effective_role,
       session_user AS sql_session_role, current_setting('role', true) AS selected_role;

-- 不读取pg_authid或角色密码；此处列出属性，不能仅凭“service_role”命名推断绕过能力。
SELECT rolname, rolsuper, rolbypassrls, rolinherit, rolcanlogin
FROM pg_roles ORDER BY rolname;

SELECT member_role.rolname AS member_role, inherited_role.rolname AS inherited_role,
       membership.admin_option
FROM pg_auth_members membership
JOIN pg_roles member_role ON member_role.oid = membership.member
JOIN pg_roles inherited_role ON inherited_role.oid = membership.roleid
ORDER BY member_role.rolname, inherited_role.rolname;

SELECT n.nspname, pg_get_userbyid(n.nspowner) AS schema_owner, n.nspacl
FROM pg_namespace n WHERE n.nspname = 'public';

-- 无表时返回0行是正常结果，不能据此认定迁移已执行。
SELECT n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner) AS table_owner,
       c.relrowsecurity, c.relforcerowsecurity, c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'cs_compositions';

SELECT column_name, data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'cs_compositions'
ORDER BY ordinal_position;

SELECT con.conname, con.contype, pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'cs_compositions';

SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'cs_compositions';

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('cs_compositions', 'cs_users', 'cs_community_posts')
ORDER BY tablename, policyname;

-- 显示本表的有效ACL项（包含PUBLIC默认ACL），不执行GRANT。
SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END AS grantee,
       acl.privilege_type, acl.is_grantable
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
WHERE n.nspname = 'public' AND c.relname = 'cs_compositions';

-- 检查未来对象默认授权，防止把“未显式GRANT anon”误认为不存在继承/默认授权。
SELECT pg_get_userbyid(d.defaclrole) AS object_creator,
       COALESCE(n.nspname, '(global)') AS scope, d.defaclobjtype, d.defaclacl
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
WHERE d.defaclnamespace = 0 OR n.nspname = 'public';
