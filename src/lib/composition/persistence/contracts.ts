import { z } from "zod";
import { CompositionItemSchema, CategorySchema } from "../../shared/compositions";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const mediaReference = z.strictObject({ resourceId: z.uuid(), version: z.number().int().positive() });
export const CompositionMediaSchema = z.strictObject({
    schemaVersion: z.literal(1), operationId: z.uuid(), requestHash: z.string().regex(/^[a-f0-9]{64}$/),
    cover: mediaReference, preview: mediaReference,
});
export const SavedItemSchema = CompositionItemSchema.extend({
    itemId: id, resourceId: id.nullable(), slot: CategorySchema,
    name: z.string().trim().min(1).max(100), source: z.enum(["demo", "wardrobe"]), sourceOwnerUserId: id,
});
export const SnapshotSchema = z.strictObject({
    canvasWidth: z.literal(1080), canvasHeight: z.literal(1350), canvasSchemaVersion: z.literal(1),
    backgroundColor: z.string().regex(/^#[a-fA-F0-9]{6}$/), backgroundResourceId: z.null(),
    backgroundPersistence: z.enum(["none", "unavailable"]),
    canvasConfig: z.strictObject({ coordinateSystem: z.literal("logical-center"), activeCanvasId: z.literal("canvas-1") }),
    items: z.array(SavedItemSchema).max(6),
    cover: z.union([
        z.strictObject({ resourceId: z.null(), mediaType: z.null(), width: z.literal(1080), height: z.literal(1350), status: z.literal("unavailable") }),
        z.strictObject({ resourceId: z.uuid(), version: z.number().int().positive(), mediaType: z.literal("image/png"), width: z.literal(540), height: z.literal(675), status: z.literal("ready") }),
    ]),
    media: CompositionMediaSchema.optional(),
}).superRefine((s, ctx) => {
    if (s.media ? s.cover.status !== "ready" || s.cover.resourceId !== s.media.cover.resourceId || s.cover.version !== s.media.cover.version
        || s.media.cover.resourceId === s.media.preview.resourceId : s.cover.status !== "unavailable")
        ctx.addIssue({ code: "custom", message: "Invalid media binding" });
    const categories = s.items.map(i => i.category);
    if (new Set(categories).size !== categories.length || new Set(s.items.map(i => i.itemId)).size !== s.items.length
        || categories.includes("dress") && (categories.includes("top") || categories.includes("bottom")))
        ctx.addIssue({ code: "custom", message: "Invalid slots" });
    for (const i of s.items)
        if (i.slot !== i.category || i.x < 0 || i.x > 1080 || i.y < 0 || i.y > 1350 || i.scale < .35 || i.scale > 2.25 || i.rotation < -180 || i.rotation >= 180 || i.width > 2160 || i.height > 2700)
            ctx.addIssue({ code: "custom", message: "Invalid layout" });
});
export const WriteSchema = z.strictObject({ name: z.string().trim().min(1).max(80), snapshot: SnapshotSchema });
export const CreateSchema = WriteSchema.extend({ clientRequestId: z.uuid() });
export const UpdateSchema = WriteSchema.extend({ revision: z.number().int().positive() });
export const DeleteSchema = z.strictObject({ revision: z.number().int().positive() });
export const SavedCompositionSchema = WriteSchema.extend({
    compositionId: z.uuid(), ownerUserId: z.string().min(1), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
    revision: z.number().int().positive(), status: z.enum(["active", "deleted"]),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;
export type SavedComposition = z.infer<typeof SavedCompositionSchema>;
export type CreateInput = z.infer<typeof CreateSchema>;
export type UpdateInput = z.infer<typeof UpdateSchema>;
