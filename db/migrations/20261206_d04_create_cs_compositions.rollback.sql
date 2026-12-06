-- 必须先导出cs_compositions数据；该回滚会永久删除D04作品，须维护者显式确认后手动执行。
-- 与up保持同一执行边界：先确认迁移创建者及现有对象，不自动回滚。
-- 本表附属权限/索引/约束随表删除；不恢复宽泛默认授权，不删除共享角色/schema或其他成员对象。
BEGIN;
DROP TABLE public.cs_compositions;
COMMIT;
