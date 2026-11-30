import type { UserStyleProfile } from "./user-profile-types";
import type { OutfitItemRecommendation } from "./outfit-ai-types";
import {
  OutfitAiOutputSchema,
  OutfitAiOutputSchemaV2,
  OutfitAiOutputSchemaV3,
  OutfitTextAiOutputSchemaV3,
} from "./outfit-ai-types";

export type OutfitScene = "daily" | "travel";

export interface WeatherInfo {
  city: string;
  temperature: string;
  condition: string;
  source?: "weatherapi" | "mock";
}

export interface OutfitProfileInput {
  favoriteColors: string[];
  stylePreferences: string[];
  makeupPreference: string;
  rawProfile?: UserStyleProfile | null;
}

export interface OutfitInspirationRequest {
  season: string;
  profile: OutfitProfileInput;
  scene: OutfitScene;
  occasion: string;
  mood: string;
  weather?: WeatherInfo | null;
  /** 是否优先使用用户衣橱单品（默认 true，由「用我的衣橱」开关控制） */
  useWardrobe?: boolean;
}

/**
 * 单品槽位：旧记录/旧模型输出是纯字符串；衣橱联动后是结构化对象。
 */
export type OutfitItemSlot = string | OutfitItemRecommendation;

/** 单套方案的六个槽位：配饰是数组（0-3 件），其余槽位单件。 */
export interface OutfitLookSlots {
  top: OutfitItemSlot;
  bottom: OutfitItemSlot;
  outerwear: OutfitItemSlot;
  shoes: OutfitItemSlot;
  bag: OutfitItemSlot;
  accessories: OutfitItemSlot[];
}

/** 一套完整穿搭方案 */
export interface OutfitLookResult {
  theme: string;
  color_palette: string[];
  item_recommendations: OutfitLookSlots;
  makeup_advice: string;
  reason: string;
}

/** 一次生成的结果：2-3 套方案（旧数据兼容为 1 套） */
export interface OutfitInspirationResult {
  looks: OutfitLookResult[];
  source?: "doubao" | "fallback";
}

export const EMPTY_LOOK: OutfitLookResult = {
  theme: "",
  color_palette: [],
  item_recommendations: {
    top: "",
    bottom: "",
    outerwear: "",
    shoes: "",
    bag: "",
    accessories: [],
  },
  makeup_advice: "",
  reason: "",
};

export const EMPTY_RESULT: OutfitInspirationResult = { looks: [EMPTY_LOOK] };

/**
 * 从未知数据解析单品槽位：字符串原样保留，结构化对象按宽松规则校验。
 * wardrobe_item_id 的幻觉清洗在生成端完成，这里只保证可渲染。
 */
export function parseOutfitItemSlot(value: unknown): OutfitItemSlot {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object") {
    const item = value as Record<string, unknown>;
    if (typeof item.name === "string" && item.name.trim()) {
      return {
        name: item.name.trim(),
        hex: typeof item.hex === "string" ? item.hex : undefined,
        from_wardrobe: item.from_wardrobe === true,
        wardrobe_item_id:
          typeof item.wardrobe_item_id === "string" && item.wardrobe_item_id ? item.wardrobe_item_id : undefined,
        image_url: typeof item.image_url === "string" && item.image_url ? item.image_url : undefined,
      };
    }
  }
  return "";
}

/** 配饰槽位宽松解析：新数据是数组，旧数据是单件（字符串或对象），统一成数组。 */
function parseAccessories(value: unknown): OutfitItemSlot[] {
  if (Array.isArray(value)) {
    return value.map(parseOutfitItemSlot).filter((slot) => slot !== "");
  }
  if (value === undefined || value === null || value === "") {
    return [];
  }
  const slot = parseOutfitItemSlot(value);
  return slot === "" ? [] : [slot];
}

/** 把任意单套 look（V1/V2/V3 或库里的旧记录）宽松解析成统一结构 */
function parseLook(raw: unknown): OutfitLookResult | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const root = raw as Record<string, unknown>;
  const slotsRaw = (root.item_recommendations ?? {}) as Record<string, unknown>;
  const slots: OutfitLookSlots = {
    top: parseOutfitItemSlot(slotsRaw.top),
    bottom: parseOutfitItemSlot(slotsRaw.bottom),
    outerwear: parseOutfitItemSlot(slotsRaw.outerwear),
    shoes: parseOutfitItemSlot(slotsRaw.shoes),
    bag: parseOutfitItemSlot(slotsRaw.bag),
    accessories: parseAccessories(slotsRaw.accessories),
  };

  return {
    theme: typeof root.theme === "string" ? root.theme : "",
    color_palette: Array.isArray(root.color_palette)
      ? root.color_palette.filter((item): item is string => typeof item === "string")
      : [],
    item_recommendations: slots,
    makeup_advice: typeof root.makeup_advice === "string" ? root.makeup_advice : "",
    reason: typeof root.reason === "string" ? root.reason : "",
  };
}

/**
 * 解析模型原始 JSON：依次尝试 V3 结构化 / V3 文本 / V2 单套结构化 / V1 单套文本，
 * 全部失败返回 null（调用方走 fallback）。
 */
export function normalizeLegacyAiOutput(parsed: unknown): OutfitInspirationResult | null {
  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const v3Structured = OutfitAiOutputSchemaV3.safeParse(parsed);
  if (v3Structured.success) {
    const looks = v3Structured.data.looks
      .map((look) => parseLook(look))
      .filter((look): look is OutfitLookResult => look !== null);
    if (looks.length > 0) return { looks };
  }

  const v3Text = OutfitTextAiOutputSchemaV3.safeParse(parsed);
  if (v3Text.success) {
    const looks = v3Text.data.looks
      .map((look) => parseLook(look))
      .filter((look): look is OutfitLookResult => look !== null);
    if (looks.length > 0) return { looks };
  }

  const v2 = OutfitAiOutputSchemaV2.safeParse(parsed);
  if (v2.success) {
    const wrapped = parseLook(v2.data);
    return wrapped ? { looks: [wrapped] } : null;
  }

  const v1 = OutfitAiOutputSchema.safeParse(parsed);
  if (v1.success) {
    const wrapped = parseLook(v1.data);
    return wrapped ? { looks: [wrapped] } : null;
  }

  return null;
}

/**
 * 解析存储层/会话里的结果数据：新格式是 { looks: [...] }，
 * 旧格式是没有 looks 的单套对象，统一包装成 looks 数组。
 */
export function normalizeOutfitResult(raw: unknown): OutfitInspirationResult {
  if (raw && typeof raw === "object") {
    const root = raw as Record<string, unknown>;
    if (Array.isArray(root.looks)) {
      const looks = root.looks.map(parseLook).filter((look): look is OutfitLookResult => look !== null);
      if (looks.length > 0) {
        return { looks };
      }
    }
    const legacy = parseLook(root);
    if (legacy) {
      return { looks: [legacy] };
    }
  }
  return EMPTY_RESULT;
}

export interface OutfitHistoryRecord {
  id: string;
  userId: string;
  createdAt: string;
  source: "mock" | "ai";
  outfitId?: string;
  resultId?: string;
  imageUrl?: string;
  request: OutfitInspirationRequest;
  result: OutfitInspirationResult;
}

export interface OutfitHistorySummary {
  id: string;
  createdAt: string;
  source: "mock" | "ai";
  outfitId?: string;
  resultId?: string;
  imageUrl?: string;
  season: string;
  scene: OutfitScene;
  occasion: string;
  mood: string;
  city: string;
  theme: string;
  colorPalette: string[];
  /** 本次生成包含几套方案（旧记录缺省为 1） */
  lookCount?: number;
}

export interface OutfitInspirationResponse {
  success: true;
  data: OutfitInspirationResult;
  source: "mock" | "ai";
}

export interface OutfitInspirationError {
  success: false;
  error: string;
  message?: string;
}

export type OutfitInspirationApiResponse = OutfitInspirationResponse | OutfitInspirationError;
