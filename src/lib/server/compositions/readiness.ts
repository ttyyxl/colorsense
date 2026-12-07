import { pgSelect, isDatabaseConfigured } from "../pg";

// 必须与Repository和迁移保持一致；只读探测不代替写权限、约束和RLS实库验收。
export const COMPOSITION_COLUMNS = "id,user_id,client_request_id,name,snapshot,cover_resource_id,canvas_schema_version,revision,status,created_at,updated_at";
export async function checkCompositionReadiness(uid: string, options = {
    enabled: process.env.COMPOSITIONS_DB_READY === "true",
    configured: isDatabaseConfigured(),
    probe: async (owner: string) => { await pgSelect("cs_compositions", { select: COMPOSITION_COLUMNS, filters: [["user_id", "eq", owner]], limit: 1 }); },
}) {
    if (!options.enabled) return { databaseReady: false, databaseState: "disabled", databaseMessage: "搭配库尚未启用：请先补齐第4–10条数据库预检、核实实际REST角色及迁移创建者，再由维护者审核执行迁移。" };
    if (!options.configured) return { databaseReady: false, databaseState: "missing_config", databaseMessage: "缺少现有CloudBase环境或服务端数据库配置；未连接数据库。" };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([options.probe(uid), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error("timeout")), 10000); })]);
        return { databaseReady: true, databaseState: "readable", databaseMessage: "搭配表字段及当前用户读取探测通过；写权限、版本冲突和用户隔离仍需真实验收。" };
    } catch {
        return { databaseReady: false, databaseState: "unavailable", databaseMessage: "搭配表尚不可读：请核对迁移、第4–10条预检、REST权限及schema cache；未标记保存成功。" };
    } finally { if (timer) clearTimeout(timer); }
}
