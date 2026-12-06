import { z } from "zod";
import type { submitCommunityPost } from "../../client/member-c";
import type { PostStatus } from "../../member-c/types";
import type { SavedComposition } from "./contracts";
import { validatePublicationImage, UploadedCommunityImageSchema, type UploadedCommunityImage } from "./community-upload";

// 作者、来源、图片URL和审核状态都不能由前端投稿表单指定。
export const CommunitySubmissionSchema = z.strictObject({
    compositionVersion: z.number().int().positive(),
    caption: z.string().trim().min(1).max(5000),
    tags: z.array(z.string().trim().min(1).max(24)).max(10),
    userConfirmed: z.boolean(),
    idempotencyKey: z.string().trim().min(8).max(128),
});
export type CommunitySubmission = z.infer<typeof CommunitySubmissionSchema>;
export type CommunityPayload = Parameters<typeof submitCommunityPost>[0];
/** 同一私人作品版本在刷新/多窗口后仍使用同一键，避免未知结果后重复发帖。 */
export function compositionPublicationKey(saved: SavedComposition): string {
    return "D:" + saved.compositionId + ":v" + saved.revision;
}
export type CommunityPreparation =
    | { readiness: "pending_integration"; message: string }
    | { readiness: "upload_required"; payload: CommunityPayload };

export interface PublicationAttempt {
    image?: File;
    asset?: UploadedCommunityImage;
    payload?: CommunityPayload;
    sent?: boolean;
}

export const COMMUNITY_STATUS_LABELS: Record<PostStatus, string> = {
    pending_review: "待审核", published: "已公开", rejected: "审核未通过",
    hidden: "已隐藏", removed: "已下架", deleted: "已删除",
};
export type CommunitySubmissionResult =
    | { state: "pending_integration"; message: string }
    | { state: "failed"; message: string; outcomeUnknown: boolean }
    | { state: "submitted"; postId: string; status: PostStatus; label: string; deduplicated?: boolean };

const postSchema = z.object({
        id: z.uuid(), author: z.object({ uid: z.string().min(1) }),
        sourceType: z.literal("canvas_snapshot"), sourceId: z.string(), sourceVersion: z.string(),
        status: z.enum(["pending_review", "published", "rejected", "hidden", "removed", "deleted"]),
});
const receiptSchema = z.object({
    success: z.literal(true), id: z.uuid(), deduplicated: z.boolean(), post: postSchema,
});

export function communityPostResult(saved: SavedComposition, value: unknown): CommunitySubmissionResult {
    const parsed = postSchema.safeParse(value);
    if (!parsed.success || parsed.data.author.uid !== saved.ownerUserId
        || parsed.data.sourceId !== saved.compositionId || parsed.data.sourceVersion !== String(saved.revision))
        return { state: "failed", message: "无法核实该版本的投稿状态，请查看社区“我的投稿”。", outcomeUnknown: true };
    const post = parsed.data;
    return { state: "submitted", postId: post.id, status: post.status, label: COMMUNITY_STATUS_LABELS[post.status] };
}

export async function refreshCommunityPublication(saved: SavedComposition, postId: string | undefined, transport: {
    get: (id: string) => Promise<unknown>;
    list: () => Promise<unknown[]>;
}): Promise<CommunitySubmissionResult> {
    try {
        if (postId) return communityPostResult(saved, await transport.get(postId));
        const matches = (await transport.list()).filter(value => {
            const parsed = postSchema.safeParse(value);
            return parsed.success && parsed.data.author.uid === saved.ownerUserId
                && parsed.data.sourceId === saved.compositionId && parsed.data.sourceVersion === String(saved.revision);
        });
        if (matches.length === 1) return communityPostResult(saved, matches[0]);
        return { state: "failed", message: matches.length ? "存在多条同版本投稿，请在社区核实；不自动重复提交。" : "当前未找到可见投稿，可能尚未提交、已删除或不可访问；不能据此认定已删除或重新发帖。", outcomeUnknown: true };
    } catch {
        return { state: "failed", message: "投稿状态回查失败或作品不可见，请到社区核实；不自动重新投稿。", outcomeUnknown: true };
    }
}

/** 只处理主动投稿；私人保存路径不引用此函数。失败/未知结果不会自动重发。 */
export async function submitCommunityAfterConfirmation(
    saved: SavedComposition,
    rawInput: unknown,
    image: File | null,
    attempt: PublicationAttempt,
    transport: {
        prepare: (input: CommunitySubmission) => Promise<CommunityPreparation>;
        upload: (file: File) => Promise<UploadedCommunityImage>;
        send: (payload: CommunityPayload) => Promise<unknown>;
    },
): Promise<CommunitySubmissionResult> {
    const parsed = CommunitySubmissionSchema.safeParse(rawInput);
    if (!parsed.success || !parsed.data.userConfirmed || saved.status !== "active")
        return { state: "failed", message: "请检查投稿内容并明确确认；尚未发送投稿。", outcomeUnknown: false };
    if (parsed.data.compositionVersion !== saved.revision)
        return { state: "failed", message: "作品版本已变化，请重新打开投稿预览。", outcomeUnknown: false };
    if (!image || validatePublicationImage(image))
        return { state: "failed", message: "请选择并预览确认有效的搭配成品图（JPG/PNG/WebP/GIF，最大8MiB）。", outcomeUnknown: false };
    let sent = false;
    try {
        const prepared = await transport.prepare(parsed.data);
        if (prepared.readiness === "pending_integration")
            return { state: "pending_integration", message: prepared.message };
        const template = prepared.payload;
        // 服务端验证作品，媒体来自C本次上传回执；不接受D私人资源URL。
        if (!template.userConfirmed || template.sourceType !== "canvas_snapshot"
            || template.sourceId !== saved.compositionId || template.sourceVersion !== String(saved.revision)
            || template.idempotencyKey !== parsed.data.idempotencyKey || template.media.length)
            return { state: "failed", message: "投稿准备结果不完整，尚未发送投稿。", outcomeUnknown: false };
        if (attempt.payload && (attempt.image !== image || JSON.stringify({ ...attempt.payload, media: [] }) !== JSON.stringify(template)))
            return { state: "failed", message: "同次投稿内容已变更，请先回查原投稿；不能换图片或内容重复提交。", outcomeUnknown: !!attempt.sent };
        if (attempt.image !== image) { attempt.image = image; attempt.asset = undefined; }
        // 同次重试保留首次上传结果，确保media URL和幂等载荷不变。
        attempt.asset ??= await transport.upload(image);
        const asset = UploadedCommunityImageSchema.parse(attempt.asset);
        const payload = attempt.payload ?? { ...template, media: [{ url: asset.url, alt: saved.name, order: 0, width: asset.width, height: asset.height }] };
        attempt.payload = payload;
        attempt.sent = true;
        sent = true;
        const response = receiptSchema.safeParse(await transport.send(payload));
        if (!response.success || response.data.id !== response.data.post.id
            || response.data.post.author.uid !== saved.ownerUserId
            || response.data.post.sourceId !== saved.compositionId
            || response.data.post.sourceVersion !== String(saved.revision))
            return { state: "failed", message: "投稿回执无法核实，结果未知；请到社区“我的投稿”检查，勿重复新建。", outcomeUnknown: true };
        const { id, post, deduplicated } = response.data;
        return { state: "submitted", postId: id, status: post.status, label: COMMUNITY_STATUS_LABELS[post.status], deduplicated };
    } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (sent && status === 409)
            return { state: "failed", message: "该作品版本的投稿请求发生冲突，请回查原投稿；不会换键重复创建。", outcomeUnknown: true };
        const unavailable = status === 503;
        if (unavailable)
            return { state: "pending_integration", message: "社区接口暂不可用，待联调；请先检查我的投稿，勿重复提交。" };
        return { state: "failed", message: sent
            ? "社区投稿失败或结果未知；请到“我的投稿”核实，勿更换幂等键重复提交。"
            : "投稿准备失败，未向社区提交；请检查登录、作品版本和资源权限。", outcomeUnknown: sent && (!status || status >= 500) };
    }
}
