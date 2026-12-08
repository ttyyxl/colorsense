import type { CommunityMediaStorageAdapter, CommunityMediaAssetMeta } from "../../src/lib/server/member-c/media-storage";
import { createCommunityResourceService, type StoredResource } from "../../src/lib/server/resources";
import { EXTENSIONS } from "../../src/lib/server/resources/types";
import { ApiError } from "../../src/lib/shared/api-types";

/** C维护自己的wrapper与接入开关；本示例不注册、不改变任何C路由。 */
export function exampleMemberCAdapter(service = createCommunityResourceService()): CommunityMediaStorageAdapter {
    const meta = (row: StoredResource): CommunityMediaAssetMeta => ({
        id: row.resourceId,
        ownerUid: row.ownerUserId,
        mimeType: row.mediaType,
        sizeBytes: row.sizeBytes,
        width: row.width,
        height: row.height,
        extension: EXTENSIONS[row.mediaType],
        storageMode: "external",
        createdAt: row.createdAt,
        lifecycleState: row.state,
        resourceStatus: row.status,
    });
    const absent = (error: unknown) => error instanceof ApiError && ["NOT_FOUND", "FORBIDDEN", "RESOURCE_UNAVAILABLE"].includes(error.code);
    return {
        storageMode: "external",
        async putObject({ assetId, ownerUid, payload }) {
            // ownerUid必须取C requireMemberCUser的结果，不得来自上传请求体。
            const row = await service.put({ resourceId: assetId, ownerUid, mimeType: payload.mimeType, bytes: payload.buffer });
            return meta(row);
        },
        async getMetadata(id, options) {
            try {
                const row = await service.getMetadata(id);
                if (!options?.includeInactive && (row.status !== "active" || row.state !== "ready")) {
                    return null;
                }
                return meta(row);
            } catch (error) {
                if (absent(error)) return null;
                throw error;
            }
        },
        async getObject(id) {
            try {
                const loaded = await service.read(id);
                // 仅返回C后端；C原GET代理必须在发送客户端前检查作者/审核/公开/屏蔽规则。
                return { meta: meta(loaded.resource), buffer: Buffer.from(loaded.bytes) };
            } catch (error) { if (absent(error)) return null; throw error; }
        },
        async deleteObject(id) {
            try { await service.remove(id); return true; }
            catch (error) { if (absent(error)) return false; throw error; }
        },
    };
}
