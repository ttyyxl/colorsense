import { OutfitCompositionSchema } from "../../shared/compositions";
import { ApiError } from "../../shared/api-types";
import type { SavedComposition } from "./contracts";
/** B用途授权尚未接通；私人图片持久化不等于获得AI/公开用途权限。 */
export function exportComposition(saved: SavedComposition, target: "B" | "C") {
    if (saved.status !== "active")
        throw new ApiError("RESOURCE_UNAVAILABLE");
    if (saved.snapshot.items.some(i => i.source !== "demo"))
        throw new ApiError("FORBIDDEN");
    const s = saved.snapshot;
    if (target === "B")
        return { target, readiness: "pending_integration", reason: s.media ? "演示素材不可作为授权AI参考；私人封面与预览的B用途授权尚未接通" : "演示素材不可作为授权AI参考；封面和预览存储未接入", composition: OutfitCompositionSchema.parse({
                compositionId: saved.compositionId, ownerUserId: saved.ownerUserId, name: saved.name,
                canvas: { width: s.canvasWidth, height: s.canvasHeight, background: s.backgroundColor, canvasVersion: s.canvasSchemaVersion },
                items: s.items.map(({ itemId, category, x, y, width, height, scale, rotation, zIndex, visible, locked, ownership }) => ({ itemId, category, resourceId: null, x, y, width, height, scale, rotation, zIndex, visible, locked, ownership })),
                coverResourceId: null, previewResourceId: null, version: saved.revision, status: saved.status, createdAt: saved.createdAt, updatedAt: saved.updatedAt,
            }), assetAuthorization: s.items.map(i => ({ itemId: i.itemId, authorized: false, purpose: "ai_reference", reason: "demo_only" })) };
    // C的D01正式快照要求有效cover/preview；此处是待联调草案，不冒充已满足D01发布快照。
    return { target, readiness: "pending_integration", reason: "C投稿请使用成品图上传确认流程；此内部草案不含媒体，不能直接提交", publicationDraft: {
            source: { type: "composition", id: saved.compositionId, version: saved.revision }, sourceMark: "D_COMPOSITION",
            ownerUserId: saved.ownerUserId, title: saved.name, coverResourceId: null, mediaResourceIds: [], captionSnapshot: "", requestedVisibility: "private",
            itemsSummary: s.items.map(i => ({ itemId: i.itemId, category: i.category, ownership: i.ownership })),
        } };
}
