import { randomUUID } from "node:crypto";
import { ApiError } from "../../shared/api-types";
import { pgSelect, pgInsert, pgUpdate, PostgrestError, isDatabaseConfigured } from "../pg";
import { SavedCompositionSchema, type SavedComposition, type CreateInput, type UpdateInput, type Snapshot, SnapshotSchema } from "../../composition/persistence/contracts";
export interface Row {
    id: string;
    user_id: string;
    name: string;
    snapshot: Snapshot;
    cover_resource_id: string | null;
    canvas_schema_version: number;
    revision: number;
    status: "active" | "deleted";
    created_at: string;
    updated_at: string;
    client_request_id: string;
}
export interface CompositionRepository {
    list(uid: string): Promise<Row[]>;
    get(uid: string, id: string): Promise<Row | null>;
    byRequest(uid: string, key: string): Promise<Row | null>;
    insert(row: Row): Promise<Row>;
    update(uid: string, id: string, revision: number, patch: Partial<Row>): Promise<Row | null>;
}
export const repository: CompositionRepository = {
    list: uid => pgSelect<Row>("cs_compositions", { filters: [["user_id", "eq", uid], ["status", "eq", "active"]], order: "updated_at.desc", limit: 100 }),
    get: async (uid, id) => (await pgSelect<Row>("cs_compositions", { filters: [["id", "eq", id], ["user_id", "eq", uid], ["status", "eq", "active"]], limit: 1 }))[0] ?? null,
    byRequest: async (uid, key) => (await pgSelect<Row>("cs_compositions", { filters: [["user_id", "eq", uid], ["client_request_id", "eq", key]], limit: 1 }))[0] ?? null,
    insert: async (row) => { const result = (await pgInsert<Row>("cs_compositions", row as unknown as Record<string, unknown>))[0]; if (!result)
        throw new ApiError("UPSTREAM_ERROR"); return result; },
    update: async (uid, id, revision, patch) => (await pgUpdate<Row>("cs_compositions", [["id", "eq", id], ["user_id", "eq", uid], ["revision", "eq", revision], ["status", "eq", "active"]], patch))[0] ?? null,
};
export function requireDatabaseReady() {
    // 迁移必须由维护者执行；未确认前不发起真实数据库请求。
    if (process.env.COMPOSITIONS_DB_READY !== "true" || !isDatabaseConfigured())
        throw new ApiError("UPSTREAM_ERROR");
}
export function fromRow(row: Row): SavedComposition {
    const iso = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : value;
    const parsed = SavedCompositionSchema.safeParse({ compositionId: row.id, ownerUserId: row.user_id, name: row.name, snapshot: row.snapshot, revision: row.revision, status: row.status, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) });
    if (!parsed.success || row.canvas_schema_version !== 1 || row.cover_resource_id !== parsed.data.snapshot.cover.resourceId)
        throw new ApiError("RESOURCE_UNAVAILABLE");
    return parsed.data;
}
export function compositionService(repo: CompositionRepository) {
    function requireUid(uid: string) { if (!uid.trim()) throw new ApiError("AUTH_REQUIRED"); }
    function owned(uid: string, row: Row) { if (row.user_id !== uid) throw new ApiError("NOT_FOUND"); return fromRow(row); }
    async function get(uid: string, id: string) { requireUid(uid); const row = await repo.get(uid, id); if (!row)
        throw new ApiError("NOT_FOUND"); return owned(uid, row); }
    return {
        get,
        list: async (uid: string) => { requireUid(uid); return (await repo.list(uid)).map(row => owned(uid, row)); },
        async create(uid: string, input: CreateInput) {
            requireUid(uid);
            const existing = await repo.byRequest(uid, input.clientRequestId);
            const replay = (row: Row) => { const result = owned(uid, row); if (row.status !== "active" || row.name !== input.name || JSON.stringify(SnapshotSchema.parse(row.snapshot)) !== JSON.stringify(input.snapshot))
                throw new ApiError("CONFLICT"); return result; };
            if (existing)
                return replay(existing);
            const now = new Date().toISOString();
            try {
                return owned(uid, await repo.insert({ id: randomUUID(), user_id: uid, name: input.name, snapshot: input.snapshot, client_request_id: input.clientRequestId, cover_resource_id: input.snapshot.cover.resourceId, canvas_schema_version: 1, revision: 1, status: "active", created_at: now, updated_at: now }));
            }
            catch (error) {
                if (error instanceof PostgrestError && error.code === "23505") {
                    const row = await repo.byRequest(uid, input.clientRequestId);
                    if (row)
                        return replay(row);
                }
                throw error;
            }
        },
        async update(uid: string, id: string, input: UpdateInput) { await get(uid, id); const row = await repo.update(uid, id, input.revision, { name: input.name, snapshot: input.snapshot, cover_resource_id: input.snapshot.cover.resourceId, revision: input.revision + 1, updated_at: new Date().toISOString() }); if (!row)
            throw new ApiError("CONFLICT"); return owned(uid, row); },
        async remove(uid: string, id: string, revision: number) { await get(uid, id); const row = await repo.update(uid, id, revision, { status: "deleted", revision: revision + 1, updated_at: new Date().toISOString() }); if (!row)
            throw new ApiError("CONFLICT"); owned(uid, row); return { compositionId: id, status: "deleted" as const, revision: row.revision }; },
    };
}
