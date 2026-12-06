import { SEASONS, type SeasonType } from "@/lib/seasons";
import type {
  CommunityFeedQuery,
  CommunityPostRecord,
  RankingBreakdown,
} from "./types";

/**
 * V1 基线推荐权重（文档化可解释初值）：
 * - seasonPaletteSimilarity: 0.30（显式适配季型与色盘匹配）
 * - preferenceMatch: 0.25（用户风格/场景/色彩偏好命中）
 * - contentQuality: 0.15（标题、正文、多图、结构化单品完整度）
 * - engagementHeat: 0.20（有效互动加权，防单次刷量）
 * - freshness: 0.10（时间新鲜度衰减）
 */
export const V1_RANKING_WEIGHTS = {
  seasonPaletteSimilarity: 0.30,
  preferenceMatch: 0.25,
  contentQuality: 0.15,
  engagementHeat: 0.20,
  freshness: 0.10,
} as const;

export const V2_RANKING_WEIGHTS = {
  seasonPaletteSimilarity: 0.28,
  preferenceMatch: 0.27,
  contentQuality: 0.17,
  engagementHeat: 0.18,
  freshness: 0.10,
} as const;

export interface ViewerRankingContext {
  uid?: string;
  seasonType: SeasonType | null;
  colorPalette: string[];
  stylePreferences: string[];
  favoriteColors: string[];
  dailyScene: string | null;
}

const COLOR_KEYWORD_HEX_MAP: Array<{ keywords: string[]; hexPrefixes: string[] }> = [
  { keywords: ["红", "red", "酒红", "砖红", "玫红"], hexPrefixes: ["#ef", "#fe", "#f8", "#99", "#dc", "#a8", "#7a"] },
  { keywords: ["蓝", "blue", "雾霾蓝", "藏蓝", "天蓝", "钴蓝"], hexPrefixes: ["#bf", "#60", "#25", "#1e", "#b0", "#b8", "#2e", "#24", "#26", "#00", "#16"] },
  { keywords: ["绿", "green", "薄荷", "橄榄", "墨绿"], hexPrefixes: ["#bb", "#4a", "#05", "#14", "#c8", "#6b", "#a8"] },
  { keywords: ["紫", "purple", "薰衣草", "葡萄"], hexPrefixes: ["#dd", "#a7", "#7c", "#4c", "#d4", "#d9"] },
  { keywords: ["粉", "pink", "裸粉", "甜粉"], hexPrefixes: ["#fb", "#f9", "#ec", "#9d", "#ff", "#e8", "#f3", "#f0"] },
  { keywords: ["黄", "金", "yellow", "奶油", "驼", "焦糖", "暖棕", "大地"], hexPrefixes: ["#fe", "#fd", "#ca", "#85", "#c4", "#8b", "#c9", "#f2", "#b4"] },
  { keywords: ["白", "米", "white", "ivory"], hexPrefixes: ["#ff", "#f5", "#f6", "#ea", "#f8"] },
  { keywords: ["黑", "灰", "black", "gray"], hexPrefixes: ["#11", "#1a", "#00", "#d1", "#a7", "#b5"] },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) {
    return null;
  }
  const int = Number.parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

function colorSimilarity(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) {
    return 0;
  }
  const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const maxDist = Math.hypot(255, 255, 255);
  return Math.max(0, 1 - dist / maxDist);
}

function computeSeasonPaletteSimilarity(
  post: CommunityPostRecord,
  viewer: ViewerRankingContext,
  algorithm: "v1" | "v2",
): number | null {
  const hasViewerSeason = Boolean(viewer.seasonType);
  const postAdapted = post.adaptedSeasons;
  if (!hasViewerSeason && viewer.colorPalette.length === 0) {
    // 无诊断冷启动：缺失特征，交给权重重归一化处理（不把未知当作负面季型）
    return null;
  }

  let score = 0;
  let factors = 0;

  if (viewer.seasonType) {
    factors += 1;
    if (postAdapted.includes(viewer.seasonType)) {
      score += 1;
    } else if (postAdapted.length === 0) {
      // 未标适配季型的历史帖给中性冷启动分，不惩罚
      score += 0.45;
    } else {
      // 允许跨季型探索：给予非零基础分
      score += algorithm === "v2" ? 0.25 : 0.15;
    }
  }

  const viewerPalette =
    viewer.colorPalette.length > 0
      ? viewer.colorPalette
      : viewer.seasonType
        ? SEASONS[viewer.seasonType].palette
        : [];

  if (viewerPalette.length > 0 && post.colorPalette.length > 0) {
    factors += 1;
    let bestAvg = 0;
    for (const pHex of post.colorPalette) {
      let best = 0;
      for (const vHex of viewerPalette) {
        best = Math.max(best, colorSimilarity(pHex, vHex));
      }
      bestAvg += best;
    }
    score += bestAvg / post.colorPalette.length;
  }

  return factors > 0 ? Math.min(1, score / factors) : null;
}

function computePreferenceMatch(post: CommunityPostRecord, viewer: ViewerRankingContext): number | null {
  const prefs = [...viewer.stylePreferences, ...(viewer.dailyScene ? [viewer.dailyScene] : [])]
    .map((v) => v.toLowerCase())
    .filter(Boolean);

  if (prefs.length === 0 && viewer.favoriteColors.length === 0) {
    return null;
  }

  const haystack = [
    post.title,
    post.content,
    ...post.tags,
    ...post.scenes,
    ...post.styles,
  ]
    .join(" ")
    .toLowerCase();

  let hits = 0;
  let total = 0;

  for (const pref of prefs) {
    total += 1;
    if (haystack.includes(pref)) {
      hits += 1;
    }
  }

  for (const favHex of viewer.favoriteColors) {
    total += 1;
    if (post.colorPalette.some((pHex) => colorSimilarity(pHex, favHex) >= 0.78)) {
      hits += 1;
    }
  }

  return total > 0 ? Math.min(1, hits / Math.min(total, 4)) : null;
}

function computeContentQuality(post: CommunityPostRecord, algorithm: "v1" | "v2"): number {
  let score = 0;
  if (post.title.trim().length >= 3) score += 0.2;
  if (post.content.trim().length >= 20) score += 0.25;
  else if (post.content.trim().length > 0) score += 0.12;
  // 历史纯文字帖不因缺图被一律排除，但有实拍/多图或结构化单品可获完整度加分
  if (post.media.length >= 2) score += 0.25;
  else if (post.media.length === 1) score += 0.18;
  else if (post.sourceType === "legacy") score += 0.12;

  if (post.tags.length > 0) score += 0.1;
  if (post.colorPalette.length > 0) score += 0.1;
  if (algorithm === "v2" && post.outfitItems.length > 0) score += 0.1;
  else if (algorithm === "v1" && (post.scenes.length > 0 || post.styles.length > 0)) score += 0.1;

  return Math.min(1, Number(score.toFixed(4)));
}

export function computeEngagementHeat(post: CommunityPostRecord, nowMs: number): number {
  const rawEngagement =
    post.likeCount * 1.5 +
    post.commentCount * 2.5 +
    post.favoriteCount * 3.0 +
    post.recreationCount * 4.0 +
    Math.min(post.viewCount, 500) * 0.05;

  const normalized = Math.min(1, Math.log1p(rawEngagement) / Math.log1p(120));
  const publishedMs = new Date(post.publishedAt ?? post.createdAt).getTime();
  const ageHours = Number.isFinite(publishedMs) ? Math.max(0, (nowMs - publishedMs) / 3_600_000) : 72;
  const gravity = 1 / Math.pow(1 + ageHours / 48, 0.75);
  return Math.min(1, Number((normalized * (0.45 + 0.55 * gravity)).toFixed(4)));
}

function computeFreshness(post: CommunityPostRecord, nowMs: number): number {
  const publishedMs = new Date(post.publishedAt ?? post.createdAt).getTime();
  if (!Number.isFinite(publishedMs)) {
    return 0.5;
  }
  const ageDays = Math.max(0, (nowMs - publishedMs) / 86_400_000);
  return Number(Math.exp(-ageDays / 14).toFixed(4));
}

export function scorePostForViewer(
  post: CommunityPostRecord,
  viewer: ViewerRankingContext,
  nowMs: number,
  algorithm: "v1" | "v2" = "v2",
): RankingBreakdown {
  const weights = algorithm === "v2" ? V2_RANKING_WEIGHTS : V1_RANKING_WEIGHTS;

  const sSeason = computeSeasonPaletteSimilarity(post, viewer, algorithm);
  const sPref = computePreferenceMatch(post, viewer);
  const sQuality = computeContentQuality(post, algorithm);
  const sHeat = computeEngagementHeat(post, nowMs);
  const sFresh = computeFreshness(post, nowMs);

  const activeFeatures: Array<{ value: number; weight: number }> = [
    { value: sQuality, weight: weights.contentQuality },
    { value: sHeat, weight: weights.engagementHeat },
    { value: sFresh, weight: weights.freshness },
  ];
  if (sSeason !== null) {
    activeFeatures.push({ value: sSeason, weight: weights.seasonPaletteSimilarity });
  }
  if (sPref !== null) {
    activeFeatures.push({ value: sPref, weight: weights.preferenceMatch });
  }

  const totalWeight = activeFeatures.reduce((acc, item) => acc + item.weight, 0) || 1;
  const weightedSum = activeFeatures.reduce((acc, item) => acc + item.value * (item.weight / totalWeight), 0);

  return {
    seasonPaletteSimilarity: Number((sSeason ?? 0).toFixed(4)),
    preferenceMatch: Number((sPref ?? 0).toFixed(4)),
    contentQuality: sQuality,
    engagementHeat: sHeat,
    freshness: sFresh,
    diversityAdjustment: 0,
    total: Number(weightedSum.toFixed(6)),
    algorithmVersion: algorithm,
  };
}

export function matchesColorFilter(post: CommunityPostRecord, colorQuery: string): boolean {
  const q = colorQuery.trim().toLowerCase();
  if (!q) {
    return true;
  }
  if (/^#[0-9a-f]{6}$/.test(q)) {
    return post.colorPalette.some((hex) => colorSimilarity(hex, q) >= 0.72);
  }
  const group = COLOR_KEYWORD_HEX_MAP.find((entry) =>
    entry.keywords.some((kw) => q.includes(kw.toLowerCase())),
  );
  if (group) {
    if (post.colorPalette.some((hex) => group.hexPrefixes.some((prefix) => hex.toLowerCase().startsWith(prefix)))) {
      return true;
    }
  }
  const text = `${post.title} ${post.content} ${post.tags.join(" ")}`.toLowerCase();
  return text.includes(q);
}

export function matchesFeedFilters(post: CommunityPostRecord, query: CommunityFeedQuery): boolean {
  if (query.keyword) {
    const kw = query.keyword.toLowerCase();
    const text = [
      post.title,
      post.content,
      post.userName,
      ...post.tags,
      ...post.scenes,
      ...post.styles,
      ...post.outfitItems.map((i) => i.name),
    ]
      .join(" ")
      .toLowerCase();
    if (!text.includes(kw)) {
      return false;
    }
  }
  if (query.author) {
    const authorQ = query.author.toLowerCase();
    if (!post.userName.toLowerCase().includes(authorQ) && post.uid.toLowerCase() !== authorQ) {
      return false;
    }
  }
  if (query.tag) {
    const tagQ = query.tag.replace(/^#/, "").toLowerCase();
    if (!post.tags.some((t) => t.toLowerCase() === tagQ || t.toLowerCase().includes(tagQ))) {
      return false;
    }
  }
  if (query.season) {
    // 严格按帖子显式适配季型过滤，绝不把作者自身季型当成帖子适配季型
    if (!post.adaptedSeasons.includes(query.season)) {
      return false;
    }
  }
  if (query.color && !matchesColorFilter(post, query.color)) {
    return false;
  }
  if (query.scene) {
    const sceneQ = query.scene.toLowerCase();
    const hay = [...post.scenes, ...post.tags, post.content].join(" ").toLowerCase();
    if (!hay.includes(sceneQ)) {
      return false;
    }
  }
  if (query.style) {
    const styleQ = query.style.toLowerCase();
    const hay = [...post.styles, ...post.tags, post.content].join(" ").toLowerCase();
    if (!hay.includes(styleQ)) {
      return false;
    }
  }
  if (query.aiOnly && !post.isAiGenerated) {
    return false;
  }
  return true;
}

export function rankAndFilterPosts(
  posts: CommunityPostRecord[],
  query: CommunityFeedQuery,
  viewer: ViewerRankingContext,
  followingSet: Set<string>,
  nowMs = Date.now(),
): { items: Array<{ post: CommunityPostRecord; breakdown?: RankingBreakdown }>; total: number } {
  let pool = posts.filter((post) => matchesFeedFilters(post, query));

  if (query.feed === "same_season") {
    if (!viewer.seasonType) {
      return { items: [], total: 0 };
    }
    pool = pool.filter((post) => post.adaptedSeasons.includes(viewer.seasonType!));
  } else if (query.feed === "following") {
    pool = pool.filter((post) => followingSet.has(post.uid));
  }

  if (query.feed === "latest" || query.feed === "following" || query.feed === "same_season") {
    const sorted = [...pool].sort((a, b) => {
      const timeDiff =
        new Date(b.publishedAt ?? b.createdAt).getTime() -
        new Date(a.publishedAt ?? a.createdAt).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return b.id.localeCompare(a.id);
    });
    return { items: sorted.map((post) => ({ post })), total: sorted.length };
  }

  if (query.feed === "hot") {
    // 热门流默认 30 天时间窗口内按可解释热度排序，窗口外兜底保留可读结果
    const thirtyDaysAgo = nowMs - 30 * 86_400_000;
    const recent = pool.filter((p) => new Date(p.publishedAt ?? p.createdAt).getTime() >= thirtyDaysAgo);
    const hotPool = recent.length > 0 ? recent : pool;
    const sorted = [...hotPool]
      .map((post) => {
        const heat = computeEngagementHeat(post, nowMs);
        return {
          post,
          breakdown: {
            seasonPaletteSimilarity: 0,
            preferenceMatch: 0,
            contentQuality: computeContentQuality(post, "v2"),
            engagementHeat: heat,
            freshness: computeFreshness(post, nowMs),
            diversityAdjustment: 0,
            total: heat,
            algorithmVersion: "v2" as const,
          },
        };
      })
      .sort((a, b) => {
        const diff = b.breakdown.total - a.breakdown.total;
        if (Math.abs(diff) > 1e-9) return diff;
        return b.post.id.localeCompare(a.post.id);
      });
    return { items: sorted, total: sorted.length };
  }

  // "recommended" feed
  const algorithm = query.algorithm ?? "v2";
  const scored = pool.map((post) => ({
    post,
    breakdown: scorePostForViewer(post, viewer, nowMs, algorithm),
  }));

  if (algorithm === "v2") {
    // V2 优化：同一作者高频发帖去中心化阻尼 + 跨季型探索温和增益
    const sortedInitial = [...scored].sort((a, b) => b.breakdown.total - a.breakdown.total || b.post.id.localeCompare(a.post.id));
    const authorSeenCount = new Map<string, number>();
    for (const item of sortedInitial) {
      const seen = authorSeenCount.get(item.post.uid) ?? 0;
      authorSeenCount.set(item.post.uid, seen + 1);
      const authorPenalty = seen > 0 ? Math.min(0.18, seen * 0.06) : 0;
      const isCrossSeason =
        viewer.seasonType &&
        item.post.adaptedSeasons.length > 0 &&
        !item.post.adaptedSeasons.includes(viewer.seasonType);
      const explorationBoost = isCrossSeason ? 0.025 : 0;
      const adj = Number((explorationBoost - authorPenalty).toFixed(4));
      item.breakdown.diversityAdjustment = adj;
      item.breakdown.total = Number(Math.max(0, item.breakdown.total + adj).toFixed(6));
    }
  }

  scored.sort((a, b) => {
    const diff = b.breakdown.total - a.breakdown.total;
    if (Math.abs(diff) > 1e-9) {
      return diff;
    }
    return b.post.id.localeCompare(a.post.id);
  });

  return { items: scored, total: scored.length };
}
