import { z } from "zod";
import { ResourceMetadataSchema, type ResourceMetadata } from "../../shared/resources";

export const StoredResourceSchema = ResourceMetadataSchema.extend({
    resourceId: z.uuid(), ownerUid: z.string().min(1),
    storageKey: z.string().min(1), bucketId: z.string().min(1),
    mimeType: ResourceMetadataSchema.shape.mediaType,
    sizeBytes: z.number().int().positive().max(8 * 1024 * 1024),
    width: z.number().int().positive().max(8000), height: z.number().int().positive().max(8000),
    checksum: z.string().regex(/^[a-f0-9]{64}$/),
    state: z.enum(["uploading", "ready", "failed", "deleting", "deleted"]),
    updatedAt: z.iso.datetime(),
}).refine(row => row.ownerUid === row.ownerUserId && row.mimeType === row.mediaType);
export type StoredResource = z.infer<typeof StoredResourceSchema>;

export interface ResourceRepository {
    find(id: string): Promise<StoredResource | null>;
    insert(resource: StoredResource): Promise<void>;
    transition(id: string, version: number, state: StoredResource["state"], patch: Partial<Pick<StoredResource, "state" | "status" | "version" | "updatedAt">>): Promise<StoredResource | null>;
}

export interface PrivateObjectStore {
    readonly bucketId: string;
    put(key: string, bytes: Uint8Array, mediaType: ResourceMetadata["mediaType"], bucketId?: string): Promise<void>;
    read(key: string, bucketId?: string): Promise<Uint8Array>;
    remove(key: string, bucketId?: string): Promise<void>;
    sign(key: string, expiresIn: number, bucketId?: string): Promise<string>;
}

export const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" } as const;
export const STORAGE_KEY_PATTERN = /^(?:d-resources\/[a-f0-9-]{36}\/v1|posts\/[a-f0-9-]{36}\/v[1-9]\d*)\.(jpg|png|webp|gif)$/;
export function storageKey(id: string, mime: ResourceMetadata["mediaType"]) { return "d-resources/" + id + "/v1" + EXTENSIONS[mime]; }
export function communityStorageKey(id: string, mime: ResourceMetadata["mediaType"], version = 1) {
    return "posts/" + id + "/v" + String(version) + EXTENSIONS[mime];
}
export function isValidResourceStorageKey(
    row: Pick<StoredResource, "resourceId" | "mediaType" | "kind" | "storageKey" | "bucketId">,
    options?: { communityBucketId?: string },
): boolean {
    const isCommunityBucket = row.bucketId === "colorsense-community"
        || Boolean(options?.communityBucketId && row.bucketId === options.communityBucketId);
    if (isCommunityBucket) {
        if (row.kind !== "community_image") return false;
        const match = /^posts\/([a-f0-9-]{36})\/v([1-9]\d*)(\.[a-z]+)$/.exec(row.storageKey);
        return Boolean(match && match[1] === row.resourceId && match[3] === EXTENSIONS[row.mediaType]);
    }
    if (row.bucketId === "colorsense-private") {
        return row.storageKey === storageKey(row.resourceId, row.mediaType);
    }
    if (row.storageKey === storageKey(row.resourceId, row.mediaType)) return true;
    if (row.kind !== "community_image") return false;
    const match = /^posts\/([a-f0-9-]{36})\/v([1-9]\d*)(\.[a-z]+)$/.exec(row.storageKey);
    return Boolean(match && match[1] === row.resourceId && match[3] === EXTENSIONS[row.mediaType]);
}
export function publicMetadata(row: StoredResource): ResourceMetadata {
    // 保留D01精确契约；storageKey及内部状态不作为浏览器DTO附带返回。
    return ResourceMetadataSchema.parse({ resourceId: row.resourceId, ownerUserId: row.ownerUserId,
        kind: row.kind, mediaType: row.mediaType, access: row.access, version: row.version,
        status: row.status, createdAt: row.createdAt });
}
