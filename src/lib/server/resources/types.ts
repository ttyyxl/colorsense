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
    put(key: string, bytes: Uint8Array, mediaType: ResourceMetadata["mediaType"]): Promise<void>;
    read(key: string): Promise<Uint8Array>;
    remove(key: string): Promise<void>;
    sign(key: string, expiresIn: number): Promise<string>;
}

export const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" } as const;
export function storageKey(id: string, mime: ResourceMetadata["mediaType"]) { return "d-resources/" + id + "/v1" + EXTENSIONS[mime]; }
export function publicMetadata(row: StoredResource): ResourceMetadata {
    // 保留D01精确契约；storageKey及内部状态不作为浏览器DTO附带返回。
    return ResourceMetadataSchema.parse({ resourceId: row.resourceId, ownerUserId: row.ownerUserId,
        kind: row.kind, mediaType: row.mediaType, access: row.access, version: row.version,
        status: row.status, createdAt: row.createdAt });
}
