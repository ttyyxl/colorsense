import crypto from "node:crypto";
import { z } from "zod";
import {
  DEFAULT_CREATOR_PERSONA,
  DEFAULT_PRIVACY_SETTINGS,
  type AnalyticsTimeRange,
  type CommunityFeedQuery,
  type FeedTab,
  type PostSourceType,
  type PublicProfileField,
} from "./types";

const SEASON_ENUM = ["spring", "summer", "autumn", "winter"] as const;
const PUBLIC_FIELD_ENUM: readonly PublicProfileField[] = [
  "bio",
  "seasonType",
  "colorPalette",
  "positioning",
  "visualPreferences",
  "stats",
];

/**
 * 校验可公开展示的媒体 / 头像 URL：
 * - 拒绝 javascript: / data: / vbscript: 等危险协议
 * - 拒绝携带私有签名参数（signature / token / X-Amz-Signature / sign）的临时私有 URL
 * - 允许站内相对路径（以 `/` 开头）或合法 https:// / http:// 公网链接
 */
export function isSafePublicMediaUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 1000) {
    return false;
  }
  if (/^(javascript|data|vbscript|file):/i.test(value)) {
    return false;
  }
  const hasSignedQuery = /[?&](token|signature|sign|x-amz-signature|q-signature|ossaccesskeyid)=/i.test(value);
  if (hasSignedQuery) {
    return false;
  }
  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** 清理控制字符与潜在危险 HTML 标记字符（纯文本存储与安全渲染）。 */
export function sanitizePlainText(input: string, maxLength = 2000): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[<>]/g, (ch) => (ch === "<" ? "＜" : "＞"))
    .trim()
    .slice(0, maxLength);
}

export function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function stablePayloadHash(payload: unknown): string {
  const canonical = JSON.stringify(sortKeysDeep(payload));
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortKeysDeep(record[key]);
    }
    return sorted;
  }
  return value;
}

const safeMediaUrlSchema = z
  .string()
  .trim()
  .refine(isSafePublicMediaUrl, { message: "媒体地址不合法或包含私有签名参数，不允许作为公开图片。" });

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, "色值必须为 #RRGGBB 格式");

export const profilePatchSchema = z
  .object({
    nickname: z.string().trim().min(1, "昵称不能为空").max(40, "昵称最多 40 个字符").optional(),
    bio: z.string().trim().max(300, "个人简介最多 300 个字符").optional(),
    avatarUrl: z
      .union([z.literal(""), safeMediaUrlSchema])
      .optional(),
    personaSkipped: z.boolean().optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .strict();

export const creatorPersonaFieldsSchema = z.object({
  positioning: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  customPositioning: z.string().trim().max(40).optional(),
  audienceGoals: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  customAudienceGoal: z.string().trim().max(40).optional(),
  visualPreferences: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  customVisualPreference: z.string().trim().max(40).optional(),
  compositionPreference: z.string().trim().max(60).optional(),
  copyTone: z.string().trim().max(40).optional(),
  copyLanguage: z.string().trim().max(30).optional(),
  copyLength: z.enum(["short", "medium", "long"]).optional(),
  commonWords: z.array(z.string().trim().min(1).max(24)).max(20).default([]),
  forbiddenWords: z.array(z.string().trim().min(1).max(24)).max(20).default([]),
  publishPlatforms: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  defaultSpec: z.string().trim().max(40).optional(),
  defaultDisplayMode: z.string().trim().max(40).optional(),
});

export const creatorPersonaCreateSchema = z
  .object({
    name: z.string().trim().min(1, "人设名称不能为空").max(40, "人设名称最多 40 个字符"),
    description: z.string().trim().max(200, "人设说明最多 200 个字符").default(""),
    persona: creatorPersonaFieldsSchema.default(() => ({ ...DEFAULT_CREATOR_PERSONA })),
    isDefault: z.boolean().optional(),
    setActive: z.boolean().optional(),
  })
  .strict();

export const creatorPersonaPatchSchema = z
  .object({
    name: z.string().trim().min(1, "人设名称不能为空").max(40, "人设名称最多 40 个字符").optional(),
    description: z.string().trim().max(200, "人设说明最多 200 个字符").optional(),
    persona: creatorPersonaFieldsSchema.optional(),
    isDefault: z.boolean().optional(),
    setActive: z.boolean().optional(),
  })
  .strict();

export const personaPutSchema = z.object({
  personaSkipped: z.boolean().optional(),
  persona: creatorPersonaFieldsSchema.optional(),
  privacySettings: z
    .object({
      noFace: z.boolean().default(DEFAULT_PRIVACY_SETTINGS.noFace),
      preserveSkinTone: z.boolean().default(DEFAULT_PRIVACY_SETTINGS.preserveSkinTone),
      noUnauthorizedPortrait: z.boolean().default(DEFAULT_PRIVACY_SETTINGS.noUnauthorizedPortrait),
      publicFields: z
        .array(z.enum(PUBLIC_FIELD_ENUM as [PublicProfileField, ...PublicProfileField[]]))
        .default([...DEFAULT_PRIVACY_SETTINGS.publicFields]),
    })
    .optional(),
});

export const postMediaSchema = z.object({
  url: safeMediaUrlSchema,
  alt: z.string().trim().max(160).default("穿搭图片"),
  order: z.number().int().min(0).max(20).default(0),
  width: z.number().int().positive().max(10000).optional(),
  height: z.number().int().positive().max(10000).optional(),
  isAiGenerated: z.boolean().optional(),
});

export const outfitItemSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(32),
  colorHex: hexColorSchema.optional(),
  seasonTag: z.string().trim().max(24).optional(),
  owned: z.boolean().default(false),
  wardrobeItemId: z.string().trim().max(80).optional(),
});

export const createPostSchema = z
  .object({
    title: z.string().trim().min(1, "标题不能为空").max(120, "标题最多 120 个字符").optional(),
    content: z.string().trim().max(5000, "正文最多 5000 个字符").default(""),
    media: z.array(postMediaSchema).max(9, "最多上传 9 张图片").default([]),
    adaptedSeasons: z.array(z.enum(SEASON_ENUM)).max(4).default([]),
    seasonType: z.string().trim().max(24).optional(),
    colorPalette: z.array(hexColorSchema).max(8).default([]),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
    scenes: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
    styles: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
    outfitItems: z.array(outfitItemSchema).max(20).default([]),
    sourceType: z.enum(["manual", "ai_draft", "canvas_snapshot", "legacy"] as [PostSourceType, ...PostSourceType[]]).default("manual"),
    sourceId: z.string().trim().max(120).optional(),
    sourceVersion: z.string().trim().max(64).optional(),
    isAiGenerated: z.boolean().default(false),
    aiLabel: z.string().trim().max(60).optional(),
    allowRecreation: z.boolean().default(false),
    userConfirmed: z.boolean(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .refine((data) => data.content.length > 0 || data.media.length > 0, {
    message: "请填写正文内容或至少上传 1 张图片。",
    path: ["content"],
  });

export const patchPostSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    content: z.string().trim().max(5000).optional(),
    media: z.array(postMediaSchema).max(9).optional(),
    adaptedSeasons: z.array(z.enum(SEASON_ENUM)).max(4).optional(),
    colorPalette: z.array(hexColorSchema).max(8).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    scenes: z.array(z.string().trim().min(1).max(24)).max(6).optional(),
    styles: z.array(z.string().trim().min(1).max(24)).max(6).optional(),
    outfitItems: z.array(outfitItemSchema).max(20).optional(),
    allowRecreation: z.boolean().optional(),
    visibility: z.enum(["hidden", "visible"]).optional(),
  })
  .strict();

export const createCommentSchema = z.object({
  content: z.string().trim().min(1, "评论内容不能为空").max(1000, "评论最多 1000 个字符"),
  parentId: z.string().uuid("父评论 ID 格式无效").nullable().optional(),
});

export const favoritePutSchema = z.object({
  sceneCategory: z.string().trim().min(1).max(32).default("日常"),
  styleCategory: z.string().trim().min(1).max(32).default("通用"),
  note: z.string().trim().max(200).default(""),
});

export const createReportSchema = z.object({
  targetType: z.enum(["post", "comment", "user"]),
  targetId: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(2, "请选择或填写举报原因").max(80),
  detail: z.string().trim().max(500).default(""),
});

export const createAppealSchema = z.object({
  postId: z.string().uuid("帖子 ID 无效"),
  reason: z.string().trim().min(4, "申诉理由至少 4 个字符").max(800),
});

export const reviewPostSchema = z.object({
  decision: z.enum(["approve", "reject", "remove", "restore"]),
  reason: z.string().trim().min(1, "请填写审核/处置原因").max(500),
});

export const resolveReportSchema = z.object({
  decision: z.enum(["dismiss", "remove_target"]),
  note: z.string().trim().min(1, "请填写处理说明").max(500),
});

export const resolveAppealSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().min(1, "请填写申诉处理说明").max(500),
});

export const markNotificationsReadSchema = z.object({
  notificationIds: z.array(z.string().uuid()).max(100).optional(),
  markAll: z.boolean().optional(),
});

export const recreationEventSchema = z.object({
  dedupeKey: z.string().trim().min(4).max(128),
  actorUid: z.string().trim().min(1).max(128).optional(),
  recreationId: z.string().trim().max(128).optional(),
});

const VALID_ANALYTICS_RANGES: readonly AnalyticsTimeRange[] = ["7d", "30d", "90d", "all"];

export function parseAnalyticsRange(
  raw: string | null | undefined,
): { ok: true; range: AnalyticsTimeRange } | { ok: false; error: "INVALID_RANGE" } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { ok: true, range: "30d" };
  }
  const normalized = raw.trim().toLowerCase() as AnalyticsTimeRange;
  if (!VALID_ANALYTICS_RANGES.includes(normalized)) {
    return { ok: false, error: "INVALID_RANGE" };
  }
  return { ok: true, range: normalized };
}

const VALID_FEEDS: readonly FeedTab[] = ["recommended", "same_season", "latest", "hot", "following"];

export function parseFeedQuery(searchParams: URLSearchParams): { ok: true; query: CommunityFeedQuery } | { ok: false; error: string } {
  const feedParam = (searchParams.get("feed") ?? "recommended").trim() as FeedTab;
  if (!VALID_FEEDS.includes(feedParam)) {
    return { ok: false, error: "INVALID_FEED" };
  }

  const limitRaw = searchParams.get("limit");
  let limit = 12;
  if (limitRaw !== null && limitRaw !== "") {
    const parsed = Number(limitRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
      return { ok: false, error: "INVALID_LIMIT" };
    }
    limit = parsed;
  }

  const cursorRaw = searchParams.get("cursor");
  let cursor = 0;
  if (cursorRaw !== null && cursorRaw !== "") {
    const parsed = Number(cursorRaw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { ok: false, error: "INVALID_CURSOR" };
    }
    cursor = parsed;
  }

  const season = searchParams.get("season")?.trim() || undefined;
  if (season && !(SEASON_ENUM as readonly string[]).includes(season)) {
    return { ok: false, error: "INVALID_SEASON" };
  }

  const algorithmParam = searchParams.get("algorithm")?.trim();
  const algorithm = algorithmParam === "v1" ? "v1" : "v2";

  return {
    ok: true,
    query: {
      feed: feedParam,
      keyword: searchParams.get("keyword")?.trim() || undefined,
      author: searchParams.get("author")?.trim() || undefined,
      tag: searchParams.get("tag")?.trim() || undefined,
      color: searchParams.get("color")?.trim() || undefined,
      season,
      scene: searchParams.get("scene")?.trim() || undefined,
      style: searchParams.get("style")?.trim() || undefined,
      aiOnly: searchParams.get("aiOnly") === "true",
      cursor,
      limit,
      algorithm,
    },
  };
}
