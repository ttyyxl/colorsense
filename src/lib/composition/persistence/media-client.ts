import { SavedCompositionSchema } from "./contracts";
import type { MediaSaveInput, MediaStatusInput } from "./media-contracts";

async function authenticatedFetch(input: string, init?: RequestInit) {
    const { apiFetch } = await import("../../client/api");
    return apiFetch(input, init);
}

export class MediaSaveUncertain extends Error {
    constructor() { super("保存结果尚未确认，请回查或重试同一操作；不要重新新建作品。请先核对我的搭配，避免重复保存。"); }
}
function committed(value: unknown, input: MediaStatusInput) {
    const saved = SavedCompositionSchema.parse(value);
    if (saved.snapshot.media?.operationId !== input.operationId || input.compositionId && saved.compositionId !== input.compositionId)
        throw new MediaSaveUncertain();
    return saved;
}
export async function checkMediaSave(input: MediaStatusInput, signal?: AbortSignal, fetcher = authenticatedFetch) {
    const query = new URLSearchParams({ operationId: input.operationId, clientRequestId: input.clientRequestId,
        ...(input.compositionId ? { compositionId: input.compositionId } : {}) });
    const response = await fetcher("/api/compositions/save-with-media?" + query, { cache: "no-store", signal: signal ?? AbortSignal.timeout(15000) });
    const value = await response.json().catch(() => null);
    if (!response.ok || value?.success !== true) throw new MediaSaveUncertain();
    return value.data?.state === "committed" ? committed(value.data.saved, input) : null;
}
export async function saveCompositionImages(input: MediaSaveInput, images: { cover: Blob; preview: Blob }, signal?: AbortSignal, fetcher = authenticatedFetch) {
    const form = new FormData(); form.append("metadata", JSON.stringify(input));
    form.append("cover", images.cover, "cover.png"); form.append("preview", images.preview, "preview.png");
    try {
        const response = await fetcher("/api/compositions/save-with-media", { method: "POST", body: form, signal });
        const result = await response.json().catch(() => null);
        if (response.ok && result?.success === true) return committed(result.data, input);
        // Concurrent identical attempts may return CONFLICT while the winning attempt commits.
        const found = await checkMediaSave({ operationId: input.operationId, clientRequestId: input.clientRequestId, compositionId: input.compositionId }, undefined, fetcher);
        if (found) return found;
        if (result?.error?.code === "CONFLICT") throw Error("作品版本或并发保存冲突，请先回查原操作及服务器作品；请重新打开最新版本后继续。");
        if (["VALIDATION_ERROR", "AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND"].includes(result?.error?.code))
            throw Error(result.error.code === "VALIDATION_ERROR" ? "图片或布局无效，未确认保存。" : "登录或作品权限校验失败，未确认保存。");
        throw new MediaSaveUncertain();
    } catch (error) {
        if (error instanceof MediaSaveUncertain) throw error;
        // Read-only recovery is separate from an aborted upload signal; never auto-resubmit a POST.
        const saved = await checkMediaSave({ operationId: input.operationId, clientRequestId: input.clientRequestId, compositionId: input.compositionId }, undefined, fetcher).catch(() => null);
        if (saved) return saved;
        if (signal?.aborted || error instanceof TypeError) throw new MediaSaveUncertain();
        throw error;
    }
}
