import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import {
  deleteUserWardrobeItem,
  inferColorSeason,
  listUserWardrobeItems,
  normalizeCategory,
  normalizeSeasonTags,
  TABLE,
} from "@/lib/server/wardrobe";
import { byId, byUser, pgUpdate, type Filter } from "@/lib/server/pg";
import { isClothingCategory } from "@/lib/wardrobe-types";

export const runtime = "nodejs";

function asString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

/** 编辑单品信息：名称/品类/主色/适穿天气/材质/场合，越权返回 404。 */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = params;
  if (!id) {
    return NextResponse.json({ success: false, error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const root = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  const hasName = root.name !== undefined;
  const hasCategory = root.category !== undefined;
  const hasColorHex = root.colorHex !== undefined;
  const hasSeason = root.seasonTag !== undefined;
  const hasMaterial = root.material !== undefined;
  const hasOccasions = root.occasions !== undefined;
  if (!hasName && !hasCategory && !hasColorHex && !hasSeason && !hasMaterial && !hasOccasions) {
    return NextResponse.json({ success: false, error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const name = asString(root.name);
  const category = normalizeCategory(root.category);
  const colorHex = /^#[0-9A-Fa-f]{6}$/.test(asString(root.colorHex)) ? asString(root.colorHex) : "";
  const seasonTags = normalizeSeasonTags(root.seasonTag);
  const material = asString(root.material);
  const occasions = asStringList(root.occasions);
  if (hasName && !name) {
    return NextResponse.json({ success: false, error: "INVALID_NAME" }, { status: 400 });
  }
  if (hasCategory && !category) {
    return NextResponse.json({ success: false, error: "INVALID_CATEGORY" }, { status: 400 });
  }
  if (hasColorHex && !colorHex) {
    return NextResponse.json({ success: false, error: "INVALID_COLOR_HEX" }, { status: 400 });
  }
  // 适穿天气多选：传了就必须至少 1 个合法值
  if (hasSeason && seasonTags.length === 0) {
    return NextResponse.json({ success: false, error: "INVALID_SEASON_TAG" }, { status: 400 });
  }

  // 取原记录，确认品类归属与材质必填校验
  const items = await listUserWardrobeItems(user.uid);
  const item = items.find((row) => row.id === id);
  if (!item) {
    return NextResponse.json({ success: false, error: "NOT_FOUND" }, { status: 404 });
  }

  const nextCategory = hasCategory && category ? category : item.category;
  const isClothing = isClothingCategory(nextCategory);
  const nextMaterial = hasMaterial ? material : item.material;
  const nextSeason = hasSeason ? seasonTags : item.seasonTag;
  if (isClothing && !nextMaterial) {
    return NextResponse.json({ success: false, error: "MISSING_MATERIAL" }, { status: 400 });
  }
  if (!Array.isArray(nextSeason) || nextSeason.length === 0) {
    return NextResponse.json({ success: false, error: "INVALID_SEASON_TAG" }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (hasName) patch.name = name;
  if (hasCategory) patch.category = nextCategory;
  if (hasSeason) patch.wearable_weather = seasonTags;
  if (hasMaterial) patch.material = material;
  if (hasOccasions) patch.occasions = occasions;
  // 改主色：重算色彩季型落库（推理服务不可用时落空串，不阻塞保存）
  if (hasColorHex) {
    patch.color_hex = colorHex;
    patch.color_season = await inferColorSeason(colorHex);
  }

  const filters: Filter[] = [...byId(id), byUser(user.uid)];
  const updated = await pgUpdate<{ id: string }>(TABLE, filters, patch, { select: "id" });

  if (updated.length === 0) {
    return NextResponse.json({ success: false, error: "NOT_FOUND" }, { status: 404 });
  }
  return NextResponse.json({ success: true, id });
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = params;
  if (!id) {
    return NextResponse.json({ success: false, error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  // user_id 过滤已内置于删除条件，越权删除返回 404 而非泄露存在性
  const deleted = await deleteUserWardrobeItem(id, user.uid);
  if (!deleted) {
    return NextResponse.json({ success: false, error: "NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({ success: true, id });
}
