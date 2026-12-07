import { z } from "zod";
import { ApiError, type ApiErrorCode } from "../../shared/api-types";
import { STORAGE_KEY_PATTERN, type PrivateObjectStore } from "./types";

export const CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS = {
    bucketCheck: 15_000,
    put: 120_000,
    read: 30_000,
    remove: 15_000,
    sign: 15_000,
} as const;

export type CloudBaseObjectStoreTimeouts = {
    bucketCheck: number;
    put: number;
    read: number;
    remove: number;
    sign: number;
};

function createTimeoutError(): Error {
    const err = new Error("The operation timed out");
    err.name = "TimeoutError";
    return err;
}

function extractAssetId(key: string): string | undefined {
    const match = /^(?:d-resources|posts)\/([a-f0-9-]{36})\/v[1-9]\d*\.(jpg|png|webp|gif)$/.exec(key);
    return match?.[1];
}

function logStorageTiming(fields: {
    op: "private_bucket" | "put" | "read" | "remove" | "sign";
    bucketId?: string;
    assetId?: string;
    bucketCheckMs?: number;
    objectUploadMs?: number;
    objectReadMs?: number;
    objectDeleteMs?: number;
    signMs?: number;
    sizeBytes?: number;
    httpStatus?: number;
    errorCode?: ApiErrorCode;
}) {
    if (process.env.D01_LOG_LEVEL === "silent") return;
    const payload: Record<string, string | number> = {
        timestamp: new Date().toISOString(),
        event: "cloudbase.storage",
        op: fields.op,
    };
    if (fields.bucketId) payload.bucketId = fields.bucketId;
    if (fields.assetId) payload.assetId = fields.assetId;
    if (typeof fields.bucketCheckMs === "number") payload.bucketCheckMs = Math.round(fields.bucketCheckMs);
    if (typeof fields.objectUploadMs === "number") payload.objectUploadMs = Math.round(fields.objectUploadMs);
    if (typeof fields.objectReadMs === "number") payload.objectReadMs = Math.round(fields.objectReadMs);
    if (typeof fields.objectDeleteMs === "number") payload.objectDeleteMs = Math.round(fields.objectDeleteMs);
    if (typeof fields.signMs === "number") payload.signMs = Math.round(fields.signMs);
    if (typeof fields.sizeBytes === "number") payload.sizeBytes = fields.sizeBytes;
    if (typeof fields.httpStatus === "number") payload.httpStatus = fields.httpStatus;
    if (fields.errorCode) payload.errorCode = fields.errorCode;
    const line = JSON.stringify(payload);
    if (fields.errorCode) {
        console.warn(line);
    } else {
        console.info(line);
    }
}

/** 官方PG Storage HTTP API；不引入浏览器SDK，不创建或改变Bucket。 */
export class CloudBaseObjectStore implements PrivateObjectStore {
    readonly bucketId: string;
    readonly timeouts: CloudBaseObjectStoreTimeouts;
    #origin: string;
    #apiKey: string;
    constructor(
        config: { envId: string; apiKey: string; bucketId: string },
        private readonly request: typeof fetch = fetch,
        timeouts?: Partial<CloudBaseObjectStoreTimeouts>,
    ) {
        if (typeof window !== "undefined") throw new ApiError("FORBIDDEN");
        if (!/^[a-zA-Z0-9_-]+$/.test(config.envId) || !/^[a-zA-Z0-9_-]+$/.test(config.bucketId) || !config.apiKey.trim())
            throw new ApiError("RESOURCE_UNAVAILABLE");
        this.bucketId = config.bucketId;
        this.timeouts = {
            bucketCheck: timeouts?.bucketCheck ?? CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS.bucketCheck,
            put: timeouts?.put ?? CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS.put,
            read: timeouts?.read ?? CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS.read,
            remove: timeouts?.remove ?? CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS.remove,
            sign: timeouts?.sign ?? CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS.sign,
        };
        this.#origin = "https://" + config.envId + ".api.tcloudbasegateway.com";
        this.#apiKey = config.apiKey;
    }
    private async send(
        path: string,
        init: RequestInit = {},
        missingOk = false,
        timeoutMs = this.timeouts.bucketCheck,
        meta?: { httpStatus?: number },
    ): Promise<Response> {
        try {
            const headers = new Headers(init.headers);
            headers.set("Authorization", "Bearer " + this.#apiKey);
            const response = await this.request(this.#origin + "/v1/storages" + path, {
                ...init,
                headers,
                cache: "no-store",
                redirect: "error",
                signal: init.signal ?? AbortSignal.timeout(timeoutMs),
            });
            if (meta) meta.httpStatus = response.status;
            if (!response.ok && !(missingOk && response.status === 404))
                throw new ApiError(response.status === 404 ? "NOT_FOUND" : response.status === 409 ? "CONFLICT" : response.status === 403 ? "FORBIDDEN" : "UPSTREAM_ERROR");
            return response;
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError(error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name) ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR");
        }
    }
    private resolveBucketId(bucketId?: string): string {
        const target = (bucketId ?? this.bucketId).trim();
        if (!/^[a-zA-Z0-9_-]+$/.test(target)) throw new ApiError("RESOURCE_UNAVAILABLE");
        return target;
    }
    private async privateBucket(bucketId?: string): Promise<{ bucketId: string; bucketCheckMs: number; httpStatus?: number }> {
        const targetBucket = this.resolveBucketId(bucketId);
        const started = performance.now();
        const meta: { httpStatus?: number } = {};
        let errorCode: ApiErrorCode | undefined;
        try {
            const response = await this.send("/bucket/" + encodeURIComponent(targetBucket), {}, false, this.timeouts.bucketCheck, meta);
            const parsed = z.object({ id: z.literal(targetBucket), public: z.literal(false) }).safeParse(await response.json().catch(() => null));
            if (!parsed.success) throw new ApiError("RESOURCE_UNAVAILABLE");
            return { bucketId: targetBucket, bucketCheckMs: performance.now() - started, httpStatus: meta.httpStatus };
        } catch (error) {
            const mapped = error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
                ? new ApiError("RESOURCE_UNAVAILABLE")
                : error;
            errorCode = mapped instanceof ApiError ? mapped.code : "UPSTREAM_ERROR";
            logStorageTiming({
                op: "private_bucket",
                bucketId: targetBucket,
                bucketCheckMs: performance.now() - started,
                httpStatus: meta.httpStatus,
                errorCode,
            });
            throw mapped;
        }
    }
    private path(key: string, bucketId?: string) {
        if (!STORAGE_KEY_PATTERN.test(key)) throw new ApiError("VALIDATION_ERROR");
        const targetBucket = this.resolveBucketId(bucketId);
        return "/object/" + encodeURIComponent(targetBucket) + "/" + key.split("/").map(encodeURIComponent).join("/");
    }
    async put(key: string, bytes: Uint8Array, mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif", bucketId?: string) {
        const assetId = extractAssetId(key);
        const { bucketId: targetBucket, bucketCheckMs } = await this.privateBucket(bucketId);
        const started = performance.now();
        const meta: { httpStatus?: number } = {};
        let errorCode: ApiErrorCode | undefined;
        try {
            const response = await this.send(
                this.path(key, targetBucket),
                { method: "POST", headers: { "Content-Type": mediaType, "x-upsert": "false", "Cache-Control": "no-store" }, body: Buffer.from(bytes) },
                false,
                this.timeouts.put,
                meta,
            );
            const result = z.object({ Id: z.string().min(1), Key: z.literal(targetBucket + "/" + key) }).safeParse(await response.json().catch(() => null));
            if (!result.success) throw new ApiError("UPSTREAM_ERROR");
        } catch (error) {
            errorCode = error instanceof ApiError ? error.code : "UPSTREAM_ERROR";
            throw error;
        } finally {
            logStorageTiming({
                op: "put",
                bucketId: targetBucket,
                assetId,
                bucketCheckMs,
                objectUploadMs: performance.now() - started,
                sizeBytes: bytes.length,
                httpStatus: meta.httpStatus,
                errorCode,
            });
        }
    }
    async read(key: string, bucketId?: string) {
        const assetId = extractAssetId(key);
        const { bucketId: targetBucket, bucketCheckMs } = await this.privateBucket(bucketId);
        const started = performance.now();
        const meta: { httpStatus?: number } = {};
        let errorCode: ApiErrorCode | undefined;
        let size = 0;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(createTimeoutError()), this.timeouts.read);
        try {
            const response = await this.send(this.path(key, targetBucket), { signal: controller.signal }, false, this.timeouts.read, meta);
            const reader = response.body?.getReader();
            if (!reader) throw new ApiError("UPSTREAM_ERROR");
            const chunks: Uint8Array[] = [];
            const readNext = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
                if (controller.signal.aborted) {
                    return Promise.reject(createTimeoutError());
                }
                return new Promise((resolve, reject) => {
                    const onAbort = () => {
                        reader.cancel().catch(() => {});
                        reject(createTimeoutError());
                    };
                    controller.signal.addEventListener("abort", onAbort, { once: true });
                    reader.read().then(
                        (res) => {
                            controller.signal.removeEventListener("abort", onAbort);
                            resolve(res);
                        },
                        (err) => {
                            controller.signal.removeEventListener("abort", onAbort);
                            reject(err);
                        },
                    );
                });
            };
            for (;;) {
                const { done, value } = await readNext();
                if (done) break;
                size += value.length;
                if (size > 8 * 1024 * 1024) { await reader.cancel(); throw new ApiError("RESOURCE_UNAVAILABLE"); }
                chunks.push(value);
            }
            return new Uint8Array(Buffer.concat(chunks));
        } catch (error) {
            const mapped = error instanceof ApiError
                ? error
                : new ApiError(error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name) ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR");
            errorCode = mapped.code;
            throw mapped;
        } finally {
            clearTimeout(timer);
            logStorageTiming({
                op: "read",
                bucketId: targetBucket,
                assetId,
                bucketCheckMs,
                objectReadMs: performance.now() - started,
                sizeBytes: size,
                httpStatus: meta.httpStatus,
                errorCode,
            });
        }
    }
    async remove(key: string, bucketId?: string) {
        const assetId = extractAssetId(key);
        const { bucketId: targetBucket, bucketCheckMs } = await this.privateBucket(bucketId);
        const started = performance.now();
        const meta: { httpStatus?: number } = {};
        let errorCode: ApiErrorCode | undefined;
        try {
            await this.send(this.path(key, targetBucket), { method: "DELETE" }, true, this.timeouts.remove, meta);
        } catch (error) {
            errorCode = error instanceof ApiError ? error.code : "UPSTREAM_ERROR";
            throw error;
        } finally {
            logStorageTiming({
                op: "remove",
                bucketId: targetBucket,
                assetId,
                bucketCheckMs,
                objectDeleteMs: performance.now() - started,
                httpStatus: meta.httpStatus,
                errorCode,
            });
        }
    }
    async sign(key: string, expiresIn: number, bucketId?: string) {
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 300) throw new ApiError("VALIDATION_ERROR");
        const assetId = extractAssetId(key);
        const { bucketId: targetBucket, bucketCheckMs } = await this.privateBucket(bucketId);
        const started = performance.now();
        const meta: { httpStatus?: number } = {};
        let errorCode: ApiErrorCode | undefined;
        try {
            const path = this.path(key, targetBucket).replace("/object/", "/object/sign/");
            const response = await this.send(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn }) }, false, this.timeouts.sign, meta);
            const data = z.object({ signedURL: z.string().optional(), fullSignedURL: z.string().optional() }).safeParse(await response.json().catch(() => null));
            if (!data.success) throw new ApiError("UPSTREAM_ERROR");
            const raw = data.data.fullSignedURL ?? data.data.signedURL;
            if (!raw) throw new ApiError("UPSTREAM_ERROR");
            let url: URL;
            try { url = new URL(raw.startsWith("/object/") ? "/v1/storages" + raw : raw, this.#origin + "/v1/storages/"); }
            catch { throw new ApiError("UPSTREAM_ERROR"); }
            if (url.origin !== this.#origin || url.pathname !== "/v1/storages" + path || !url.searchParams.has("token")) throw new ApiError("UPSTREAM_ERROR");
            return url.href; // 仅运行期返回；不进入资源元数据或帖子。
        } catch (error) {
            errorCode = error instanceof ApiError ? error.code : "UPSTREAM_ERROR";
            throw error;
        } finally {
            logStorageTiming({
                op: "sign",
                bucketId: targetBucket,
                assetId,
                bucketCheckMs,
                signMs: performance.now() - started,
                httpStatus: meta.httpStatus,
                errorCode,
            });
        }
    }
}
