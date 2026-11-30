import { z } from "zod";

export const OutfitAiOutputSchema = z.object({
  theme: z.string().describe("穿搭主题，小红书风格，带emoji更佳"),
  color_palette: z.array(z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/)).length(6).describe("6个推荐颜色的HEX色值数组"),
  item_recommendations: z.object({
    top: z.string().describe("上衣推荐"),
    bottom: z.string().describe("下装推荐"),
    outerwear: z.string().describe("外套推荐"),
    shoes: z.string().describe("鞋子推荐"),
    bag: z.string().describe("包包推荐"),
    accessories: z.string().describe("配饰推荐"),
  }).describe("单品推荐"),
  makeup_advice: z.string().describe("妆容建议"),
  reason: z.string().describe("推荐理由，解释为什么这样搭配，结合用户偏好、天气、场景等"),
});
export type OutfitAiOutput = z.infer<typeof OutfitAiOutputSchema>;

/**
 * 衣橱联动版（Phase 0 契约，Phase 3 才真正启用）。
 *
 * 每个槽位从纯文字升级为结构化对象：标注是否来自用户衣橱，
 * 若是则带上 wardrobe_item_id，前端可直接展示实物照片。
 */
export const OutfitItemRecommendationSchema = z.object({
  name: z.string().describe("单品推荐名称与简短描述"),
  hex: z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/).optional().describe("单品主色 HEX 色值"),
  from_wardrobe: z.boolean().describe("是否来自用户衣橱中的已有单品"),
  wardrobe_item_id: z.string().optional().describe("来自衣橱时对应的单品 id"),
  image_url: z.string().optional().describe("来自衣橱时对应用户上传的抠图图片地址（由服务端回填）"),
});
export type OutfitItemRecommendation = z.infer<typeof OutfitItemRecommendationSchema>;

const structuredSlots = z.object({
  top: OutfitItemRecommendationSchema,
  bottom: OutfitItemRecommendationSchema,
  outerwear: OutfitItemRecommendationSchema,
  shoes: OutfitItemRecommendationSchema,
  bag: OutfitItemRecommendationSchema,
  accessories: OutfitItemRecommendationSchema,
});

export const OutfitAiOutputSchemaV2 = OutfitAiOutputSchema.extend({
  item_recommendations: structuredSlots.describe("单品推荐（结构化版）"),
});
export type OutfitAiOutputV2 = z.infer<typeof OutfitAiOutputSchemaV2>;

// --- V3：一次生成多套方案（looks），配饰槽位升级为数组（0-3 件） ---

const hexColor = z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/);
const hexArray6 = z.array(hexColor).length(6);

/** 模型可能把配饰输出成单对象或数组，统一成数组 */
const AccessoriesObjectSlot = z
  .union([OutfitItemRecommendationSchema, z.array(OutfitItemRecommendationSchema)])
  .transform((value) => (Array.isArray(value) ? value : [value]));

const StructuredLookSlots = z.object({
  top: OutfitItemRecommendationSchema,
  bottom: OutfitItemRecommendationSchema,
  outerwear: OutfitItemRecommendationSchema,
  shoes: OutfitItemRecommendationSchema,
  bag: OutfitItemRecommendationSchema,
  accessories: AccessoriesObjectSlot,
});

/** 有衣橱联动时的单套方案（结构化槽位） */
export const OutfitLookSchemaV3 = z.object({
  theme: z.string().describe("穿搭主题，小红书风格，带emoji更佳"),
  color_palette: hexArray6,
  item_recommendations: StructuredLookSlots,
  makeup_advice: z.string(),
  reason: z.string(),
});
export type OutfitLookV3 = z.infer<typeof OutfitLookSchemaV3>;

export const OutfitAiOutputSchemaV3 = z.object({
  looks: z.array(OutfitLookSchemaV3).min(1).describe("穿搭方案数组，输出 2-3 套有明显差异的方案"),
});
export type OutfitAiOutputV3 = z.infer<typeof OutfitAiOutputSchemaV3>;

/** 无衣橱时槽位是纯文本，配饰同样是数组（字符串元素） */
const TextAccessoriesSlot = z
  .union([z.string(), z.array(z.string())])
  .transform((value) => (Array.isArray(value) ? value.filter(Boolean) : value ? [value] : []));

const TextLookSlots = z.object({
  top: z.string(),
  bottom: z.string(),
  outerwear: z.string(),
  shoes: z.string(),
  bag: z.string(),
  accessories: TextAccessoriesSlot,
});

export const OutfitTextLookSchemaV3 = z.object({
  theme: z.string(),
  color_palette: hexArray6,
  item_recommendations: TextLookSlots,
  makeup_advice: z.string(),
  reason: z.string(),
});
export type OutfitTextLookV3 = z.infer<typeof OutfitTextLookSchemaV3>;

export const OutfitTextAiOutputSchemaV3 = z.object({
  looks: z.array(OutfitTextLookSchemaV3).min(1),
});
export type OutfitTextAiOutputV3 = z.infer<typeof OutfitTextAiOutputSchemaV3>;

/** 槽位可能是旧格式（字符串）或新格式（对象），渲染时统一取展示文本 */
export function itemRecommendationToText(slot: string | OutfitItemRecommendation | null | undefined): string {
  if (!slot) {
    return "";
  }
  if (typeof slot === "string") {
    return slot;
  }
  return slot.name;
}
