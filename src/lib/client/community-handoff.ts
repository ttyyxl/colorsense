"use client";

/**
 * B01：工作台 → 社区的一次性图文接力。
 * 文案、标题与话题写入 sessionStorage（刷新后仍可恢复）；图片以 File 形式只保留在当前页面内存中，
 * 客户端路由跳转后由发布页取出，走社区媒体的正常上传流程。
 * 不承担草稿系统（草稿属于 B05）。
 */

export const COMMUNITY_HANDOFF_KEY = "colorsense:community-compose-handoff";

const MAX_TITLE_LENGTH = 120;
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 24;

export interface CommunityHandoff {
  content: string;
  title: string;
  tags: string[];
}

export interface CommunityHandoffMeta {
  title?: string;
  tags?: string[];
}

interface HandoffPayload {
  version: 1;
  content: string;
  title?: string;
  tags?: string[];
}

/** 待接力的图片，仅在当前页面内存中停留，读取后立即清空。 */
let pendingImages: File[] = [];

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/^#+/, "").trim().slice(0, MAX_TAG_LENGTH);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    tags.push(clean);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

export function parseCommunityHandoff(raw: string | null): CommunityHandoff | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HandoffPayload>;
    if (parsed.version !== 1 || typeof parsed.content !== "string") return null;
    const content = parsed.content.trim();
    if (!content) return null;
    const title = typeof parsed.title === "string" ? parsed.title.trim().slice(0, MAX_TITLE_LENGTH) : "";
    return { content, title, tags: normalizeTags(parsed.tags) };
  } catch {
    return null;
  }
}

/** 写入接力文案、标题、话题与待发布图片；存储不可用或文案为空时返回 false，由调用方降级为手动复制。 */
export function writeCommunityHandoff(
  content: string,
  images: File[] = [],
  meta: CommunityHandoffMeta = {},
): boolean {
  const trimmed = content.trim();
  if (!trimmed || typeof window === "undefined") return false;
  try {
    const payload: HandoffPayload = {
      version: 1,
      content: trimmed,
      title: typeof meta.title === "string" ? meta.title.trim().slice(0, MAX_TITLE_LENGTH) : "",
      tags: normalizeTags(meta.tags),
    };
    window.sessionStorage.setItem(COMMUNITY_HANDOFF_KEY, JSON.stringify(payload));
    pendingImages = images.slice(0, 9);
    return true;
  } catch {
    return false;
  }
}

/** 取出待发布图片，读取后立即清空，避免重复带入。 */
export function consumeCommunityHandoffImages(): File[] {
  const images = pendingImages;
  pendingImages = [];
  return images;
}

/** 读取后立即删除，刷新页面不会重复带入；任何异常都只返回 null。 */
export function consumeCommunityHandoff(): CommunityHandoff | null {
  if (typeof window === "undefined") return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(COMMUNITY_HANDOFF_KEY);
    window.sessionStorage.removeItem(COMMUNITY_HANDOFF_KEY);
  } catch {
    return null;
  }
  return parseCommunityHandoff(raw);
}
