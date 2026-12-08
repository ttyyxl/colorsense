import { ApiError } from "../../shared/api-types";
import { CloudBaseObjectStore } from "./cloudbase";
import { resourceRepository } from "./repository";
import { PersistentStorageAdapter } from "./storage";
import type { ResourceMetadata } from "../../shared/resources";

export { PersistentStorageAdapter } from "./storage";
export type { StoredResource } from "./types";

/** 服务端入口：配置和迁移未确认时失败，不回退到Mock/本地磁盘。 */
export function createResourceService() {
    if (typeof window !== "undefined") throw new ApiError("FORBIDDEN");
    const envId = process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID?.trim(), apiKey = process.env.CLOUDBASE_APIKEY?.trim(), bucketId = process.env.CLOUDBASE_STORAGE_BUCKET?.trim();
    if (process.env.RESOURCES_DB_READY !== "true" || !envId || !apiKey || !bucketId) throw new ApiError("RESOURCE_UNAVAILABLE");
    return new PersistentStorageAdapter(resourceRepository, new CloudBaseObjectStore({ envId, apiKey, bucketId }));
}

function createDefaultCommunityStorageAdapter() {
    if (typeof window !== "undefined") throw new ApiError("FORBIDDEN");
    const envId = process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID?.trim();
    const apiKey = process.env.CLOUDBASE_APIKEY?.trim();
    const communityBucketId = process.env.CLOUDBASE_COMMUNITY_STORAGE_BUCKET?.trim();
    const legacyBucketId = process.env.CLOUDBASE_STORAGE_BUCKET?.trim();
    if (process.env.RESOURCES_DB_READY !== "true" || !envId || !apiKey || !communityBucketId) {
        throw new ApiError("RESOURCE_UNAVAILABLE");
    }
    return new PersistentStorageAdapter(
        resourceRepository,
        new CloudBaseObjectStore({ envId, apiKey, bucketId: communityBucketId }),
        {
            communityBucketId,
            allowedReadBucketIds: legacyBucketId ? [communityBucketId, legacyBucketId] : [communityBucketId],
        },
    );
}

/** C的受信后端能力入口，固定community_image范围；新上传写入社区独立Bucket，历史读取按记录bucket_id路由。 */
export function createCommunityResourceService(service = createDefaultCommunityStorageAdapter()) {
    return {
        async put(input: { resourceId: string; ownerUid: string; bytes: Uint8Array; mimeType: ResourceMetadata["mediaType"] }) {
            await service.putWithId(input.resourceId, { kind: "community_image", mediaType: input.mimeType, bytes: input.bytes }, { user: { uid: input.ownerUid }, purpose: "view" });
            return service.getMetadata(input.resourceId, { uid: input.ownerUid });
        },
        getMetadata: (id: string) => service.inspectCommunity(id),
        read: (id: string) => service.readCommunityForProxy(id),
        async remove(id: string) {
            const row = await service.inspectCommunity(id);
            // 这是C已授权清理的内部能力，owner取自持久元数据，不能把客户端uid代入。
            await service.remove({ resourceId: id, version: row.version }, { uid: row.ownerUserId });
        },
    };
}
