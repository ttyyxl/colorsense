import { z } from "zod";
import { CHANNEL_STATES, TASK_STATES } from "./states";
import { ResourceMetadataSchema } from "./resources";

const id = z.string().trim().min(1);
const version = z.number().int().positive();
const timestamp = z.iso.datetime();
export const CategorySchema = z.enum(["top", "bottom", "outerwear", "dress", "shoes", "bag", "accessories"]);
export const OwnershipSchema = z.enum(["owned", "wishlist", "virtual", "unknown"]);
const compositionStatus = z.enum(["active", "deleted"]);

/** A只读联调投影，非A数据库模型；字段/类别映射待A确认。 */
export const WardrobeAssetMockSchema = z.strictObject({
  itemId: id, ownerUserId: id, name: id, category: CategorySchema,
  resourceId: id.nullable(), ownership: OwnershipSchema,
  status: z.enum(["active", "expired", "revoked", "deleted"]),
});
export type WardrobeAssetMock = z.infer<typeof WardrobeAssetMockSchema>;

export const CompositionItemSchema = z.strictObject({
  itemId: id, category: CategorySchema, resourceId: id.nullable(),
  x: z.number().finite(), y: z.number().finite(),
  width: z.number().positive(), height: z.number().positive(), scale: z.number().positive(),
  rotation: z.number().finite(), zIndex: z.number().int(),
  visible: z.boolean(), locked: z.boolean(), ownership: OwnershipSchema,
});
export const OutfitCompositionSchema = z.strictObject({
  compositionId: id, ownerUserId: id, name: id,
  canvas: z.strictObject({
    width: z.number().int().positive(), height: z.number().int().positive(),
    background: z.string().regex(/^#[0-9a-fA-F]{6}$/), canvasVersion: version,
  }),
  items: z.array(CompositionItemSchema),
  coverResourceId: id.nullable(), previewResourceId: id.nullable(),
  version, status: compositionStatus, createdAt: timestamp, updatedAt: timestamp,
}).refine((value) => Date.parse(value.updatedAt) >= Date.parse(value.createdAt), { message: "Invalid timestamp order" });
export type OutfitComposition = z.infer<typeof OutfitCompositionSchema>;

export const CompositionPublicationSnapshotSchema = z.strictObject({
  compositionId: id, ownerUserId: id, title: id,
  coverResourceId: id, previewResourceId: id,
  itemsSummary: z.array(z.strictObject({
    itemId: id, category: CategorySchema, ownership: OwnershipSchema,
  })),
  compositionVersion: version, source: z.literal("D_COMPOSITION"), createdAt: timestamp,
});
export type CompositionPublicationSnapshot = z.infer<typeof CompositionPublicationSnapshotSchema>;

export const ChannelResultEventSchema = z.strictObject({
  publicationId: id, userId: id, platform: id,
  status: z.enum(CHANNEL_STATES),
  externalPostId: id.optional(), publishedAt: timestamp.optional(),
  metrics: z.strictObject({
    authorized: z.literal(true), source: z.literal("official_api"), observedAt: timestamp,
    values: z.record(z.string().min(1), z.number().finite().nonnegative()),
  }).optional(),
  updatedAt: timestamp,
}).superRefine((value, context) => {
  if (value.status === "published" && (!value.externalPostId || !value.publishedAt)) {
    context.addIssue({ code: "custom", message: "Published result requires external evidence" });
  }
  if (value.status !== "published" && (value.publishedAt || value.metrics)) {
    context.addIssue({ code: "custom", message: "Non-public result cannot claim published metrics" });
  }
});
export type ChannelResultEvent = z.infer<typeof ChannelResultEventSchema>;

export const TaskExampleSchema = z.strictObject({
  taskId: id, status: z.enum(TASK_STATES),
});
export const ChannelExampleSchema = z.strictObject({
  publicationId: id, platform: id, status: z.enum(CHANNEL_STATES),
});

export { ResourceMetadataSchema };
