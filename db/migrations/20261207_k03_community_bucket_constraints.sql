-- 增量迁移：为成员 C 社区媒体启用独立私有桶 colorsense-community 及 posts/{assetId}/v{version}.{ext} 存储路径。
-- 基于 db/migrations/20261207_k02_create_cs_resources.sql 执行增量调整：
-- 1. 仅更新 cs_resources_bucket_id_check 与 cs_resources_storage_key_check 两个 CHECK 约束；
-- 2. 其余 12 个约束、表结构、索引、RLS、权限、历史资源记录及存储桶权限均保持不变。

BEGIN;

ALTER TABLE public.cs_resources
DROP CONSTRAINT cs_resources_bucket_id_check;

ALTER TABLE public.cs_resources
ADD CONSTRAINT cs_resources_bucket_id_check
CHECK (
    bucket_id IN (
        'colorsense-private',
        'colorsense-community'
    )
);

ALTER TABLE public.cs_resources
DROP CONSTRAINT cs_resources_storage_key_check;

ALTER TABLE public.cs_resources
ADD CONSTRAINT cs_resources_storage_key_check
CHECK (
    (
        bucket_id = 'colorsense-private'
        AND storage_key ~
            '^d-resources/[a-f0-9-]{36}/v1\.(jpg|png|webp|gif)$'
    )
    OR
    (
        bucket_id = 'colorsense-community'
        AND kind = 'community_image'
        AND storage_key ~
            '^posts/[a-f0-9-]{36}/v[1-9][0-9]*\.(jpg|png|webp|gif)$'
    )
);

COMMIT;
