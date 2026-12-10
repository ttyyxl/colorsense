import { z } from "zod";
import { CreationParamsSchema } from "./create-parameters";

/**
 * 创作草稿的共享数据契约（客户端与服务端共用同一份 zod schema）。
 *
 * 设计要点：
 * - payload 是自由结构的 jsonb，所有字段都在服务端用本文件的 schema 校验，
 *   避免前端写入任意结构造成后续解析崩溃。
 * - 上传素材的原始文件（File / object URL）无法跨会话持久化，因此草稿只记录
 *   文件名；载入草稿时提示用户重新上传。
 */

export const DraftModeSchema = z.enum(["manual", "ai"]);
export type DraftMode = z.infer<typeof DraftModeSchema>;

const MAX_MATERIAL_COUNT = 9;

const NoneMaterialSchema = z.object({ kind: z.literal("none") });
const WardrobeRefSchema = z.object({
  itemId: z.string().min(1).max(80),
  name: z.string().max(120),
  imageUrl: z.string().max(2000),
});
// 兼容早期单选草稿（itemId/name/imageUrl）与当前多选草稿（items）。
const WardrobeMaterialSchema = z.object({
  kind: z.literal("wardrobe"),
  items: z.array(WardrobeRefSchema).max(MAX_MATERIAL_COUNT).optional(),
  itemId: z.string().min(1).max(80).optional(),
  name: z.string().max(120).optional(),
  imageUrl: z.string().max(2000).optional(),
});
// 兼容早期只记录单个文件名的草稿与当前多文件草稿（files）。
const UploadMaterialSchema = z.object({
  kind: z.literal("upload"),
  files: z.array(z.object({ name: z.string().max(200) })).max(MAX_MATERIAL_COUNT).optional(),
  name: z.string().max(200).optional(),
});
// 兼容早期单选 schemeId 与当前多选 schemeIds。
const VirtualMaterialSchema = z.object({
  kind: z.literal("virtual"),
  schemeIds: z.array(z.string().min(1).max(80)).max(MAX_MATERIAL_COUNT).optional(),
  schemeId: z.string().min(1).max(80).optional(),
});
const OutfitMaterialSchema = z.object({
  kind: z.literal("outfit"),
  outfitId: z.string().min(1).max(80),
  lookIndex: z.number().int().nonnegative(),
});

export const DraftMaterialSchema = z.discriminatedUnion("kind", [
  NoneMaterialSchema,
  WardrobeMaterialSchema,
  UploadMaterialSchema,
  VirtualMaterialSchema,
  OutfitMaterialSchema,
]);
export type DraftMaterial = z.infer<typeof DraftMaterialSchema>;

export const DraftPayloadSchema = z.object({
  material: DraftMaterialSchema.default({ kind: "none" }),
  diagnosisId: z.string().max(80).nullable().optional(),
  imageUrls: z.array(z.string().max(2000)).max(20).optional(),
  /** B02 创作参数（可选，老草稿没有该字段时按默认值处理）。 */
  params: CreationParamsSchema.optional(),
});
export type DraftPayload = z.infer<typeof DraftPayloadSchema>;

export const DraftSaveInputSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().max(120).default(""),
  content: z.string().max(8000).default(""),
  mode: DraftModeSchema.default("manual"),
  payload: DraftPayloadSchema.default({ material: { kind: "none" } }),
});
export type DraftSaveInput = z.infer<typeof DraftSaveInputSchema>;

/** 列表返回的摘要，不含正文与 payload，减少传输体积。 */
export interface DraftSummary {
  id: string;
  title: string;
  mode: DraftMode;
  preview: string;
  updatedAt: string;
}

/** 单条草稿的完整内容（用于载入）。 */
export interface DraftDetail extends DraftSummary {
  content: string;
  payload: DraftPayload;
  createdAt: string;
}
