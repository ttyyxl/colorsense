-- 回滚脚本：恢复 public.cs_resources 原有单桶（colorsense-private）与 d-resources 路径约束。
-- 注意：若库中已存在 bucket_id='colorsense-community' 或 posts/ 路径记录，本脚本将中止回滚，避免破坏现有数据。

BEGIN;

DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.cs_resources
    WHERE bucket_id = 'colorsense-community' OR storage_key LIKE 'posts/%'
  ) THEN
    RAISE EXCEPTION 'Cannot rollback cs_resources constraints while colorsense-community or posts/ records exist';
  END IF;
END;
$preflight$;

ALTER TABLE public.cs_resources
DROP CONSTRAINT cs_resources_storage_key_check;

ALTER TABLE public.cs_resources
ADD CONSTRAINT cs_resources_storage_key_check
CHECK (storage_key ~ '^d-resources/[a-f0-9-]{36}/v1\.(jpg|png|webp|gif)$');

ALTER TABLE public.cs_resources
DROP CONSTRAINT cs_resources_bucket_id_check;

ALTER TABLE public.cs_resources
ADD CONSTRAINT cs_resources_bucket_id_check
CHECK (bucket_id = 'colorsense-private');

COMMIT;
