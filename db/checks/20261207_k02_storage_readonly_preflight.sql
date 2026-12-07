-- 只读、仅元数据；由维护者在目标测试库手动运行。本轮不执行。
-- 不读取对象内容、凭据或用户数据，不修改平台storage schema或RLS。
SELECT to_regclass('public.cs_resources') AS d_resource_table,
       to_regclass('storage.buckets') AS platform_buckets,
       to_regclass('storage.objects') AS platform_objects;

SELECT n.nspname,c.relname,pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity,c.relforcerowsecurity,c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname='public' AND c.relname='cs_resources')
   OR (n.nspname='storage' AND c.relname IN ('buckets','objects'));

SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_policies
WHERE (schemaname='public' AND tablename='cs_resources')
   OR (schemaname='storage' AND tablename IN ('buckets','objects'));

-- 若平台storage schema尚未启用，此条报不存在即为阻塞，不自动建表。
SELECT id,name,public,file_size_limit,allowed_mime_types FROM storage.buckets;

-- 候选筛选，不代表已获准复用。还须确认用途、既有策略和其他成员客户端依赖。
-- 完整接纳现有D/C四类图片，且Bucket大小上限不比8MiB更严格。
-- 上限为空/更大或MIME白名单为空虽可接纳请求，但仍须人工评估桶级限制是否合适。
SELECT id,
       id ~ '^[a-zA-Z0-9_-]+$' AS adapter_accepts_bucket_id,
       public IS FALSE AS private_flag,
       (file_size_limit IS NULL OR file_size_limit>=8388608) AS accepts_8mib,
       (allowed_mime_types IS NULL OR
        allowed_mime_types @> ARRAY['image/jpeg','image/png','image/webp','image/gif']::text[]) AS accepts_required_mimes,
       file_size_limit=8388608 AS exact_size_limit,
       allowed_mime_types @> ARRAY['image/jpeg','image/png','image/webp','image/gif']::text[]
         AND allowed_mime_types <@ ARRAY['image/jpeg','image/png','image/webp','image/gif']::text[] AS exact_mime_limit
FROM storage.buckets ORDER BY id;

-- 仅汇总数量，不输出对象路径、内容或用户身份。
SELECT bucket_id,count(*) AS object_count FROM storage.objects GROUP BY bucket_id;

-- 这里是SQL编辑器身份，不能作为实际Storage API/PostgREST角色的证据。
SELECT current_database(),current_user AS sql_editor_role,session_user;
SELECT rolname,rolsuper,rolbypassrls,rolinherit
FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role',current_user);
-- 仅检查函数是否存在及返回类型，不读取JWT或伪造登录身份。
SELECT p.oid::regprocedure AS identity_function,pg_get_function_result(p.oid) AS result_type
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='auth' AND p.proname='uid' AND p.pronargs=0;

SELECT n.nspname,c.relname,
       CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
       a.privilege_type,a.is_grantable
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
WHERE (n.nspname='public' AND c.relname='cs_resources')
   OR (n.nspname='storage' AND c.relname IN ('buckets','objects'));

-- 已有同名资源表时逐项对比迁移，禁止靠IF NOT EXISTS忽略结构差异。
SELECT column_name,data_type,udt_name,is_nullable,column_default
FROM information_schema.columns WHERE table_schema='public' AND table_name='cs_resources'
ORDER BY ordinal_position;
SELECT conname,pg_get_constraintdef(oid) AS definition
FROM pg_constraint WHERE conrelid=to_regclass('public.cs_resources');
SELECT indexname,indexdef FROM pg_indexes
WHERE schemaname='public' AND tablename='cs_resources';
