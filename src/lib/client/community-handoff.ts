"use client";

/**
 * B01：工作台 → 社区的一次性文案接力。
 * 只传递文本，不传递图片，也不承担草稿系统（草稿属于 B05）。
 */

export const COMMUNITY_HANDOFF_KEY = "colorsense:community-compose-handoff";

interface HandoffPayload {
  version: 1;
  content: string;
}

export function parseCommunityHandoff(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HandoffPayload>;
    if (parsed.version !== 1 || typeof parsed.content !== "string") return null;
    const content = parsed.content.trim();
    return content ? content : null;
  } catch {
    return null;
  }
}

/** 写入接力文案；存储不可用或文案为空时返回 false，由调用方降级为手动复制。 */
export function writeCommunityHandoff(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed || typeof window === "undefined") return false;
  try {
    const payload: HandoffPayload = { version: 1, content: trimmed };
    window.sessionStorage.setItem(COMMUNITY_HANDOFF_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/** 读取后立即删除，刷新页面不会重复带入；任何异常都只返回 null。 */
export function consumeCommunityHandoff(): string | null {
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
