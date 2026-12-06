"use client";
import { apiFetch } from "@/lib/client/api";
import { SavedCompositionSchema, type SavedComposition } from "./contracts";
import { fetchPostDetail, fetchMyPosts } from "../../client/member-c";
import { submitCommunityAfterConfirmation, refreshCommunityPublication, type CommunityPreparation, type PublicationAttempt } from "./community";
import { uploadCommunityImage, postCommunityComposition } from "./community-upload";
export async function compositionRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    let response: Response;
    try {
        response = await apiFetch('/api/compositions' + path, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    }
    catch {
        throw Error("网络异常，保存结果未知。请重试同一请求或刷新列表核实，不要重复新建。");
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
        const code = payload?.error?.code;
        throw Error(code === "CONFLICT" ? "版本或重复请求内容冲突。请刷新我的搭配核实后重新打开，避免覆盖其他修改。" : code === "AUTH_REQUIRED" ? "登录已失效，请重新登录。" : code === "FORBIDDEN" ? "无权使用这些素材或资源，待资源维护成员确认。" : code === "NOT_FOUND" ? "作品不存在、已删除或无权访问。" : code === "RESOURCE_UNAVAILABLE" ? "作品结构版本或资源已失效。" : code === "VALIDATION_ERROR" ? "名称或画布数据无效，请检查。" : "数据库服务暂不可用；请确认D04迁移和服务端配置已完成。未标记保存成功。");
    }
    return payload.data as T;
}
export async function getSaved(id: string): Promise<SavedComposition> { return SavedCompositionSchema.parse(await compositionRequest('/' + id)); }

/** 与私人保存独立：确认后先由D服务端校验，再上传成品图并调用C正式投稿接口。 */
export function submitSavedComposition(saved: SavedComposition, input: unknown, image: File | null, attempt: PublicationAttempt) {
    return submitCommunityAfterConfirmation(saved, input, image, attempt, {
        prepare: value => compositionRequest<CommunityPreparation>('/' + saved.compositionId + '/community-payload', 'POST', value),
        upload: file => uploadCommunityImage(file, apiFetch),
        send: payload => postCommunityComposition(payload, apiFetch),
    });
}

export function refreshSavedCompositionPublication(saved: SavedComposition, postId?: string) {
    return refreshCommunityPublication(saved, postId, { get: fetchPostDetail, list: fetchMyPosts });
}
