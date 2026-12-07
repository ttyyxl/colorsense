import { pgInsert, pgSelect, pgUpdate, PostgrestError } from "../pg";
import { ApiError } from "../../shared/api-types";
import { callUpstream } from "../../shared/api";
import { StoredResourceSchema, type StoredResource, type ResourceRepository } from "./types";

function fromRow(row: Record<string, unknown>): StoredResource {
    const iso = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : value;
    const parsed = StoredResourceSchema.safeParse({
        resourceId: row.id, ownerUid: row.owner_uid, ownerUserId: row.owner_uid, kind: row.kind,
        storageKey: row.storage_key, bucketId: row.bucket_id, mediaType: row.mime_type, mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes), width: row.width, height: row.height, checksum: row.checksum_sha256,
        access: row.access, version: row.version, status: row.status, state: row.state,
        createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    });
    if (!parsed.success) throw new ApiError("RESOURCE_UNAVAILABLE");
    return parsed.data;
}
export const resourceRepository: ResourceRepository = {
    async find(id) {
        return callUpstream(async () => {
        const row = (await pgSelect<Record<string, unknown>>("cs_resources", { filters: [["id", "eq", id]], limit: 1 }))[0];
        return row ? fromRow(row) : null;
        });
    },
    async insert(row) {
        return callUpstream(async () => {
        try {
            const result = await pgInsert("cs_resources", { id: row.resourceId, owner_uid: row.ownerUserId, kind: row.kind,
                storage_key: row.storageKey, bucket_id: row.bucketId, mime_type: row.mediaType, size_bytes: row.sizeBytes,
                width: row.width, height: row.height, checksum_sha256: row.checksum, access: row.access, version: row.version,
                status: row.status, state: row.state, created_at: row.createdAt, updated_at: row.updatedAt });
            if (!result.length) throw new ApiError("UPSTREAM_ERROR");
        } catch (error) {
            if (error instanceof PostgrestError && error.code === "23505") throw new ApiError("CONFLICT");
            throw error;
        }
        });
    },
    async transition(id, version, state, patch) {
        return callUpstream(async () => {
        const result = await pgUpdate<Record<string, unknown>>("cs_resources", [["id", "eq", id], ["version", "eq", version], ["state", "eq", state]], {
            ...(patch.state !== undefined ? { state: patch.state } : {}), ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.version !== undefined ? { version: patch.version } : {}), updated_at: patch.updatedAt ?? new Date().toISOString(),
        });
        return result[0] ? fromRow(result[0]) : null;
        });
    },
};
