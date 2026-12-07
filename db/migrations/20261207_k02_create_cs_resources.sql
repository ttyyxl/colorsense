-- D K02/K03资源业务元数据；不修改CloudBase内置storage schema或C表。不执行自动迁移。
-- 执行前确认实际REST角色、迁移创建者、私有Bucket及storage.objects/buckets的RLS。
BEGIN;
DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role' AND rolbypassrls) THEN
    RAISE EXCEPTION 'Expected existing BYPASSRLS service_role not confirmed';
  END IF;
  IF current_user IN ('anon','authenticated','service_role') THEN
    RAISE EXCEPTION 'Use a verified migration owner, not an application role';
  END IF;
  IF NOT has_schema_privilege('service_role','public','USAGE') THEN
    RAISE EXCEPTION 'Verify existing schema privileges without changing shared grants';
  END IF;
END;
$preflight$;
CREATE TABLE public.cs_resources (
  id uuid PRIMARY KEY,
  owner_uid text NOT NULL CHECK(length(btrim(owner_uid))>0),
  kind text NOT NULL CHECK(kind IN ('wardrobe_original','garment_crop','garment_mask','garment_cutout','outfit_cover','outfit_canvas','ai_generated_image','community_image')),
  bucket_id text NOT NULL CHECK(length(bucket_id)>0),
  storage_key text NOT NULL CHECK(storage_key ~ '^d-resources/[a-f0-9-]{36}/v1\.(jpg|png|webp|gif)$'),
  mime_type text NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp','image/gif')),
  size_bytes bigint NOT NULL CHECK(size_bytes>0 AND size_bytes<=8388608),
  width integer NOT NULL CHECK(width>0 AND width<=8000),
  height integer NOT NULL CHECK(height>0 AND height<=8000),
  checksum_sha256 text NOT NULL CHECK(checksum_sha256 ~ '^[a-f0-9]{64}$'),
  access text NOT NULL DEFAULT 'private' CHECK(access IN ('private','authorized','public')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','revoked','deleted')),
  state text NOT NULL CHECK(state IN ('uploading','ready','failed','deleting','deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bucket_id,storage_key),
  CHECK((status='deleted')=(state IN ('deleting','deleted')))
);
CREATE INDEX cs_resources_owner_created ON public.cs_resources(owner_uid,created_at DESC);
CREATE INDEX cs_resources_cleanup ON public.cs_resources(state,updated_at) WHERE state<>'ready';
ALTER TABLE public.cs_resources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cs_resources FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.cs_resources TO service_role;
-- service_role绕过RLS；普通消费必须验证owner/purpose，C代理专用入口只能在受信后端使用。
DO $verify$
BEGIN
  IF has_table_privilege('anon','public.cs_resources','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('authenticated','public.cs_resources','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('service_role','public.cs_resources','DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Inherited privileges exceed D resource table scope';
  END IF;
  IF current_setting('server_version_num')::integer>=170000 THEN
    IF has_table_privilege('anon','public.cs_resources','MAINTAIN')
       OR has_table_privilege('authenticated','public.cs_resources','MAINTAIN')
       OR has_table_privilege('service_role','public.cs_resources','MAINTAIN') THEN
      RAISE EXCEPTION 'Unexpected inherited MAINTAIN privileges';
    END IF;
  END IF;
END;
$verify$;
COMMIT;
