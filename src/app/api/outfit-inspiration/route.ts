import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { listUserWardrobeItems } from "@/lib/server/wardrobe";
import { toWardrobeSummary, type WardrobeItem } from "@/lib/wardrobe-types";
import type { OutfitInspirationRequest, OutfitInspirationResult, OutfitItemSlot } from "@/lib/outfit-types";
import { normalizeLegacyAiOutput } from "@/lib/outfit-types";
import { DOUBAO_OUTFIT_SYSTEM_PROMPT } from "@/prompts/doubaoOutfitSystemPrompt";
import { buildDoubaoOutfitUserPrompt } from "@/prompts/buildDoubaoOutfitPrompt";
import type { OutfitItemRecommendation } from "@/lib/outfit-ai-types";
import OpenAI from "openai";

export const runtime = "nodejs";

// --- 类型安全工具 ---
function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
function asString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function asStringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

// --- 请求规范化 ---
function normalizeRequest(payload: unknown): OutfitInspirationRequest {
  const root = asRecord(payload);
  const profile = asRecord(root.profile);
  const weather = asRecord(root.weather);
  const scene = asString(root.scene);

  return {
    season: asString(root.season),
    profile: {
      favoriteColors: asStringList(profile.favoriteColors),
      stylePreferences: asStringList(profile.stylePreferences),
      makeupPreference: asString(profile.makeupPreference),
    },
    scene: scene === "travel" ? "travel" : "daily",
    occasion: asString(root.occasion),
    mood: asString(root.mood),
    weather:
      Object.keys(weather).length > 0
        ? {
            city: asString(weather.city),
            temperature: asString(weather.temperature),
            condition: asString(weather.condition),
          }
        : null,
    // 「用我的衣橱」开关：只有显式 false 才关闭，缺省视为开启
    useWardrobe: root.useWardrobe !== false,
  };
}

// --- 请求校验 ---
function validateRequest(input: OutfitInspirationRequest) {
  if (!input.season) return "SEASON_REQUIRED";
  if (!input.occasion) return "OCCASION_REQUIRED";
  if (!input.mood) return "MOOD_REQUIRED";
  return null;
}

// --- Doubao API 配置 ---
const DOUBAO_API_KEY = process.env.DOUBAO_API_KEY;
const DOUBAO_BASE_URL = process.env.DOUBAO_BASE_URL;
const DOUBAO_MODEL = process.env.DOUBAO_MODEL;

// --- Fallback 输出（单方案降级，结构与 V3 一致：looks 数组 + 配饰数组） ---
const FALLBACK_RESULT: OutfitInspirationResult & { source: "fallback" } = {
  looks: [
    {
      theme: "Fallback Theme",
      color_palette: ["#CCCCCC", "#AAAAAA", "#888888", "#666666", "#444444", "#222222"],
      item_recommendations: {
        top: "Fallback Top",
        bottom: "Fallback Bottom",
        outerwear: "Fallback Outerwear",
        shoes: "Fallback Shoes",
        bag: "Fallback Bag",
        accessories: ["Fallback Accessories"],
      },
      makeup_advice: "Fallback Makeup",
      reason: "Fallback Reason",
    },
  ],
  source: "fallback",
};

// --- Doubao 调用：返回解析后的原始 JSON，版本识别交给 normalizeLegacyAiOutput ---
async function callDoubao(userPrompt: string): Promise<unknown | null> {
  if (!DOUBAO_API_KEY || !DOUBAO_BASE_URL || !DOUBAO_MODEL) {
    console.error("Doubao API keys are not configured");
    return null;
  }

  const openai = new OpenAI({
    apiKey: DOUBAO_API_KEY,
    baseURL: DOUBAO_BASE_URL,
  });

  console.log("[doubao-outfit-request]", userPrompt);

  try {
    const response = await openai.chat.completions.create({
      model: DOUBAO_MODEL,
      messages: [
        { role: "system", content: DOUBAO_OUTFIT_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.7,
      response_format: { type: "json_object" },
    });

    const content = response.choices[0].message.content;
    console.log("[doubao-outfit-response]", content);

    if (!content) {
      console.error("[doubao-outfit-service] Doubao API returned empty content");
      return null;
    }

    try {
      const cleanJson = content.replace(/```json\n?|\\n?```/g, "").trim();
      return JSON.parse(cleanJson);
    } catch (parseError) {
      console.error("[doubao-outfit-service] JSON parse/validation failed", parseError, content);
      return null;
    }
  } catch (error) {
    console.error("[doubao-outfit-service] Doubao API call failed", error);
    return null;
  }
}

// --- 衣橱幻觉清洗（逐方案、逐槽位） ---
// 模型可能编造 wardrobe_item_id，或把多件配饰的 id 用逗号拼成一个字符串——
// 对照真实衣橱 id，匹配才保留 from_wardrobe=true 并回填实物图片；
// 逗号拼接时取第一个真实 id 命中的单品。字符串槽位（无衣橱文本契约）原样保留。
function sanitizeLooks(result: OutfitInspirationResult, closet: WardrobeItem[]): OutfitInspirationResult {
  const byId = new Map(closet.map((item) => [item.id, item]));

  const cleanObject = (slot: OutfitItemRecommendation): OutfitItemRecommendation => {
    // 兼容旧 bug：多件配饰 id 被逗号拼接，取第一段尝试匹配
    const candidateId = slot.wardrobe_item_id ? slot.wardrobe_item_id.split(",")[0]?.trim() ?? "" : "";
    const real = slot.from_wardrobe && candidateId ? byId.get(candidateId) : undefined;

    if (real) {
      return { ...slot, wardrobe_item_id: real.id, image_url: real.imageUrl };
    }

    // from_wardrobe=true 但 id 不匹配，或 from_wardrobe=false 仍带 id：一律降级为推荐新品
    if (slot.from_wardrobe || slot.wardrobe_item_id || slot.image_url) {
      return { ...slot, from_wardrobe: false, wardrobe_item_id: undefined, image_url: undefined };
    }

    return slot;
  };

  const cleanSlot = (slot: OutfitItemSlot): OutfitItemSlot =>
    typeof slot === "object" && slot !== null ? cleanObject(slot) : slot;

  return {
    ...result,
    looks: result.looks.map((look) => {
      const slots = look.item_recommendations;
      return {
        ...look,
        item_recommendations: {
          top: cleanSlot(slots.top),
          bottom: cleanSlot(slots.bottom),
          outerwear: cleanSlot(slots.outerwear),
          shoes: cleanSlot(slots.shoes),
          bag: cleanSlot(slots.bag),
          accessories: slots.accessories.map(cleanSlot),
        },
      };
    }),
  };
}

/**
 * 统一生成入口：有衣橱时注入衣橱摘要并在返回后做幻觉清洗，
 * 无衣橱时模型输出纯文本槽位。模型 JSON 不符合任何已知契约时走 fallback。
 */
async function generateOutfit(
  input: OutfitInspirationRequest,
  closet: WardrobeItem[],
  useCloset: boolean,
): Promise<OutfitInspirationResult & { source: "doubao" | "fallback" }> {
  const summaries = useCloset ? closet.map(toWardrobeSummary) : undefined;
  const parsed = await callDoubao(buildDoubaoOutfitUserPrompt(input, summaries));
  if (parsed === null) {
    return FALLBACK_RESULT;
  }

  const normalized = normalizeLegacyAiOutput(parsed);
  if (!normalized) {
    return FALLBACK_RESULT;
  }

  const cleaned = useCloset ? sanitizeLooks(normalized, closet) : normalized;
  return { ...cleaned, source: "doubao" };
}

// --- POST 处理 ---
export async function POST(request: Request) {
  // 穿搭灵感会读取用户衣橱，必须登录
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const input = normalizeRequest(payload);
  const validationError = validateRequest(input);
  if (validationError) {
    return NextResponse.json({ success: false, error: validationError }, { status: 400 });
  }

  console.info("[outfit-inspiration] request validated", {
    season: input.season,
    scene: input.scene,
    occasion: input.occasion,
    mood: input.mood,
  });

  // 衣橱读取失败不应阻断生成：异常时按"空衣橱"走 V1
  let closet: WardrobeItem[] = [];
  try {
    closet = await listUserWardrobeItems(user.uid);
  } catch (error) {
    console.warn("[outfit-inspiration] load wardrobe failed, falling back to non-closet mode", error);
  }

  const useCloset = input.useWardrobe !== false && closet.length > 0;
  const result = await generateOutfit(input, closet, useCloset);

  // --- 成功或失败区分 ---
  if (result.source === "doubao") {
    return NextResponse.json({
      success: true,
      data: result,
      source: "doubao",
    });
  } else {
    return NextResponse.json({
      success: false,
      error: "AI_GENERATION_FAILED",
      data: result,
      source: "fallback",
    });
  }
}
