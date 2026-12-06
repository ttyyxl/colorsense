import { z } from "zod";
import type { CommunityPayload } from "./community";

export function validatePublicationImage(file: Pick<File, "size" | "type">): string | null {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) return "请选择JPG、PNG、WebP或GIF图片。";
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) return "图片需大于0且不超过8MiB。";
    return null; // C仍负责真实文件内容、尺寸及净化校验。
}

export const UploadedCommunityImageSchema = z.object({
    id: z.uuid(), url: z.string().regex(/^\/api\/community\/media\/[0-9a-f-]{36}$/i),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
    sizeBytes: z.number().int().positive().max(8 * 1024 * 1024),
    width: z.number().int().positive().max(8000), height: z.number().int().positive().max(8000),
    storageMode: z.enum(["local_dev_only", "external"]),
}).refine(asset => asset.url.split("/").at(-1)?.toLowerCase() === asset.id.toLowerCase());
export type UploadedCommunityImage = z.infer<typeof UploadedCommunityImageSchema>;

/** fetcher在浏览器由现有apiFetch提供CloudBase用户Token，不使用数据库service key。 */
export async function uploadCommunityImage(file: File, fetcher: (url: string, init?: RequestInit) => Promise<Response>): Promise<UploadedCommunityImage> {
    const error = validatePublicationImage(file);
    if (error) throw Error(error);
    const form = new FormData();
    form.append("file", file);
    const response = await fetcher("/api/community/media/upload", { method: "POST", body: form });
    const result = z.object({ success: z.literal(true), asset: UploadedCommunityImageSchema }).safeParse(await response.json().catch(() => null));
    if (!response.ok || !result.success)
        throw Object.assign(Error("社区图片上传失败，未创建投稿。"), { status: response.status });
    return result.data.asset; // 只使用C回传URL，不根据D资源ID或asset.id构造URL。
}

/** C的API契约不变；D同时检查HTTP、success、id，原始错误仅保留安全状态码。 */
export async function postCommunityComposition(payload: CommunityPayload, fetcher: (url: string, init?: RequestInit) => Promise<Response>): Promise<unknown> {
    const response = await fetcher("/api/community/posts", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true || !data.id)
        throw Object.assign(Error("社区未返回有效投稿回执，请核实我的投稿。"), { status: response.ok ? undefined : response.status });
    return data;
}
