export interface PersistedDraftMedia {
  url: string;
  alt: string;
  mimeType?: string;
  width?: number;
  height?: number;
}

export interface CommunityPublishDraft {
  version: 1;
  uid: string;
  title: string;
  content: string;
  tags: string[];
  isAiGenerated: boolean;
  allowRecreation: boolean;
  uploadedMedia: PersistedDraftMedia[];
  hadPendingLocalFiles: boolean;
  updatedAt: string;
}

const DRAFT_STORAGE_PREFIX = "cs:publish:draft:v1:";

function isSafePersistedDraftUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 500) {
    return false;
  }
  if (/^(blob:|data:|file:|javascript:|vbscript:)/i.test(value)) {
    return false;
  }
  if (value.startsWith("/api/community/media/")) {
    return true;
  }
  if (value.startsWith("/") && !value.startsWith("//")) {
    return true;
  }
  return value.startsWith("https://");
}

function getDraftStorageKey(uid: string): string {
  return `${DRAFT_STORAGE_PREFIX}${uid}`;
}

export function sanitizeDraftMediaList(media: PersistedDraftMedia[]): PersistedDraftMedia[] {
  return media
    .filter((item) => item && typeof item.url === "string" && isSafePersistedDraftUrl(item.url))
    .slice(0, 9)
    .map((item) => ({
      url: item.url.trim(),
      alt: (item.alt || "穿搭图片").slice(0, 160),
      mimeType: item.mimeType,
      width: item.width,
      height: item.height,
    }));
}

export function loadPublishDraft(uid: string | null | undefined): CommunityPublishDraft | null {
  if (!uid || typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(uid));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CommunityPublishDraft>;
    if (!parsed || parsed.version !== 1 || parsed.uid !== uid) {
      return null;
    }
    return {
      version: 1,
      uid,
      title: typeof parsed.title === "string" ? parsed.title.slice(0, 120) : "",
      content: typeof parsed.content === "string" ? parsed.content.slice(0, 5000) : "",
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 10)
        : [],
      isAiGenerated: Boolean(parsed.isAiGenerated),
      allowRecreation: Boolean(parsed.allowRecreation),
      uploadedMedia: Array.isArray(parsed.uploadedMedia)
        ? sanitizeDraftMediaList(parsed.uploadedMedia)
        : [],
      hadPendingLocalFiles: Boolean(parsed.hadPendingLocalFiles),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function savePublishDraft(uid: string | null | undefined, draft: Omit<CommunityPublishDraft, "version" | "uid" | "updatedAt">): void {
  if (!uid || typeof window === "undefined") {
    return;
  }
  const hasContent =
    draft.title.trim().length > 0 ||
    draft.content.trim().length > 0 ||
    draft.tags.length > 0 ||
    draft.uploadedMedia.length > 0 ||
    draft.hadPendingLocalFiles;

  if (!hasContent) {
    clearPublishDraft(uid);
    return;
  }

  const sanitized: CommunityPublishDraft = {
    version: 1,
    uid,
    title: draft.title.slice(0, 120),
    content: draft.content.slice(0, 5000),
    tags: draft.tags.slice(0, 10),
    isAiGenerated: Boolean(draft.isAiGenerated),
    allowRecreation: Boolean(draft.allowRecreation),
    uploadedMedia: sanitizeDraftMediaList(draft.uploadedMedia),
    hadPendingLocalFiles: Boolean(draft.hadPendingLocalFiles),
    updatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(getDraftStorageKey(uid), JSON.stringify(sanitized));
  } catch {
    // Ignore quota errors cleanly; never break typing UX.
  }
}

export function clearPublishDraft(uid: string | null | undefined): void {
  if (!uid || typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(getDraftStorageKey(uid));
  } catch {
    // Ignore storage cleanup errors.
  }
}
