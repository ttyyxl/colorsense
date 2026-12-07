-- 人工备份后执行。先通过Storage API清理对象；此脚本只删D元数据，不会删除COS文件。
-- 若仍需文件，禁止先删元数据，以免丢失owner/storageKey清理依据。无CASCADE，不影响C或平台storage schema。
BEGIN;
DROP TABLE public.cs_resources;
COMMIT;
