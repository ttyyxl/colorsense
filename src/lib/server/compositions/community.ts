import { createPostSchema } from "../../member-c/validation";
import { ApiError } from "../../shared/api-types";
import { assertResourceOwner } from "../../shared/ownership";
import type { ResourceUser } from "../../shared/resources";
import { SavedCompositionSchema, type SavedComposition } from "../../composition/persistence/contracts";
import { CommunitySubmissionSchema, compositionPublicationKey, type CommunityPreparation } from "../../composition/persistence/community";

export async function prepareCommunityPayload(
    rawSaved: SavedComposition,
    user: ResourceUser,
    rawInput: unknown,
): Promise<CommunityPreparation> {
    const saved = SavedCompositionSchema.parse(rawSaved);
    assertResourceOwner(user, saved.ownerUserId);
    const parsed = CommunitySubmissionSchema.safeParse(rawInput);
    if (!parsed.success || !parsed.data.userConfirmed) throw new ApiError("VALIDATION_ERROR");
    const input = parsed.data;
    if (saved.status !== "active") throw new ApiError("RESOURCE_UNAVAILABLE");
    if (input.compositionVersion !== saved.revision) throw new ApiError("CONFLICT");
    if (input.idempotencyKey !== compositionPublicationKey(saved)) throw new ApiError("VALIDATION_ERROR");
    // 仅生成已验证作品的正文/来源模板。图片只能来自下一步C的正式上传回执。
    // 不解析D私人资源，不在D服务端接收客户端URL，也不接管C的媒体权限业务。
    const payload = createPostSchema.parse({
        title: saved.name, content: input.caption, media: [], tags: input.tags,
        sourceType: "canvas_snapshot", sourceId: saved.compositionId, sourceVersion: String(saved.revision),
        isAiGenerated: false, allowRecreation: false, userConfirmed: true, idempotencyKey: input.idempotencyKey,
        outfitItems: saved.snapshot.items.filter(item => item.visible).map(item => ({
            name: item.name, category: item.category, owned: item.source === "wardrobe" && item.ownership === "owned",
            ...(item.source === "wardrobe" ? { wardrobeItemId: item.itemId } : {}),
        })),
    });
    return { readiness: "upload_required", payload };
}
