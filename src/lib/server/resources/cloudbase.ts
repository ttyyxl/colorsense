import { z } from "zod";
import { ApiError } from "../../shared/api-types";
import type { PrivateObjectStore } from "./types";

/** 官方PG Storage HTTP API；不引入浏览器SDK，不创建或改变Bucket。 */
export class CloudBaseObjectStore implements PrivateObjectStore {
    readonly bucketId: string;
    #origin: string;
    #apiKey: string;
    constructor(config: { envId: string; apiKey: string; bucketId: string }, private readonly request: typeof fetch = fetch) {
        if (typeof window !== "undefined") throw new ApiError("FORBIDDEN");
        if (!/^[a-zA-Z0-9_-]+$/.test(config.envId) || !/^[a-zA-Z0-9_-]+$/.test(config.bucketId) || !config.apiKey.trim())
            throw new ApiError("RESOURCE_UNAVAILABLE");
        this.bucketId = config.bucketId;
        this.#origin = "https://" + config.envId + ".api.tcloudbasegateway.com";
        this.#apiKey = config.apiKey;
    }
    private async send(path: string, init: RequestInit = {}, missingOk = false): Promise<Response> {
        try {
            const headers = new Headers(init.headers);
            headers.set("Authorization", "Bearer " + this.#apiKey);
            const response = await this.request(this.#origin + "/v1/storages" + path, {
                ...init, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
            });
            if (!response.ok && !(missingOk && response.status === 404))
                throw new ApiError(response.status === 404 ? "NOT_FOUND" : response.status === 409 ? "CONFLICT" : response.status === 403 ? "FORBIDDEN" : "UPSTREAM_ERROR");
            return response;
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError(error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name) ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR");
        }
    }
    private async privateBucket() {
        const response = await this.send("/bucket/" + encodeURIComponent(this.bucketId));
        const parsed = z.object({ id: z.literal(this.bucketId), public: z.literal(false) }).safeParse(await response.json().catch(() => null));
        if (!parsed.success) throw new ApiError("RESOURCE_UNAVAILABLE");
    }
    private path(key: string) {
        if (!/^d-resources\/[a-f0-9-]{36}\/v1\.(jpg|png|webp|gif)$/.test(key)) throw new ApiError("VALIDATION_ERROR");
        return "/object/" + encodeURIComponent(this.bucketId) + "/" + key.split("/").map(encodeURIComponent).join("/");
    }
    async put(key: string, bytes: Uint8Array, mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif") {
        await this.privateBucket();
        const response = await this.send(this.path(key), { method: "POST", headers: { "Content-Type": mediaType, "x-upsert": "false", "Cache-Control": "no-store" }, body: Buffer.from(bytes) });
        const result = z.object({ Id: z.string().min(1), Key: z.literal(this.bucketId + "/" + key) }).safeParse(await response.json().catch(() => null));
        if (!result.success) throw new ApiError("UPSTREAM_ERROR");
    }
    async read(key: string) {
        await this.privateBucket();
        const response = await this.send(this.path(key));
        const reader = response.body?.getReader();
        if (!reader) throw new ApiError("UPSTREAM_ERROR");
        const chunks: Uint8Array[] = []; let size = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read(); if (done) break;
                size += value.length;
                if (size > 8 * 1024 * 1024) { await reader.cancel(); throw new ApiError("RESOURCE_UNAVAILABLE"); }
                chunks.push(value);
            }
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError(error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name) ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR");
        }
        return new Uint8Array(Buffer.concat(chunks));
    }
    async remove(key: string) {
        await this.privateBucket();
        await this.send(this.path(key), { method: "DELETE" }, true);
    }
    async sign(key: string, expiresIn: number) {
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 300) throw new ApiError("VALIDATION_ERROR");
        await this.privateBucket();
        const path = this.path(key).replace("/object/", "/object/sign/");
        const response = await this.send(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn }) });
        const data = z.object({ signedURL: z.string().optional(), fullSignedURL: z.string().optional() }).safeParse(await response.json().catch(() => null));
        if (!data.success) throw new ApiError("UPSTREAM_ERROR");
        const raw = data.data.fullSignedURL ?? data.data.signedURL;
        if (!raw) throw new ApiError("UPSTREAM_ERROR");
        let url: URL;
        try { url = new URL(raw.startsWith("/object/") ? "/v1/storages" + raw : raw, this.#origin + "/v1/storages/"); }
        catch { throw new ApiError("UPSTREAM_ERROR"); }
        if (url.origin !== this.#origin || url.pathname !== "/v1/storages" + path || !url.searchParams.has("token")) throw new ApiError("UPSTREAM_ERROR");
        return url.href; // 仅运行期返回；不进入资源元数据或帖子。
    }
}
