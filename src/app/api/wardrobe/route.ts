import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import {
  createUserWardrobeItem,
  inferColorSeason,
  listUserWardrobeItems,
  normalizeCategory,
  normalizeSeasonTags,
} from "@/lib/server/wardrobe";
import type { WardrobeItemInput } from "@/lib/server/wardrobe";
import { isClothingCategory, type WardrobeSeasonTag } from "@/lib/wardrobe-types";

export const runtime = "nodejs";

function asString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

// 由主色推算色彩季型（落库用）：见 lib/server/wardrobe.ts 的 inferColorSeason

export async function GET() {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const items = await listUserWardrobeItems(user.uid);
  return NextResponse.json({ success: true, items });
}

export async function POST(request: Request) {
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

  const root = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};

  const category = normalizeCategory(root.category);
  // 适穿天气可多选；前端校验至少 1 个，后端容错：空时回落 universal
  const seasons = normalizeSeasonTags(root.seasonTag);
  const seasonTag: WardrobeSeasonTag[] = seasons.length > 0 ? seasons : ["universal"];
  const name = asString(root.name);
  const colorHex = /^#[0-9A-Fa-f]{6}$/.test(asString(root.colorHex)) ? asString(root.colorHex) : "";
  const imageUrl = asString(root.imageUrl);
  const material = asString(root.material);
  const occasions = asStringList(root.occasions);

  if (!name || !category || !colorHex || !imageUrl) {
    return NextResponse.json({ success: false, error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  // 服装类（上装/下装/外套）材质必选：材质决定薄厚，是穿搭 AI 判断天气适配的关键
  if (isClothingCategory(category) && !material) {
    return NextResponse.json({ success: false, error: "MISSING_MATERIAL" }, { status: 400 });
  }

  const colorSeason = await inferColorSeason(colorHex);
  const input: WardrobeItemInput = { name, category, colorHex, colorSeason, seasonTag, imageUrl, material, occasions };
  const id = await createUserWardrobeItem(user.uid, input);

  return NextResponse.json({ success: true, id });
}
