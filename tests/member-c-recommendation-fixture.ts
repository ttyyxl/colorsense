import type { SeasonType } from "../src/lib/seasons.ts";
import { SEASONS } from "../src/lib/seasons.ts";
import type { ViewerRankingContext } from "../src/lib/member-c/ranking.ts";
import type {
  BlockRecord,
  CommunityPostRecord,
  DiagnosisSnapshot,
  FollowRecord,
  PostSourceType,
  PostStatus,
  UserAccountRecord,
} from "../src/lib/member-c/types.ts";
import type { ResolvedActor } from "../src/lib/server/member-c/auth.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";

export const FIXTURE_SEED = 20261205;
export const FIXED_NOW_ISO = "2026-12-06T00:00:00.000Z";
export const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);

const ALL_SEASONS: readonly SeasonType[] = ["spring", "summer", "autumn", "winter"];

const STYLES_BY_SEASON: Record<SeasonType, readonly string[]> = {
  spring: ["清新", "甜美", "学院", "轻盈", "日系"],
  summer: ["法式", "优雅", "极简", "温柔", "知性"],
  autumn: ["复古", "美拉德", "大地", "松弛", "文艺"],
  winter: ["极简", "干练", "都市", "高冷", "摩登"],
};

const SCENES_POOL = ["通勤", "约会", "旅行", "校园", "聚会", "居家"] as const;

const CHINESE_COLOR_NAMES_BY_SEASON: Record<SeasonType, readonly string[]> = {
  spring: ["奶油白", "杏粉色", "鹅黄色"],
  summer: ["雾霾蓝", "薰衣草紫", "烟粉色"],
  autumn: ["焦糖棕", "橄榄绿", "砖红色"],
  winter: ["纯黑色", "宝蓝色", "酒红色"],
};

const SEASON_KEYWORDS: Record<SeasonType, readonly string[]> = {
  spring: ["春型", "明朗", "杏色", "碎花"],
  summer: ["夏型", "雾感", "低饱和", "柔雾"],
  autumn: ["秋型", "焦糖", "复古", "美拉德"],
  winter: ["冬型", "高对比", "冷调", "极简剪裁"],
};

export type UserCohort =
  | "full_profile"
  | "cold_start"
  | "diag_only"
  | "pref_only"
  | "low_conf_diag"
  | "cn_color_pref"
  | "high_active";

export type PostArchetype =
  | "normal_season"
  | "multi_season"
  | "legacy_untagged"
  | "viral_low_match"
  | "niche_high_match"
  | "ai_generated"
  | "non_public"
  | "dirty";

export type InteractionType = "view" | "like" | "comment" | "favorite" | "recreation";

export interface LatentUserTaste {
  preferredSeasons: SeasonType[];
  preferredPalette: string[];
  preferredStyles: string[];
  preferredScenes: string[];
  popularitySensitivity: number;
}

export interface FixtureUser {
  uid: string;
  cohort: UserCohort;
  account: UserAccountRecord;
  diagnosis: DiagnosisSnapshot | null;
  actor: ResolvedActor;
  viewerContext: ViewerRankingContext;
  latentTaste: LatentUserTaste;
  hasResidualPaletteInLowConf?: boolean;
}

export interface FixturePost {
  record: CommunityPostRecord;
  archetype: PostArchetype;
  dirtyTag?: string;
}

export interface FixtureInteraction {
  id: string;
  uid: string;
  postId: string;
  type: InteractionType;
  createdAtMs: number;
  createdAt: string;
  split: "train" | "heldout";
}

export interface RecommendationFixture {
  seed: number;
  fixedNowIso: string;
  fixedNowMs: number;
  users: FixtureUser[];
  posts: FixturePost[];
  interactions: FixtureInteraction[];
  trainInteractions: FixtureInteraction[];
  heldoutInteractions: FixtureInteraction[];
  follows: FollowRecord[];
  blocks: BlockRecord[];
  guestViewerContext: ViewerRankingContext;
  profileAffinityGrades: Map<string, Map<string, 0 | 1 | 2 | 3>>;
  heldoutGrades: Map<string, Map<string, 0 | 1 | 2 | 3>>;
  observedPostIdsByUser: Map<string, Set<string>>;
  blockedPeersByUser: Map<string, Set<string>>;
  followingByUser: Map<string, Set<string>>;
}

export class Mulberry32 {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(minInclusive: number, maxInclusive: number): number {
    return Math.floor(this.next() * (maxInclusive - minInclusive + 1)) + minInclusive;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  sample<T>(items: readonly T[], count: number): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, Math.min(count, copy.length));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbColorSim(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 0;
  const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return Math.max(0, 1 - dist / Math.hypot(255, 255, 255));
}

function makeStyleProfile(
  dailyScene: string | undefined,
  stylePreferences: string[],
  favoriteColors: string[],
  seasonLabel: string,
): UserAccountRecord["profile"] {
  return {
    requiredInfo: {
      gender: "女性",
      ageRange: "25-34",
      dailyScene,
    },
    optionalInfo: {
      stylePreferences,
      makeupPreferences: ["自然通勤"],
      favoriteColors,
    },
    externalFeatures: {
      faceContour: ["鹅蛋脸"],
      facialDetails: ["柔和"],
      skinHairContrast: ["中等对比"],
    },
    styleTendency: {
      values: stylePreferences,
    },
    aiPromptReady: true,
    promptContext: {
      summaryText: `${seasonLabel} ${dailyScene ?? ""} ${stylePreferences.join(" ")}`.trim(),
      tags: [...stylePreferences, ...(dailyScene ? [dailyScene] : [])],
      promptFields: {
        gender: "女性",
        ageRange: "25-34",
        dailyScene: dailyScene ?? "",
        skinTone: "自然",
        eyeColor: "深棕",
        hairColor: "黑茶",
        faceContour: ["鹅蛋脸"],
        facialDetails: ["柔和"],
        skinHairContrast: ["中等对比"],
        styleTendency: stylePreferences,
        stylePreferences,
        makeupPreferences: ["自然通勤"],
        favoriteColors,
      },
    },
  };
}

function buildViewerContextFromRecord(
  uid: string,
  account: UserAccountRecord,
  diagnosis: DiagnosisSnapshot | null,
): ViewerRankingContext {
  const viewerSeason =
    diagnosis && diagnosis.hasValidSeasonResult && diagnosis.seasonType
      ? diagnosis.seasonType
      : null;
  return {
    uid,
    seasonType: viewerSeason,
    colorPalette: diagnosis?.colorPalette ?? [],
    stylePreferences: [
      ...(account.profile?.optionalInfo?.stylePreferences ?? []),
      ...(account.persona?.positioning ?? []),
      ...(account.persona?.visualPreferences ?? []),
    ],
    favoriteColors: account.profile?.optionalInfo?.favoriteColors ?? [],
    dailyScene: account.profile?.requiredInfo?.dailyScene ?? null,
  };
}

export function computeProfileAffinityGrade(
  taste: LatentUserTaste,
  post: CommunityPostRecord,
): 0 | 1 | 2 | 3 {
  if (post.status !== "published") return 0;

  const primarySeason = taste.preferredSeasons[0];
  const seasonPrimaryHit = post.adaptedSeasons.includes(primarySeason);
  const seasonSecondaryHit = taste.preferredSeasons.some((s) => post.adaptedSeasons.includes(s));

  const postText = [
    post.title,
    post.content,
    ...post.tags,
    ...post.styles,
    ...post.scenes,
  ]
    .join(" ")
    .toLowerCase();

  const styleHits = taste.preferredStyles.filter((s) => postText.includes(s.toLowerCase())).length;
  const sceneHits = taste.preferredScenes.filter((s) => postText.includes(s.toLowerCase())).length;
  const prefHit = styleHits > 0 || sceneHits > 0;

  let paletteMatchCount = 0;
  for (const vHex of taste.preferredPalette) {
    if (post.colorPalette.some((pHex) => rgbColorSim(vHex, pHex) >= 0.78)) {
      paletteMatchCount += 1;
    }
  }
  const paletteHit = paletteMatchCount > 0;

  if (seasonPrimaryHit && prefHit && paletteHit) return 3;
  if (seasonSecondaryHit && (prefHit || paletteHit)) return 2;
  if (seasonSecondaryHit || (styleHits > 0 && sceneHits > 0)) return 1;
  return 0;
}

export function generateRecommendationFixture(seed = FIXTURE_SEED): RecommendationFixture {
  const rng = new Mulberry32(seed);
  const users: FixtureUser[] = [];

  // 1. 生成 100 名用户（覆盖 7 类关键画像/冷启动/边界分群）
  // 分配: full_profile=60 (每季型15), cold_start=10, diag_only=8, pref_only=8,
  //       low_conf_diag=6, cn_color_pref=4, high_active=4 -> 总计 100
  const cohortSpecs: Array<{ cohort: UserCohort; count: number }> = [
    { cohort: "full_profile", count: 60 },
    { cohort: "cold_start", count: 10 },
    { cohort: "diag_only", count: 8 },
    { cohort: "pref_only", count: 8 },
    { cohort: "low_conf_diag", count: 6 },
    { cohort: "cn_color_pref", count: 4 },
    { cohort: "high_active", count: 4 },
  ];

  let userIdx = 1;
  for (const spec of cohortSpecs) {
    for (let k = 0; k < spec.count; k++) {
      const uid = `user-${String(userIdx).padStart(3, "0")}`;
      const primarySeason = ALL_SEASONS[(userIdx - 1) % 4];
      const secondarySeason = ALL_SEASONS[(ALL_SEASONS.indexOf(primarySeason) + (rng.chance(0.5) ? 1 : 2)) % 4];
      const seasonPalette = [...SEASONS[primarySeason].palette];
      const preferredPalette = rng.sample(seasonPalette, 3);
      const preferredStyles = rng.sample(STYLES_BY_SEASON[primarySeason], 2);
      const preferredScenes = rng.sample(SCENES_POOL, 2);

      const latentTaste: LatentUserTaste = {
        preferredSeasons: rng.chance(0.35) ? [primarySeason, secondarySeason] : [primarySeason],
        preferredPalette,
        preferredStyles,
        preferredScenes,
        popularitySensitivity: spec.cohort === "cold_start" ? 0.65 : Number((0.15 + rng.next() * 0.45).toFixed(2)),
      };

      const createdAt = new Date(FIXED_NOW_MS - rng.int(5, 90) * 86_400_000).toISOString();
      let diagnosis: DiagnosisSnapshot | null = null;
      let profile: UserAccountRecord["profile"] = null;
      let persona: UserAccountRecord["persona"] = null;
      let hasResidualPaletteInLowConf = false;

      if (
        spec.cohort === "full_profile" ||
        spec.cohort === "diag_only" ||
        spec.cohort === "cn_color_pref" ||
        spec.cohort === "high_active"
      ) {
        diagnosis = {
          id: `diag-${uid}`,
          seasonType: primarySeason,
          confidence: Number((0.78 + rng.next() * 0.2).toFixed(2)),
          colorPalette: preferredPalette,
          diagnosisStatus: "CONFIDENT",
          hasValidSeasonResult: true,
          createdAt,
        };
      } else if (spec.cohort === "low_conf_diag") {
        // 3 名残留色盘但 hasValidSeasonResult:false，3 名色盘为空（检验 service.ts L345 行为边界）
        hasResidualPaletteInLowConf = k < 3;
        diagnosis = {
          id: `diag-${uid}`,
          seasonType: primarySeason,
          confidence: 0.42,
          colorPalette: hasResidualPaletteInLowConf ? preferredPalette : [],
          diagnosisStatus: "UNCERTAIN",
          hasValidSeasonResult: false,
          createdAt,
        };
      }

      if (
        spec.cohort === "full_profile" ||
        spec.cohort === "pref_only" ||
        spec.cohort === "high_active" ||
        (spec.cohort === "low_conf_diag" && k % 2 === 0)
      ) {
        profile = makeStyleProfile(
          preferredScenes[0],
          preferredStyles,
          preferredPalette.slice(0, 2),
          primarySeason,
        );
        persona = {
          positioning: [preferredStyles[0]],
          audienceGoals: ["日常灵感"],
          visualPreferences: [preferredStyles[1]],
          commonWords: [],
          forbiddenWords: [],
          publishPlatforms: ["colorsense"],
          updatedAt: createdAt,
        };
      } else if (spec.cohort === "cn_color_pref") {
        // 使用中文色名作为 favoriteColors，测试 computePreferenceMatch 中仅识别 Hex 的边界
        const cnColors = [...CHINESE_COLOR_NAMES_BY_SEASON[primarySeason].slice(0, 2)];
        profile = makeStyleProfile(preferredScenes[0], preferredStyles, cnColors, primarySeason);
        persona = {
          positioning: [preferredStyles[0]],
          audienceGoals: ["日常灵感"],
          visualPreferences: [preferredStyles[1]],
          commonWords: [],
          forbiddenWords: [],
          publishPlatforms: ["colorsense"],
          updatedAt: createdAt,
        };
      }

      const account: UserAccountRecord = {
        userId: uid,
        email: `${uid}@eval.colorsense.local`,
        nickname: `${SEASONS[primarySeason].name}用户${String(userIdx).padStart(3, "0")}`,
        bio: `${spec.cohort} evaluation profile`,
        avatarUrl: "",
        role: "user",
        legacyRole: "normal",
        onboardingCompleted: spec.cohort !== "cold_start",
        personaSkipped: spec.cohort === "cold_start" || spec.cohort === "diag_only",
        profile,
        persona,
        privacySettings: {
          noFace: true,
          preserveSkinTone: true,
          noUnauthorizedPortrait: true,
          publicFields: ["bio", "seasonType", "colorPalette"],
        },
        createdAt,
        updatedAt: createdAt,
      };

      const actor: ResolvedActor = {
        uid,
        email: account.email,
        email_verified: true,
        role: "user",
        legacyRole: "normal",
        authSource: "test",
      };

      users.push({
        uid,
        cohort: spec.cohort,
        account,
        diagnosis,
        actor,
        viewerContext: buildViewerContextFromRecord(uid, account, diagnosis),
        latentTaste,
        hasResidualPaletteInLowConf,
      });

      userIdx += 1;
    }
  }

  // 2. 构建作者生产分布（头部高产作者 + 长尾作者 + 被屏蔽作者）
  // 头部高产作者: user-001..user-008 (各产约 30 篇，制造高频同作者霸榜压力)
  // 被屏蔽相关作者: user-090..user-096
  const prolificAuthors = users.slice(0, 8).map((u) => u.uid);
  const normalAuthors = users.slice(8, 88).map((u) => u.uid);
  const blockInvolvedAuthors = users.slice(88, 96).map((u) => u.uid);

  const pickAuthorUid = (archetype: PostArchetype, idx: number): string => {
    if (archetype === "viral_low_match" && idx % 3 === 0) {
      return prolificAuthors[idx % prolificAuthors.length];
    }
    if (idx % 5 === 0) {
      return blockInvolvedAuthors[idx % blockInvolvedAuthors.length];
    }
    if (rng.chance(0.32)) {
      return prolificAuthors[rng.int(0, prolificAuthors.length - 1)];
    }
    return normalAuthors[rng.int(0, normalAuthors.length - 1)];
  };

  // 3. 构建 1,000 篇帖子
  // 885 篇常规 published + 10 篇脏数据 published + 105 篇非公开状态 = 1,000 篇
  const posts: FixturePost[] = [];
  let postIdx = 1;

  const makeBasePost = (params: {
    archetype: PostArchetype;
    status: PostStatus;
    adaptedSeasons: SeasonType[];
    authorSeason: SeasonType;
    authorUid: string;
    colorPalette: string[];
    styles: string[];
    scenes: string[];
    ageDays: number;
    sourceType?: PostSourceType;
    isAiGenerated?: boolean;
    mediaCount?: number;
    hasOutfitItems?: boolean;
    baselineCounts?: { view: number; like: number; comment: number; favorite: number; recreation: number };
    dirtyTag?: string;
  }): FixturePost => {
    const id = `post-${String(postIdx).padStart(4, "0")}`;
    postIdx += 1;
    const author = users.find((u) => u.uid === params.authorUid)!;
    const createdMs = FIXED_NOW_MS - Math.round(params.ageDays * 86_400_000);
    const createdIso = new Date(createdMs).toISOString();
    const publishedIso = params.status === "published" ? createdIso : null;
    const mediaCount = params.mediaCount ?? rng.int(1, 3);
    const media = Array.from({ length: mediaCount }, (_, mIdx) => ({
      url: `/api/community/media/mock-${id}-${mIdx}.jpg`,
      alt: `穿搭图${mIdx + 1}`,
      order: mIdx,
      width: 800,
      height: 1000,
      isAiGenerated: Boolean(params.isAiGenerated),
    }));

    const seasonWord =
      params.adaptedSeasons.length > 0
        ? SEASON_KEYWORDS[params.adaptedSeasons[0]][rng.int(0, 3)]
        : "全季";
    const styleWord = params.styles[0] ?? "日常";
    const sceneWord = params.scenes[0] ?? "穿搭";

    const title = `${seasonWord}${styleWord}${sceneWord}灵感 #${id}`;
    const content = `这是一套围绕${styleWord}风格与${sceneWord}场景整理的色彩搭配记录，主色调参考色盘与单品层次，适合日常参考复刻。`;

    const record: CommunityPostRecord = {
      id,
      uid: params.authorUid,
      userEmail: author.account.email,
      userName: author.account.nickname,
      title,
      content,
      coverUrl: media[0]?.url ?? null,
      media,
      authorSeason: params.authorSeason,
      adaptedSeasons: params.adaptedSeasons,
      seasonType: params.adaptedSeasons[0] ?? null,
      colorPalette: params.colorPalette,
      tags: [...params.styles, ...params.scenes, ...(params.adaptedSeasons[0] ? [SEASONS[params.adaptedSeasons[0]].name] : [])],
      scenes: params.scenes,
      styles: params.styles,
      outfitItems: params.hasOutfitItems
        ? [
            {
              name: `${styleWord}外套`,
              category: "上装",
              colorHex: params.colorPalette[0] ?? "#B8D4E8",
              seasonTag: params.adaptedSeasons[0],
              owned: true,
            },
          ]
        : [],
      sourceType: params.sourceType ?? (params.isAiGenerated ? "ai_draft" : "manual"),
      sourceId: params.isAiGenerated ? `ai-${id}` : null,
      sourceVersion: params.isAiGenerated ? "v1" : null,
      isAiGenerated: Boolean(params.isAiGenerated),
      aiLabel: params.isAiGenerated ? "AI 穿搭灵感" : "",
      status: params.status,
      allowRecreation: true,
      userConfirmedAt: createdIso,
      publishedAt: publishedIso,
      reviewedBy: params.status === "pending_review" ? null : "mod-eval",
      reviewedAt: params.status === "pending_review" ? null : createdIso,
      reviewNote: params.status === "rejected" ? "内容不符合规范" : "ok",
      idempotencyKey: null,
      payloadHash: null,
      revision: 1,
      viewCount: params.baselineCounts?.view ?? 0,
      likeCount: params.baselineCounts?.like ?? 0,
      commentCount: params.baselineCounts?.comment ?? 0,
      favoriteCount: params.baselineCounts?.favorite ?? 0,
      recreationCount: params.baselineCounts?.recreation ?? 0,
      createdAt: createdIso,
      updatedAt: createdIso,
    };

    return { record, archetype: params.archetype, dirtyTag: params.dirtyTag };
  };

  // 3.1 正常单季型 published 帖子（440 篇，含约 120 篇 authorSeason !== adaptedSeasons[0]）
  for (let i = 0; i < 440; i++) {
    const targetSeason = ALL_SEASONS[i % 4];
    const authorSeason = i % 3 === 0 ? ALL_SEASONS[(i + 1) % 4] : targetSeason;
    const authorUid = pickAuthorUid("normal_season", i);
    const styles = rng.sample(STYLES_BY_SEASON[targetSeason], rng.int(1, 2));
    const scenes = rng.sample(SCENES_POOL, rng.int(1, 2));
    const palette = rng.sample(SEASONS[targetSeason].palette, rng.int(2, 3));
    posts.push(
      makeBasePost({
        archetype: "normal_season",
        status: "published",
        adaptedSeasons: [targetSeason],
        authorSeason,
        authorUid,
        colorPalette: palette,
        styles,
        scenes,
        ageDays: Number((rng.next() * 60).toFixed(2)),
        mediaCount: rng.int(1, 3),
        hasOutfitItems: rng.chance(0.6),
      }),
    );
  }

  // 3.2 多季型适配帖子（95 篇）
  for (let i = 0; i < 95; i++) {
    const s1 = ALL_SEASONS[i % 4];
    const s2 = ALL_SEASONS[(i + 1) % 4];
    const styles = [STYLES_BY_SEASON[s1][0], STYLES_BY_SEASON[s2][1]];
    const scenes = rng.sample(SCENES_POOL, 1);
    const palette = [SEASONS[s1].palette[0], SEASONS[s2].palette[0]];
    posts.push(
      makeBasePost({
        archetype: "multi_season",
        status: "published",
        adaptedSeasons: [s1, s2],
        authorSeason: s1,
        authorUid: pickAuthorUid("multi_season", i),
        colorPalette: palette,
        styles,
        scenes,
        ageDays: Number((rng.next() * 55).toFixed(2)),
        mediaCount: rng.int(1, 2),
        hasOutfitItems: rng.chance(0.5),
      }),
    );
  }

  // 3.3 未标季型 / legacy 历史纯文或少图帖子（85 篇）
  for (let i = 0; i < 85; i++) {
    const authorSeason = ALL_SEASONS[i % 4];
    const styles = rng.sample(STYLES_BY_SEASON[authorSeason], 1);
    const scenes = rng.sample(SCENES_POOL, 1);
    posts.push(
      makeBasePost({
        archetype: "legacy_untagged",
        status: "published",
        adaptedSeasons: [],
        authorSeason,
        authorUid: pickAuthorUid("legacy_untagged", i),
        colorPalette: rng.chance(0.4) ? rng.sample(SEASONS[authorSeason].palette, 1) : [],
        styles,
        scenes,
        ageDays: Number((10 + rng.next() * 50).toFixed(2)),
        sourceType: "legacy",
        mediaCount: rng.chance(0.6) ? 0 : 1,
        hasOutfitItems: false,
      }),
    );
  }

  // 3.4 高热度低匹配爆款（45 篇：高基线热度、通用弱匹配或与特定垂类错配）
  for (let i = 0; i < 45; i++) {
    const season = ALL_SEASONS[i % 4];
    // 故意让色盘与主流用户高匹配度脱节（使用反差/中性灰黑或跨季色，且不含常规偏好词）
    posts.push(
      makeBasePost({
        archetype: "viral_low_match",
        status: "published",
        adaptedSeasons: [season],
        authorSeason: ALL_SEASONS[(i + 2) % 4],
        authorUid: prolificAuthors[i % prolificAuthors.length],
        colorPalette: ["#888888", "#2B2B2B"],
        styles: ["街头实验"],
        scenes: ["秀场"],
        ageDays: Number((rng.next() * 7).toFixed(2)),
        mediaCount: 3,
        hasOutfitItems: true,
        baselineCounts: {
          view: rng.int(450, 1200),
          like: rng.int(55, 160),
          comment: rng.int(15, 45),
          favorite: rng.int(30, 80),
          recreation: rng.int(8, 25),
        },
      }),
    );
  }

  // 3.5 低热度高匹配垂类精品（120 篇：零基线/极低热度，精准季型+色盘+风格+场景+单品）
  for (let i = 0; i < 120; i++) {
    const season = ALL_SEASONS[i % 4];
    posts.push(
      makeBasePost({
        archetype: "niche_high_match",
        status: "published",
        adaptedSeasons: [season],
        authorSeason: season,
        authorUid: normalAuthors[i % normalAuthors.length],
        colorPalette: [...SEASONS[season].palette.slice(0, 3)],
        styles: [...STYLES_BY_SEASON[season].slice(0, 2)],
        scenes: [SCENES_POOL[i % SCENES_POOL.length]],
        ageDays: Number((1 + rng.next() * 25).toFixed(2)),
        mediaCount: 2,
        hasOutfitItems: true,
        baselineCounts: { view: rng.int(3, 18), like: rng.int(0, 2), comment: 0, favorite: rng.int(0, 1), recreation: 0 },
      }),
    );
  }

  // 3.6 AI 生成发布帖（100 篇，使常规 published 达 885 篇）
  for (let i = 0; i < 100; i++) {
    const season = ALL_SEASONS[i % 4];
    posts.push(
      makeBasePost({
        archetype: "ai_generated",
        status: "published",
        adaptedSeasons: [season],
        authorSeason: season,
        authorUid: pickAuthorUid("ai_generated", i),
        colorPalette: rng.sample(SEASONS[season].palette, 2),
        styles: rng.sample(STYLES_BY_SEASON[season], 2),
        scenes: rng.sample(SCENES_POOL, 1),
        ageDays: Number((rng.next() * 30).toFixed(2)),
        sourceType: i % 2 === 0 ? "ai_draft" : "canvas_snapshot",
        isAiGenerated: true,
        mediaCount: rng.int(1, 2),
        hasOutfitItems: true,
      }),
    );
  }

  // 3.7 非公开状态帖子（105 篇：pending_review=25, rejected=20, hidden=20, removed=20, deleted=19, dirty_draft=1）
  const nonPublicStatuses: Array<{ status: PostStatus; count: number; tag?: string }> = [
    { status: "pending_review", count: 25 },
    { status: "rejected", count: 20 },
    { status: "hidden", count: 20 },
    { status: "removed", count: 20 },
    { status: "deleted", count: 19 },
    { status: "draft" as unknown as PostStatus, count: 1, tag: "legacy_draft_status" },
  ];
  let npCounter = 0;
  for (const np of nonPublicStatuses) {
    for (let k = 0; k < np.count; k++) {
      const season = ALL_SEASONS[npCounter % 4];
      const authorUid = users[(npCounter * 3) % users.length].uid;
      posts.push(
        makeBasePost({
          archetype: "non_public",
          status: np.status,
          adaptedSeasons: [season],
          authorSeason: season,
          authorUid,
          colorPalette: [...SEASONS[season].palette.slice(0, 2)],
          styles: [...STYLES_BY_SEASON[season].slice(0, 2)],
          scenes: ["通勤"],
          ageDays: Number((rng.next() * 15).toFixed(2)),
          baselineCounts: { view: 900, like: 200, comment: 50, favorite: 120, recreation: 30 },
          dirtyTag: np.tag,
        }),
      );
      npCounter += 1;
    }
  }

  // 3.8 明确标注的异常脏数据 published 帖子（10 篇，使 published=895，总计=1,000）
  const dirtyDefs: Array<{ tag: string; mutate: (r: CommunityPostRecord) => void }> = [
    {
      tag: "invalid_hex",
      mutate: (r) => {
        r.colorPalette = ["#ZZZZZZ", "not-a-hex", "雾霾蓝", "#12345"];
      },
    },
    {
      tag: "invalid_date_published",
      mutate: (r) => {
        r.publishedAt = "not-a-valid-date";
        r.createdAt = "invalid-iso";
      },
    },
    {
      tag: "empty_title_and_content",
      mutate: (r) => {
        r.title = "";
        r.content = "";
      },
    },
    {
      tag: "whitespace_title_content",
      mutate: (r) => {
        r.title = "   ";
        r.content = "\n\t  ";
      },
    },
    {
      tag: "empty_arrays",
      mutate: (r) => {
        r.adaptedSeasons = [];
        r.colorPalette = [];
        r.tags = [];
        r.scenes = [];
        r.styles = [];
        r.media = [];
        r.outfitItems = [];
      },
    },
    {
      tag: "extreme_high_counts",
      mutate: (r) => {
        r.viewCount = 9_999_999;
        r.likeCount = 500_000;
        r.commentCount = 100_000;
        r.favoriteCount = 250_000;
        r.recreationCount = 50_000;
      },
    },
    {
      tag: "zero_counts",
      mutate: (r) => {
        r.viewCount = 0;
        r.likeCount = 0;
        r.commentCount = 0;
        r.favoriteCount = 0;
        r.recreationCount = 0;
      },
    },
    {
      tag: "null_publishedAt_bad_createdAt",
      mutate: (r) => {
        r.publishedAt = null;
        r.createdAt = "bad-date";
      },
    },
    {
      tag: "future_timestamp",
      mutate: (r) => {
        r.publishedAt = new Date(FIXED_NOW_MS + 30 * 86_400_000).toISOString();
      },
    },
    {
      tag: "padded_hex_and_invalid_item_hex",
      mutate: (r) => {
        r.colorPalette = [" #B8D4E8 ", "invalid", ""];
        r.outfitItems = [{ name: "异常色值单品", category: "上装", colorHex: "bad", owned: false }];
      },
    },
  ];

  for (let i = 0; i < dirtyDefs.length; i++) {
    const def = dirtyDefs[i];
    const season = ALL_SEASONS[i % 4];
    const fp = makeBasePost({
      archetype: "dirty",
      status: "published",
      adaptedSeasons: [season],
      authorSeason: season,
      authorUid: normalAuthors[i],
      colorPalette: [...SEASONS[season].palette.slice(0, 2)],
      styles: [STYLES_BY_SEASON[season][0]],
      scenes: ["通勤"],
      ageDays: 5,
      dirtyTag: def.tag,
    });
    def.mutate(fp.record);
    posts.push(fp);
  }

  // 4. 构造关注与屏蔽关系（含单向屏蔽与双向屏蔽）
  const follows: FollowRecord[] = [];
  const followSeen = new Set<string>();
  const followingByUser = new Map<string, Set<string>>();

  const blocks: BlockRecord[] = [];
  const blockSeen = new Set<string>();
  const blockedPeersByUser = new Map<string, Set<string>>();
  for (const u of users) {
    followingByUser.set(u.uid, new Set());
    blockedPeersByUser.set(u.uid, new Set());
  }

  const addBlock = (blockerUid: string, blockedUid: string) => {
    const key = `${blockerUid}::${blockedUid}`;
    if (blockerUid === blockedUid || blockSeen.has(key)) return;
    blockSeen.add(key);
    blocks.push({ blockerUid, blockedUid, createdAt: FIXED_NOW_ISO });
    blockedPeersByUser.get(blockerUid)!.add(blockedUid);
    blockedPeersByUser.get(blockedUid)!.add(blockerUid);
  };

  // 单向屏蔽：多位用户屏蔽高产/特定作者，检验单向与反向不可见
  addBlock("user-009", "user-001");
  addBlock("user-010", "user-089");
  addBlock("user-097", "user-002");
  addBlock("user-098", "user-090");
  addBlock("user-099", "user-091");
  addBlock("user-100", "user-092");
  // 双向屏蔽：互拉黑
  addBlock("user-011", "user-093");
  addBlock("user-093", "user-011");
  addBlock("user-012", "user-094");
  addBlock("user-094", "user-012");

  // 关注关系：非冷启动用户关注 4–10 位同好/高频作者（排除已屏蔽对象）
  for (const u of users) {
    if (u.cohort === "cold_start") continue;
    const targetCount = u.cohort === "high_active" ? 12 : rng.int(4, 8);
    const candidates = rng.sample(users, 25);
    for (const target of candidates) {
      if (followingByUser.get(u.uid)!.size >= targetCount) break;
      if (target.uid === u.uid || blockedPeersByUser.get(u.uid)!.has(target.uid)) continue;
      const key = `${u.uid}::${target.uid}`;
      if (followSeen.has(key)) continue;
      followSeen.add(key);
      follows.push({ followerUid: u.uid, followingUid: target.uid, createdAt: FIXED_NOW_ISO });
      followingByUser.get(u.uid)!.add(target.uid);
    }
  }

  // 5. 生成 10,000 条互动记录（view=4500, like=2500, favorite=1300, comment=1100, recreation=600）
  // 基于独立潜在兴趣 + 爆款吸引力 + 随机噪声；按时间排序后每位用户保留前80%为观测(train)，后20%为留出(heldout)
  const publishedPosts = posts.filter((p) => p.record.status === "published" && p.archetype !== "dirty");

  const profileAffinityGrades = new Map<string, Map<string, 0 | 1 | 2 | 3>>();
  for (const u of users) {
    const map = new Map<string, 0 | 1 | 2 | 3>();
    for (const fp of posts) {
      map.set(fp.record.id, computeProfileAffinityGrade(u.latentTaste, fp.record));
    }
    profileAffinityGrades.set(u.uid, map);
  }

  const interactions: FixtureInteraction[] = [];
  const typeQuotas: Array<{ type: InteractionType; total: number }> = [
    { type: "view", total: 4500 },
    { type: "like", total: 2500 },
    { type: "favorite", total: 1300 },
    { type: "comment", total: 1100 },
    { type: "recreation", total: 600 },
  ];

  // 去重键确保与 InMemoryMemberCStore 语义一致（view/like/favorite/recreation 按 (type, postId, uid) 唯一）
  const usedPairsByType = new Map<InteractionType, Set<string>>([
    ["view", new Set()],
    ["like", new Set()],
    ["favorite", new Set()],
    ["comment", new Set()],
    ["recreation", new Set()],
  ]);

  let interactionSeq = 1;
  for (const quota of typeQuotas) {
    const used = usedPairsByType.get(quota.type)!;
    let produced = 0;
    let guard = 0;

    while (produced < quota.total && guard < quota.total * 30) {
      guard += 1;
      // 高活跃用户与常规画像用户有更高交互权重，冷启动用户交互较少
      const u = rng.pick(users);
      if (u.cohort === "cold_start" && rng.chance(0.75)) continue;
      if (u.cohort === "high_active" && !rng.chance(0.95)) continue;

      const uGrades = profileAffinityGrades.get(u.uid)!;
      const uBlocked = blockedPeersByUser.get(u.uid)!;

      // 从候选中抽样 6 篇按潜在兴趣 + 热度倾向择优，兼顾探索噪声
      let chosen: FixturePost | null = null;
      let bestScore = -1;
      for (let t = 0; t < 6; t++) {
        const cand = rng.pick(publishedPosts);
        if (cand.record.uid === u.uid || uBlocked.has(cand.record.uid)) continue;
        const grade = uGrades.get(cand.record.id) ?? 0;
        const viralBonus = cand.archetype === "viral_low_match" ? u.latentTaste.popularitySensitivity * 2.2 : 0;
        const followBonus = followingByUser.get(u.uid)!.has(cand.record.uid) ? 0.65 : 0;
        const score = grade * 1.15 + viralBonus + followBonus + rng.next() * 0.9;
        if (score > bestScore) {
          bestScore = score;
          chosen = cand;
        }
      }
      if (!chosen) continue;

      const pairKey = `${chosen.record.id}::${u.uid}`;
      if (quota.type !== "comment" && used.has(pairKey)) continue;
      used.add(pairKey);

      const postMs = Date.parse(chosen.record.publishedAt ?? chosen.record.createdAt);
      const minMs = Number.isFinite(postMs) ? postMs : FIXED_NOW_MS - 30 * 86_400_000;
      const spanMs = Math.max(60_000, FIXED_NOW_MS - minMs);
      const createdAtMs = Math.min(FIXED_NOW_MS - 1000, minMs + Math.floor(rng.next() * spanMs));

      interactions.push({
        id: `int-${String(interactionSeq).padStart(5, "0")}`,
        uid: u.uid,
        postId: chosen.record.id,
        type: quota.type,
        createdAtMs,
        createdAt: new Date(createdAtMs).toISOString(),
        split: "train",
      });
      interactionSeq += 1;
      produced += 1;
    }
  }

  // 按每位用户时间顺序划分前 80% 为 train（注入 store），后 20% 为 heldout（离线留出评估，绝不注入 store）
  const byUser = new Map<string, FixtureInteraction[]>();
  for (const item of interactions) {
    const arr = byUser.get(item.uid);
    if (arr) arr.push(item);
    else byUser.set(item.uid, [item]);
  }

  const trainInteractions: FixtureInteraction[] = [];
  const heldoutInteractions: FixtureInteraction[] = [];
  const observedPostIdsByUser = new Map<string, Set<string>>();
  const heldoutGrades = new Map<string, Map<string, 0 | 1 | 2 | 3>>();

  for (const u of users) {
    observedPostIdsByUser.set(u.uid, new Set());
    heldoutGrades.set(u.uid, new Map());
    const list = (byUser.get(u.uid) ?? []).sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id));
    if (list.length < 5) {
      for (const item of list) {
        item.split = "train";
        trainInteractions.push(item);
        observedPostIdsByUser.get(u.uid)!.add(item.postId);
      }
      continue;
    }
    const cutoff = Math.max(1, Math.floor(list.length * 0.8));
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (i < cutoff) {
        item.split = "train";
        trainInteractions.push(item);
        observedPostIdsByUser.get(u.uid)!.add(item.postId);
      } else {
        item.split = "heldout";
        heldoutInteractions.push(item);
        const gMap = heldoutGrades.get(u.uid)!;
        const grade: 1 | 2 | 3 =
          item.type === "recreation" || item.type === "favorite"
            ? 3
            : item.type === "comment" || item.type === "like"
              ? 2
              : 1;
        const prev = gMap.get(item.postId) ?? 0;
        if (grade > prev) gMap.set(item.postId, grade);
      }
    }
  }

  // 仅把 trainInteractions 同步到帖子计数（保证 heldout 零泄漏到 computeEngagementHeat）
  const postMap = new Map(posts.map((p) => [p.record.id, p.record]));
  for (const item of trainInteractions) {
    const rec = postMap.get(item.postId);
    if (!rec) continue;
    if (item.type === "view") rec.viewCount += 1;
    else if (item.type === "like") rec.likeCount += 1;
    else if (item.type === "comment") rec.commentCount += 1;
    else if (item.type === "favorite") rec.favoriteCount += 1;
    else if (item.type === "recreation") rec.recreationCount += 1;
  }

  return {
    seed,
    fixedNowIso: FIXED_NOW_ISO,
    fixedNowMs: FIXED_NOW_MS,
    users,
    posts,
    interactions,
    trainInteractions,
    heldoutInteractions,
    follows,
    blocks,
    guestViewerContext: {
      seasonType: null,
      colorPalette: [],
      stylePreferences: [],
      favoriteColors: [],
      dailyScene: null,
    },
    profileAffinityGrades,
    heldoutGrades,
    observedPostIdsByUser,
    blockedPeersByUser,
    followingByUser,
  };
}

/**
 * 将模拟数据注入完全独立的 InMemoryMemberCStore（仅注入 trainInteractions，严格隔离 heldoutInteractions）
 */
export function createPopulatedMemoryStore(
  fixture: RecommendationFixture,
  options: { includeObservedUserInteractions?: boolean } = {},
): InMemoryMemberCStore {
  const includeObserved = options.includeObservedUserInteractions ?? true;
  const store = new InMemoryMemberCStore();

  for (const u of fixture.users) {
    store.users.set(u.uid, { ...u.account });
    if (u.diagnosis) {
      store.diagnoses.set(u.uid, { ...u.diagnosis });
    }
  }

  for (const fp of fixture.posts) {
    store.posts.set(fp.record.id, { ...fp.record });
  }

  for (const f of fixture.follows) {
    store.follows.set(`${f.followerUid}::${f.followingUid}`, { ...f });
  }

  for (const b of fixture.blocks) {
    store.blocks.set(`${b.blockerUid}::${b.blockedUid}`, { ...b });
  }

  if (includeObserved) {
    for (const item of fixture.trainInteractions) {
      if (item.type === "like") {
        store.likes.set(`${item.postId}::${item.uid}`, {
          postId: item.postId,
          uid: item.uid,
          email: `${item.uid}@eval.colorsense.local`,
          createdAt: item.createdAt,
        });
      } else if (item.type === "favorite") {
        const post = store.posts.get(item.postId);
        store.favorites.set(`${item.postId}::${item.uid}`, {
          postId: item.postId,
          uid: item.uid,
          sceneCategory: post?.scenes[0] ?? "日常",
          styleCategory: post?.styles[0] ?? "通用",
          note: "",
          snapshot: post
            ? {
                title: post.title,
                authorName: post.userName,
                coverUrl: post.coverUrl,
                adaptedSeasons: [...post.adaptedSeasons],
                colorPalette: [...post.colorPalette],
                isAiGenerated: post.isAiGenerated,
              }
            : null,
          createdAt: item.createdAt,
          updatedAt: item.createdAt,
        });
      } else if (item.type === "comment") {
        store.comments.set(item.id, {
          id: item.id,
          postId: item.postId,
          uid: item.uid,
          userEmail: `${item.uid}@eval.colorsense.local`,
          userName: item.uid,
          parentId: null,
          content: "配色很有参考价值",
          status: "published",
          createdAt: item.createdAt,
          updatedAt: item.createdAt,
        });
      } else if (item.type === "view" || item.type === "recreation") {
        const eventType = item.type === "view" ? "view" : "recreation_confirmed";
        const dedupeKey = `${item.uid}::${item.postId}::${eventType}`;
        store.engagementEvents.set(`${item.postId}::${eventType}::${dedupeKey}`, {
          id: item.id,
          postId: item.postId,
          eventType,
          actorUid: item.uid,
          dedupeKey,
          metadata: null,
          createdAt: item.createdAt,
        });
      }
    }
  }

  return store;
}
