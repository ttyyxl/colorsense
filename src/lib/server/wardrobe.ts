/**
 * 衣橱单体的服务端数据访问层（仅可在 Node 运行时使用）。
 *
 * 表结构：cs_wardrobe_items（列名 snake_case，与队友的 cs_* 表约定一致）。
 * 本文件负责 DB 行（snake_case）与前端类型（camelCase）之间的映射。
 */
import type { WardrobeCategory, WardrobeItem, WardrobeSeasonTag } from "@/lib/wardrobe-types";
import {
  SEASON_TAGS,
  WARDROBE_CATEGORIES,
} from "@/lib/wardrobe-types";
import { byId, byUser, pgDelete, pgInsert, pgSelect, type Filter } from "./pg";

export const TABLE = "cs_wardrobe_items";

export interface WardrobeRow {
  id: string;
  user_id: string;
  name: string;
  category: string;
  color_hex: string;
  // 色彩季型：由主色推算后落库（spring/summer/autumn/winter/universal），空串表示未算出
  color_season: string | null;
  // 语义为「适穿天气」（用户上传时多选），不再是色彩季型
  wearable_weather: string[];
  image_url: string;
  material: string | null;
  occasions: string[] | null;
  created_at: string;
  updated_at: string;
}

function isCategory(value: unknown): value is WardrobeCategory {
  return typeof value === "string" && (WARDROBE_CATEGORIES as readonly string[]).includes(value);
}

function asIso(value: unknown) {
  return typeof value === "string" ? value : new Date().toISOString();
}

function toWardrobeItem(row: WardrobeRow): WardrobeItem {
  return {
    id: row.id,
    name: row.name ?? "",
    category: isCategory(row.category) ? row.category : "accessories",
    colorHex: /^#[0-9A-Fa-f]{6}$/.test(row.color_hex) ? row.color_hex : "#000000",
    colorSeason: typeof row.color_season === "string" ? row.color_season : "",
    seasonTag: Array.isArray(row.wearable_weather)
      ? row.wearable_weather.filter((tag): tag is WardrobeSeasonTag => isSeasonTag(tag))
      : [],
    imageUrl: row.image_url ?? "",
    material: typeof row.material === "string" ? row.material : "",
    occasions: Array.isArray(row.occasions) ? row.occasions.filter((o) => typeof o === "string") : [],
    createdAt: asIso(row.created_at),
  };
}

/** 校验外部输入的 category / seasonTag，非法时返回 null。 */
/** 校验外部输入的 seasonTag，非法时返回 null。 */
export function isSeasonTag(value: unknown): value is WardrobeSeasonTag {
  return typeof value === "string" && (SEASON_TAGS as readonly string[]).includes(value);
}

export function normalizeCategory(value: unknown): WardrobeCategory | null {
  return isCategory(value) ? value : null;
}

/** 校验并归一化 color_season（允许空串，表示未推算）。 */
export function normalizeColorSeason(value: unknown): string {
  return typeof value === "string" && (SEASON_TAGS as readonly string[]).includes(value) ? value : "";
}

export function normalizeSeasonTag(value: unknown): WardrobeSeasonTag | null {
  return isSeasonTag(value) ? value : null;
}

/** 由主色推算色彩季型（落库用）。推理服务不可用时返回空串，不阻塞写入。 */
export async function inferColorSeason(colorHex: string): Promise<string> {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.INFERENCE_SERVICE_URL ?? "http://localhost:8000";
  try {
    const response = await fetch(`${base}/color-to-season`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hex: colorHex }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) return "";
    const data = (await response.json()) as { season?: string };
    const season = typeof data.season === "string" ? data.season : "";
    return (SEASON_TAGS as readonly string[]).includes(season) ? season : "";
  } catch {
    return "";
  }
}

/** 校验适穿天气数组：去重后只保留合法枚举值，返回去重后的新数组。 */
export function normalizeSeasonTags(value: unknown): WardrobeSeasonTag[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<WardrobeSeasonTag>();
  for (const item of value) {
    if (isSeasonTag(item)) seen.add(item);
  }
  return Array.from(seen);
}

export async function listUserWardrobeItems(userId: string): Promise<WardrobeItem[]> {
  const rows = await pgSelect<WardrobeRow>(TABLE, {
    filters: [byUser(userId)],
    order: "created_at.desc",
  });
  return rows.map((row) => toWardrobeItem(row));
}

export interface WardrobeItemInput {
  name: string;
  category: WardrobeCategory;
  colorHex: string;
  colorSeason: string;
  // 适穿天气：可多选，至少 1 个（前端校验，后端 POST/PATCH 也会校验）
  seasonTag: WardrobeSeasonTag[];
  imageUrl: string;
  material: string;
  occasions: string[];
}

export async function createUserWardrobeItem(
  userId: string,
  input: WardrobeItemInput,
): Promise<string> {
  const rows = await pgInsert<{ id: string }>(
    TABLE,
    {
      user_id: userId,
      name: input.name,
      category: input.category,
      color_hex: input.colorHex,
      color_season: input.colorSeason || null,
      wearable_weather: input.seasonTag,
      image_url: input.imageUrl,
      material: input.material,
      occasions: input.occasions,
    },
    { select: "id" },
  );

  return rows[0]?.id ?? "";
}

export async function deleteUserWardrobeItem(id: string, userId: string): Promise<boolean> {
  const filters: Filter[] = [...byId(id), byUser(userId)];
  const deleted = await pgDelete<{ id: string }>(TABLE, filters);
  return deleted.length > 0;
}
