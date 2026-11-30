import { z } from "zod";

/**
 * 衣橱模块的类型契约（Phase 0）。
 *
 * 设计要点：分类枚举与穿搭灵感的 6 个推荐槽位一一对应，
 * 这样 LLM 输出的槽位可以直接映射到衣橱实物照片。
 *
 * 季节维度说明：`seasonTag`（DB 列 wearable_weather）的语义是「适穿天气」
 * （什么时候能穿），由用户上传时**多选**（如 春+夏）；色彩季型（colorSeason，
 * DB 列 color_season）由主色推算后落库，上传时算一次写进去，避免两个维度互相污染。
 */

// --- 分类：与 OutfitAiOutputSchema.item_recommendations 的 6 个 key 一一对应 ---
export const WARDROBE_CATEGORIES = ["top", "bottom", "outerwear", "shoes", "bag", "accessories"] as const;
export type WardrobeCategory = (typeof WARDROBE_CATEGORIES)[number];

export const WARDROBE_CATEGORY_LABELS: Record<WardrobeCategory, string> = {
  top: "上装",
  bottom: "下装",
  outerwear: "外套",
  shoes: "鞋",
  bag: "包袋",
  accessories: "配饰",
};

/** 服装类：需要材质（映射薄厚）；鞋/包/配饰材质选填。 */
export const CLOTHING_CATEGORIES: readonly WardrobeCategory[] = ["top", "bottom", "outerwear"];

export function isClothingCategory(category: WardrobeCategory): boolean {
  return (CLOTHING_CATEGORIES as readonly string[]).includes(category);
}

// --- 适穿天气：用户上传时必选，表示「什么时候能穿」（与颜色无关） ---
export const SEASON_TAGS = ["spring", "summer", "autumn", "winter", "universal"] as const;
export type WardrobeSeasonTag = (typeof SEASON_TAGS)[number];

export const SEASON_TAG_LABELS: Record<WardrobeSeasonTag, string> = {
  spring: "春季",
  summer: "夏季",
  autumn: "秋季",
  winter: "冬季",
  universal: "四季通用",
};

// --- 薄厚：不落库，由材质自动映射 ---
export const WARDROBE_THICKNESS = ["light", "medium", "heavy"] as const;
export type WardrobeThickness = (typeof WARDROBE_THICKNESS)[number];

export const WARDROBE_THICKNESS_LABELS: Record<WardrobeThickness, string> = {
  light: "轻薄",
  medium: "适中",
  heavy: "厚实",
};

/**
 * 服装材质（上装/下装/外套必选）：按薄厚分三组。
 * 列表已细到能锁死厚度——针织拆薄/粗、牛仔拆中磅/重磅。
 */
export const CLOTHING_MATERIALS_BY_THICKNESS: Record<WardrobeThickness, readonly string[]> = {
  // 轻薄：衬衫/连衣裙/夏装主体面料
  light: [
    "雪纺",
    "真丝",
    "亚麻",
    "府绸",
    "薄针织",
    "欧根纱",
    "泡泡纱",
    "天丝/莱赛尔",
    "莫代尔",
    "薄棉麻",
  ],
  // 适中：常规衬衫/夹克/裤装
  medium: [
    "常规棉",
    "牛津纺",
    "青年布",
    "法兰绒",
    "华夫格",
    "灯芯绒",
    "天鹅绒",
    "仿麂皮",
    "牛仔中磅",
    "化纤混纺",
  ],
  // 厚实：外套/冬装
  heavy: ["毛呢", "羊毛", "羊羔绒", "粗针织", "羽绒", "抓绒", "仿皮草", "皮毛一体", "重磅牛仔"],
};

/** 鞋/包/配饰材质（选填，不映射薄厚） */
export const ACCESSORY_MATERIALS = ["皮革", "人造革", "帆布", "斜纹布", "橡胶", "金属"] as const;

export const MATERIAL_THICKNESS: Record<string, WardrobeThickness> = {
  // light
  雪纺: "light",
  真丝: "light",
  亚麻: "light",
  府绸: "light",
  薄针织: "light",
  欧根纱: "light",
  泡泡纱: "light",
  "天丝/莱赛尔": "light",
  莫代尔: "light",
  薄棉麻: "light",
  // medium
  常规棉: "medium",
  牛津纺: "medium",
  青年布: "medium",
  法兰绒: "medium",
  华夫格: "medium",
  灯芯绒: "medium",
  天鹅绒: "medium",
  仿麂皮: "medium",
  牛仔中磅: "medium",
  化纤混纺: "medium",
  // heavy
  毛呢: "heavy",
  羊毛: "heavy",
  羊羔绒: "heavy",
  粗针织: "heavy",
  羽绒: "heavy",
  抓绒: "heavy",
  仿皮草: "heavy",
  皮毛一体: "heavy",
  重磅牛仔: "heavy",
};

/** 材质 → 薄厚，未知材质返回空串。 */
export function thicknessOfMaterial(material: string): WardrobeThickness | "" {
  const found = MATERIAL_THICKNESS[material];
  return found ?? "";
}

// --- 衣橱单品（完整形态，前端展示用） ---
export const WardrobeItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(WARDROBE_CATEGORIES),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  colorSeason: z.string().default(""),
  // 适穿天气：可多选（如 ["spring","summer"]），至少 1 个
  seasonTag: z.array(z.enum(SEASON_TAGS)).default([]),
  imageUrl: z.string(),
  material: z.string().default(""),
  occasions: z.array(z.string()).default([]),
  createdAt: z.string().optional(),
});
export type WardrobeItem = z.infer<typeof WardrobeItemSchema>;

// --- 发给 LLM 的衣橱摘要（去掉图片等大字段，只保留决策所需信息） ---
// seasonTag = 适穿天气（可多选）；thickness 由 material 映射得出；colorSeason 为落库的色彩季型
export const WardrobeItemSummarySchema = z.object({
  itemId: z.string(),
  name: z.string(),
  category: z.enum(WARDROBE_CATEGORIES),
  colorHex: z.string(),
  colorSeason: z.string().default(""),
  seasonTag: z.array(z.enum(SEASON_TAGS)).default([]),
  material: z.string().default(""),
  thickness: z.string().default(""),
});
export type WardrobeItemSummary = z.infer<typeof WardrobeItemSummarySchema>;

export function toWardrobeSummary(item: WardrobeItem): WardrobeItemSummary {
  return {
    itemId: item.id,
    name: item.name,
    category: item.category,
    colorHex: item.colorHex,
    colorSeason: item.colorSeason ?? "",
    seasonTag: item.seasonTag,
    material: item.material ?? "",
    thickness: thicknessOfMaterial(item.material ?? ""),
  };
}
