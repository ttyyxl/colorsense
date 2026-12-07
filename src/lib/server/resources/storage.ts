import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { ApiError, type ApiErrorCode } from "../../shared/api-types";
import { assertResourceOwner } from "../../shared/ownership";
import { ResourceKindSchema, ResourceReferenceSchema, assertResourceAccess, type ResourceAccessContext, type ResourceUser,
    type StorageAdapter, type StorageWriteInput, type StorageWriteResult, type StorageReadResult } from "../../shared/resources";
import { communityStorageKey, isValidResourceStorageKey, publicMetadata, storageKey, StoredResourceSchema, type StoredResource, type ResourceRepository, type PrivateObjectStore } from "./types";

const checksum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const idSchema = z.uuid();

function logResourceStageTiming(fields: {
    op: "putWithId";
    assetId: string;
    kind: string;
    sizeBytes?: number;
    width?: number;
    height?: number;
    imageValidateMs?: number;
    dbInsertMs?: number;
    objectPutMs?: number;
    dbTransitionMs?: number;
    dbVerifyMs?: number;
    totalMs: number;
    errorCode?: ApiErrorCode;
}) {
    if (process.env.D01_LOG_LEVEL === "silent") return;
    const payload: Record<string, string | number> = {
        timestamp: new Date().toISOString(),
        event: "resources.storage",
        op: fields.op,
        assetId: fields.assetId,
        kind: fields.kind,
        totalMs: Math.round(fields.totalMs),
    };
    if (typeof fields.sizeBytes === "number") payload.sizeBytes = fields.sizeBytes;
    if (typeof fields.width === "number") payload.width = fields.width;
    if (typeof fields.height === "number") payload.height = fields.height;
    if (typeof fields.imageValidateMs === "number") payload.imageValidateMs = Math.round(fields.imageValidateMs);
    if (typeof fields.dbInsertMs === "number") payload.dbInsertMs = Math.round(fields.dbInsertMs);
    if (typeof fields.objectPutMs === "number") payload.objectPutMs = Math.round(fields.objectPutMs);
    if (typeof fields.dbTransitionMs === "number") payload.dbTransitionMs = Math.round(fields.dbTransitionMs);
    if (typeof fields.dbVerifyMs === "number") payload.dbVerifyMs = Math.round(fields.dbVerifyMs);
    if (fields.errorCode) payload.errorCode = fields.errorCode;
    const line = JSON.stringify(payload);
    if (fields.errorCode) {
        console.warn(line);
    } else {
        console.info(line);
    }
}

/** 无内存/磁盘回退；真实字节和业务元数据分别写入CloudBase Storage与PG。 */
export class PersistentStorageAdapter implements StorageAdapter {
    readonly mode = "real" as const;
    private readonly communityBucketId?: string;
    private readonly allowedReadBucketIds: ReadonlySet<string>;
    constructor(
        private readonly repo: ResourceRepository,
        private readonly objects: PrivateObjectStore,
        options?: { communityBucketId?: string; allowedReadBucketIds?: readonly string[] },
    ) {
        if (typeof window !== "undefined") throw new ApiError("FORBIDDEN");
        this.communityBucketId = options?.communityBucketId?.trim() || undefined;
        const allowed = new Set<string>([this.objects.bucketId]);
        if (this.communityBucketId) allowed.add(this.communityBucketId);
        for (const id of options?.allowedReadBucketIds ?? []) {
            const trimmed = id.trim();
            if (trimmed) allowed.add(trimmed);
        }
        this.allowedReadBucketIds = allowed;
    }
    private async find(id: string): Promise<StoredResource> {
        if (!idSchema.safeParse(id).success) throw new ApiError("VALIDATION_ERROR");
        const raw = await this.repo.find(id);
        if (!raw) throw new ApiError("NOT_FOUND");
        const row = StoredResourceSchema.parse(raw);
        const bucketAllowed = row.kind === "community_image"
            ? this.allowedReadBucketIds.has(row.bucketId)
            : row.bucketId === this.objects.bucketId;
        if (row.resourceId !== id || !bucketAllowed || !isValidResourceStorageKey(row, { communityBucketId: this.communityBucketId }))
            throw new ApiError("RESOURCE_UNAVAILABLE");
        return row;
    }
    private async image(input: StorageWriteInput) {
        if (!ResourceKindSchema.safeParse(input.kind).success || !(input.bytes instanceof Uint8Array)
            || input.bytes.length === 0 || input.bytes.length > 8 * 1024 * 1024)
            throw new ApiError("VALIDATION_ERROR");
        try {
            const image = sharp(input.bytes, { limitInputPixels: 40_000_000 });
            const data = await image.metadata();
            const types: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
            if (!data.format || types[data.format] !== input.mediaType || !data.width || !data.height
                || data.width > 8000 || data.height > 8000 || data.width * data.height > 40_000_000)
                throw new ApiError("VALIDATION_ERROR");
            await image.stats(); // 完整解码首帧验证；保持输入原始字节，不接管A/C图像处理。
            return { width: data.width, height: data.height };
        } catch { throw new ApiError("VALIDATION_ERROR"); }
    }
    async put(input: StorageWriteInput, context: ResourceAccessContext): Promise<StorageWriteResult> {
        return this.putWithId(randomUUID(), input, context);
    }
    /** C可传服务端生成的assetId，避免新增一套C媒体ID映射；不接受前端owner或storageKey。 */
    async putWithId(id: string, input: StorageWriteInput, context: ResourceAccessContext): Promise<StorageWriteResult> {
        const totalStarted = performance.now();
        let imageValidateMs: number | undefined;
        let dbInsertMs: number | undefined;
        let objectPutMs: number | undefined;
        let dbTransitionMs: number | undefined;
        let dbVerifyMs: number | undefined;
        let dimensions: { width: number; height: number } | undefined;
        let sizeBytes: number | undefined;
        let errorCode: ApiErrorCode | undefined;
        try {
            if (!context.user?.uid.trim()) throw new ApiError("AUTH_REQUIRED");
            if (!idSchema.safeParse(id).success) throw new ApiError("VALIDATION_ERROR");
            const bytes = input.bytes instanceof Uint8Array ? input.bytes.slice() : input.bytes;
            sizeBytes = bytes.length;
            const validateStarted = performance.now();
            dimensions = await this.image({ ...input, bytes });
            imageValidateMs = performance.now() - validateStarted;
            const targetBucketId = input.kind === "community_image"
                ? (this.communityBucketId ?? this.objects.bucketId)
                : this.objects.bucketId;
            if (input.kind !== "community_image" && (targetBucketId === this.communityBucketId || targetBucketId === "colorsense-community")) {
                throw new ApiError("FORBIDDEN");
            }
            if (input.kind === "community_image" && targetBucketId === "colorsense-private") {
                throw new ApiError("FORBIDDEN");
            }
            const targetStorageKey = input.kind === "community_image"
                ? communityStorageKey(id, input.mediaType, 1)
                : storageKey(id, input.mediaType);
            const now = new Date().toISOString();
            const parsed = StoredResourceSchema.safeParse({ resourceId: id, ownerUserId: context.user.uid, ownerUid: context.user.uid,
                kind: input.kind, mediaType: input.mediaType, mimeType: input.mediaType, access: input.access ?? "private",
                version: 1, status: "active", state: "uploading", createdAt: now, updatedAt: now,
                bucketId: targetBucketId, storageKey: targetStorageKey, sizeBytes: bytes.length, checksum: checksum(bytes), ...dimensions });
            if (!parsed.success) throw new ApiError("VALIDATION_ERROR");
            const row = parsed.data;
            if (row.access !== "private" && (!context.policy || await context.policy(publicMetadata(row), context.user, "community_publish") !== true))
                throw new ApiError("FORBIDDEN");
            const existing = await this.repo.find(id);
            if (existing) {
                const old = await this.find(id);
                assertResourceOwner(context.user, old.ownerUserId);
                if (old.state !== "ready" || old.status !== "active" || old.checksum !== row.checksum || old.kind !== row.kind || old.mediaType !== row.mediaType || old.access !== row.access)
                    throw new ApiError("CONFLICT");
                await this.bytes(old);
                return { mode: "real", persisted: true, resource: publicMetadata(old) };
            }
            // 先保留对象键再上传：崩溃/超时仍能按id找到待核实对象，不能假报成功。
            const insertStarted = performance.now();
            await this.repo.insert(row);
            dbInsertMs = performance.now() - insertStarted;
            try {
                const putStarted = performance.now();
                await this.objects.put(row.storageKey, bytes, row.mediaType, row.bucketId);
                objectPutMs = performance.now() - putStarted;
                const transitionStarted = performance.now();
                const ready = await this.repo.transition(id, 1, "uploading", { state: "ready" });
                dbTransitionMs = performance.now() - transitionStarted;
                if (!ready) throw new ApiError("CONFLICT");
                const verifyStarted = performance.now();
                const current = await this.find(id);
                dbVerifyMs = performance.now() - verifyStarted;
                if (current.state !== "ready" || current.status !== "active" || current.version !== 1) throw new ApiError("RESOURCE_UNAVAILABLE");
                return { mode: "real", persisted: true, resource: publicMetadata(current) };
            } catch (error) {
                if (objectPutMs === undefined) objectPutMs = performance.now() - insertStarted - (dbInsertMs ?? 0);
                // 未知写入结果不自动重试/换键；保留记录，供所有者/后台再次清理。
                await this.repo.transition(id, 1, "uploading", { state: "failed" }).catch(() => null);
                throw error;
            }
        } catch (error) {
            errorCode = error instanceof ApiError ? error.code : "UPSTREAM_ERROR";
            throw error;
        } finally {
            logResourceStageTiming({
                op: "putWithId",
                assetId: id,
                kind: String(input.kind),
                sizeBytes,
                width: dimensions?.width,
                height: dimensions?.height,
                imageValidateMs,
                dbInsertMs,
                objectPutMs,
                dbTransitionMs,
                dbVerifyMs,
                totalMs: performance.now() - totalStarted,
                errorCode,
            });
        }
    }
    /** 内部元数据仅返回给已验证的所有者，含失败/删除状态以便清理。 */
    async getMetadata(id: string, user: ResourceUser): Promise<StoredResource> {
        const row = await this.find(id);
        assertResourceOwner(user, row.ownerUserId);
        return row;
    }
    private async readable(reference: { resourceId: string; version: number }, context: ResourceAccessContext) {
        if (!ResourceReferenceSchema.safeParse({ resourceId: reference?.resourceId, version: reference?.version }).success) throw new ApiError("VALIDATION_ERROR");
        const row = await this.find(reference.resourceId);
        await assertResourceAccess(publicMetadata(row), context);
        const current = await this.find(row.resourceId);
        if (current.status !== "active" || current.state !== "ready") throw new ApiError("RESOURCE_UNAVAILABLE");
        if (reference.version !== current.version) throw new ApiError("CONFLICT");
        if (JSON.stringify(publicMetadata(row)) !== JSON.stringify(publicMetadata(current))) throw new ApiError("RESOURCE_UNAVAILABLE");
        return current;
    }
    private async bytes(row: StoredResource) {
        const bytes = await this.objects.read(row.storageKey, row.bucketId);
        if (bytes.length !== row.sizeBytes || checksum(bytes) !== row.checksum) throw new ApiError("RESOURCE_UNAVAILABLE");
        const current = await this.find(row.resourceId);
        if (current.status !== "active" || current.state !== "ready" || current.version !== row.version
            || JSON.stringify(publicMetadata(current)) !== JSON.stringify(publicMetadata(row)))
            throw new ApiError("RESOURCE_UNAVAILABLE");
        return bytes;
    }
    async read(reference: { resourceId: string; version: number }, context: ResourceAccessContext): Promise<StorageReadResult> {
        const row = await this.readable(reference, context);
        return { mode: "real", resource: publicMetadata(row), bytes: await this.bytes(row) };
    }
    async createSignedUrl(reference: { resourceId: string; version: number }, context: ResourceAccessContext, expiresIn = 60) {
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 300) throw new ApiError("VALIDATION_ERROR");
        const row = await this.readable(reference, context);
        const url = await this.objects.sign(row.storageKey, expiresIn, row.bucketId);
        await this.readable(reference, context); // 签名期间发生撤权/删除时不返回URL。
        return { url, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() };
    }
    async remove(reference: { resourceId: string; version: number }, user: ResourceUser): Promise<void> {
        if (!ResourceReferenceSchema.safeParse({ resourceId: reference?.resourceId, version: reference?.version }).success) throw new ApiError("VALIDATION_ERROR");
        let row = await this.find(reference.resourceId);
        assertResourceOwner(user, row.ownerUserId);
        if (!["deleting", "deleted"].includes(row.state)) {
            if (row.version !== reference.version) throw new ApiError("CONFLICT");
            // 30秒上传等待边界之后仍留5分钟隔离期；崩溃遗留可由所有者/维护者清理。
            if (row.state === "uploading" && Date.now() - Date.parse(row.updatedAt) < 300000) throw new ApiError("CONFLICT");
            const next = await this.repo.transition(row.resourceId, row.version, row.state, { state: "deleting", status: "deleted", version: row.version + 1 });
            if (!next) throw new ApiError("CONFLICT");
            row = next;
        }
        await this.objects.remove(row.storageKey, row.bucketId); // 重复删除也再次清理，兼容超时后延迟落地的对象。
        if (row.state !== "deleted" && !await this.repo.transition(row.resourceId, row.version, "deleting", { state: "deleted" }))
            throw new ApiError("CONFLICT");
    }
    /** 仅供C受信服务端媒体代理：不是终端用户读取接口，C发送响应前必须完成自己的授权。 */
    async inspectCommunity(id: string) {
        const row = await this.find(id);
        if (row.kind !== "community_image") throw new ApiError("FORBIDDEN");
        return row;
    }
    async readCommunityForProxy(id: string) {
        const row = await this.inspectCommunity(id);
        if (row.status !== "active" || row.state !== "ready") throw new ApiError("RESOURCE_UNAVAILABLE");
        return { resource: row, bytes: await this.bytes(row) };
    }
}
