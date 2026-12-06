import test from "node:test";
import assert from "node:assert/strict";
import { toCreatorContextDTO, toPublicUserDTO } from "../src/lib/member-c/dto.ts";
import { rankAndFilterPosts, type ViewerRankingContext } from "../src/lib/member-c/ranking.ts";
import { canTransitionPostStatus } from "../src/lib/member-c/state-machine.ts";
import type { CommunityPostRecord, UserAccountRecord } from "../src/lib/member-c/types.ts";
import { isSafePublicMediaUrl, parseFeedQuery, sanitizePlainText } from "../src/lib/member-c/validation.ts";

function makePost(overrides: Partial<CommunityPostRecord> & { id: string }): CommunityPostRecord {
  const now = "2026-12-03T10:00:00.000Z";
  return {
    uid: "author-1",
    userEmail: "author1@example.com",
    userName: "Author 1",
    title: "默认穿搭标题",
    content: "这是一条默认长度超过二十个字的穿搭心得内容记录。",
    coverUrl: null,
    media: [],
    authorSeason: null,
    adaptedSeasons: [],
    seasonType: null,
    colorPalette: [],
    tags: [],
    scenes: [],
    styles: [],
    outfitItems: [],
    sourceType: "manual",
    sourceId: null,
    sourceVersion: null,
    isAiGenerated: false,
    aiLabel: "",
    status: "published",
    allowRecreation: true,
    userConfirmedAt: now,
    publishedAt: now,
    reviewedBy: "mod-1",
    reviewedAt: now,
    reviewNote: "ok",
    idempotencyKey: null,
    payloadHash: null,
    revision: 1,
    viewCount: 10,
    likeCount: 5,
    commentCount: 2,
    favoriteCount: 3,
    recreationCount: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("C-T03/C-T06: public user DTO strictly respects privacy allowlist and excludes private fields", () => {
  const account: UserAccountRecord = {
    userId: "u-private",
    email: "secret-email@example.com",
    nickname: "小蓝",
    bio: "只公开简介和季型",
    avatarUrl: "",
    role: "user",
    legacyRole: "normal",
    onboardingCompleted: true,
    personaSkipped: false,
    profile: {
      requiredInfo: { gender: "女性", ageRange: "25-34", dailyScene: "职场通勤" },
      optionalInfo: { stylePreferences: ["极简"], makeupPreferences: [], favoriteColors: ["#578af4"] },
      externalFeatures: { faceContour: [], facialDetails: [], skinHairContrast: [] },
      styleTendency: { values: [] },
      aiPromptReady: true,
      promptContext: {
        summaryText: "private",
        tags: [],
        promptFields: {
          gender: "女性",
          ageRange: "25-34",
          dailyScene: "职场通勤",
          skinTone: "",
          eyeColor: "",
          hairColor: "",
          faceContour: [],
          facialDetails: [],
          skinHairContrast: [],
          styleTendency: [],
          stylePreferences: ["极简"],
          makeupPreferences: [],
          favoriteColors: [],
        },
      },
    },
    persona: {
      positioning: ["极简", "职场"],
      audienceGoals: ["穿搭分享"],
      visualPreferences: ["杂志"],
      commonWords: ["高级感"],
      forbiddenWords: ["夸张"],
      publishPlatforms: ["小红书"],
    },
    privacySettings: {
      noFace: true,
      preserveSkinTone: true,
      noUnauthorizedPortrait: true,
      publicFields: ["bio", "seasonType"],
    },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
  };

  const dto = toPublicUserDTO(
    account,
    {
      id: "diag-1",
      seasonType: "summer",
      confidence: 0.9,
      colorPalette: ["#B8D4E8"],
      diagnosisStatus: "CONFIDENT",
      hasValidSeasonResult: true,
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    { publishedPosts: 3, followers: 10, following: 4, totalLikes: 20 },
    { isSelf: false, isFollowing: false, isBlocked: false },
  );

  assert.equal(dto.nickname, "小蓝");
  assert.equal(dto.bio, "只公开简介和季型");
  assert.equal(dto.seasonType, "summer");
  // 未在 publicFields 中勾选的字段必须为 null
  assert.equal(dto.positioning, null);
  assert.equal(dto.visualPreferences, null);
  assert.equal(dto.colorPalette, null);
  assert.equal(dto.stats, null);
  // 绝不允许出现邮箱或私有人设字段
  assert.equal("email" in dto, false);
  assert.equal("persona" in dto, false);
  assert.equal("profile" in dto, false);
});

test("C-T07: B creator-context allows run overrides without bypassing server privacy locks", () => {
  const account: UserAccountRecord = {
    userId: "u-1",
    email: "u1@example.com",
    nickname: "U1",
    bio: "",
    avatarUrl: "",
    role: "user",
    legacyRole: null,
    onboardingCompleted: false,
    personaSkipped: false,
    profile: null,
    persona: {
      positioning: ["职场"],
      audienceGoals: ["穿搭分享"],
      visualPreferences: ["自然纪实"],
      copyTone: "克制",
      copyLanguage: "zh-CN",
      copyLength: "short",
      commonWords: ["通勤"],
      forbiddenWords: [],
      publishPlatforms: ["小红书"],
    },
    privacySettings: {
      noFace: true,
      preserveSkinTone: true,
      noUnauthorizedPortrait: true,
      publicFields: ["bio"],
    },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };

  const ctx = toCreatorContextDTO(account, null, {
    overrideStyle: "复古",
    overridePlatform: "站内社区",
    // 客户端企图放宽隐私锁，必须无效
    noFace: false,
    preserveSkinTone: false,
    noUnauthorizedPortrait: false,
  });

  assert.equal(ctx.aestheticArchive.seasonType, "unknown");
  assert.equal(ctx.aestheticArchive.seasonUncertain, true);
  assert.equal(ctx.effectiveRunConfig.style, "复古");
  assert.equal(ctx.effectiveRunConfig.platform, "站内社区");
  assert.equal(ctx.privacyLocks.noFace, true);
  assert.equal(ctx.privacyLocks.preserveSkinTone, true);
  assert.equal(ctx.privacyLocks.noUnauthorizedPortrait, true);
});

test("C-T04/C-T15: state machine rejects invalid post transitions", () => {
  assert.equal(canTransitionPostStatus("pending_review", "published"), true);
  assert.equal(canTransitionPostStatus("published", "hidden"), true);
  assert.equal(canTransitionPostStatus("deleted", "published"), false);
  assert.equal(canTransitionPostStatus("rejected", "hidden"), false);
});

test("C-T09/C-T17: validation blocks unsafe media URLs, signed tokens, and XSS tags", () => {
  assert.equal(isSafePublicMediaUrl("https://cdn.example.com/look.jpg"), true);
  assert.equal(isSafePublicMediaUrl("/images/look.png"), true);
  assert.equal(isSafePublicMediaUrl("javascript:alert(1)"), false);
  assert.equal(isSafePublicMediaUrl("data:image/png;base64,abc"), false);
  assert.equal(isSafePublicMediaUrl("https://cdn.example.com/private.jpg?signature=secret"), false);
  assert.equal(sanitizePlainText("<script>alert(1)</script>"), "＜script＞alert(1)＜/script＞");

  const invalidLimit = parseFeedQuery(new URLSearchParams("limit=999"));
  assert.equal(invalidLimit.ok, false);
});

test("C-T08/C-T29: ranking handles no-diagnosis, same-season vs author-season, legacy text, and v1/v2 determinism", () => {
  const dataset: CommunityPostRecord[] = [
    // 1. 历史纯文字帖，无图无色盘，authorSeason 为 summer，但适配 winter
    makePost({
      id: "p-legacy",
      uid: "u-a",
      title: "历史文本分享",
      content: "这是一条没有图片的早期纯文本通勤穿搭经验总结，适合冬季冷静高对比色。",
      authorSeason: "summer",
      adaptedSeasons: ["winter"],
      sourceType: "legacy",
      likeCount: 12,
      publishedAt: "2026-12-01T10:00:00.000Z",
    }),
    // 2. 结构化新帖，适配 summer，作者本身是 autumn
    makePost({
      id: "p-summer-struct",
      uid: "u-b",
      title: "夏型雾霾蓝通勤针织",
      content: "低饱和冷调雾霾蓝与烟粉色搭配，显白且适合职场日常通勤。",
      authorSeason: "autumn",
      adaptedSeasons: ["summer"],
      colorPalette: ["#B8D4E8", "#E8C8D8"],
      scenes: ["通勤"],
      styles: ["极简"],
      media: [
        { url: "/a.jpg", alt: "图1", order: 0 },
        { url: "/b.jpg", alt: "图2", order: 1 },
      ],
      outfitItems: [{ name: "雾霾蓝针织", category: "上装", owned: true }],
      likeCount: 8,
      favoriteCount: 6,
      publishedAt: "2026-12-03T08:00:00.000Z",
    }),
    // 3. 同一高频作者 u-b 的第二篇夏型帖子（验证 V2 去中心化阻尼）
    makePost({
      id: "p-summer-2",
      uid: "u-b",
      title: "夏型浅紫连衣裙",
      content: "薰衣草紫与浅灰搭配，温柔浪漫。",
      authorSeason: "autumn",
      adaptedSeasons: ["summer"],
      colorPalette: ["#D4B8E0"],
      scenes: ["约会"],
      styles: ["法式"],
      media: [{ url: "/c.jpg", alt: "图1", order: 0 }],
      likeCount: 8,
      favoriteCount: 6,
      publishedAt: "2026-12-03T07:00:00.000Z",
    }),
    // 4. 跨季型高互动春型帖子
    makePost({
      id: "p-spring-hot",
      uid: "u-c",
      title: "春日明媚杏色穿搭",
      content: "温暖明快的春季配色，适合周末出游。",
      authorSeason: "spring",
      adaptedSeasons: ["spring"],
      colorPalette: ["#FFB5A7", "#FFE5A0"],
      scenes: ["旅行"],
      styles: ["清新"],
      media: [{ url: "/d.jpg", alt: "图1", order: 0 }],
      likeCount: 30,
      commentCount: 10,
      favoriteCount: 15,
      publishedAt: "2026-12-03T09:00:00.000Z",
    }),
  ];

  // 同季型流严格按 adaptedSeasons 过滤，不能把 authorSeason=summer 的 p-legacy 当作夏型帖子
  const summerViewer: ViewerRankingContext = {
    uid: "viewer-summer",
    seasonType: "summer",
    colorPalette: ["#B8D4E8", "#D4B8E0"],
    stylePreferences: ["极简"],
    favoriteColors: ["#B8D4E8"],
    dailyScene: "通勤",
  };

  const sameSeason = rankAndFilterPosts(
    dataset,
    { feed: "same_season", algorithm: "v2" },
    summerViewer,
    new Set(),
    new Date("2026-12-03T12:00:00.000Z").getTime(),
  );
  assert.deepEqual(
    sameSeason.items.map((i) => i.post.id),
    ["p-summer-struct", "p-summer-2"],
  );

  // 推荐流支持跨季型出现且结果可复现
  const recRun1 = rankAndFilterPosts(
    dataset,
    { feed: "recommended", algorithm: "v2" },
    summerViewer,
    new Set(),
    new Date("2026-12-03T12:00:00.000Z").getTime(),
  );
  const recRun2 = rankAndFilterPosts(
    dataset,
    { feed: "recommended", algorithm: "v2" },
    summerViewer,
    new Set(),
    new Date("2026-12-03T12:00:00.000Z").getTime(),
  );
  assert.deepEqual(
    recRun1.items.map((i) => i.post.id),
    recRun2.items.map((i) => i.post.id),
  );
  assert.equal(recRun1.items[0].post.id, "p-summer-struct");
  assert.equal(recRun1.items.some((i) => i.post.id === "p-spring-hot"), true);
  assert.equal(recRun1.items.some((i) => i.post.id === "p-legacy"), true);

  // 无诊断冷启动用户：历史纯文字帖与其余帖子均参与排序，同季型为空但不报错
  const coldViewer: ViewerRankingContext = {
    uid: "viewer-cold",
    seasonType: null,
    colorPalette: [],
    stylePreferences: [],
    favoriteColors: [],
    dailyScene: null,
  };
  const coldSame = rankAndFilterPosts(dataset, { feed: "same_season" }, coldViewer, new Set());
  assert.equal(coldSame.total, 0);

  const coldRec = rankAndFilterPosts(dataset, { feed: "recommended", algorithm: "v2" }, coldViewer, new Set());
  assert.equal(coldRec.total, 4);

  // 不同偏好产生不同排序（旅行偏好 vs 通勤夏型偏好）
  const travelViewer: ViewerRankingContext = {
    uid: "viewer-spring",
    seasonType: "spring",
    colorPalette: ["#FFB5A7"],
    stylePreferences: ["清新"],
    favoriteColors: ["#FFB5A7"],
    dailyScene: "旅行",
  };
  const travelRec = rankAndFilterPosts(dataset, { feed: "recommended", algorithm: "v2" }, travelViewer, new Set());
  assert.equal(travelRec.items[0].post.id, "p-spring-hot");

  // C-T29: V1 与 V2 对比（V2 对同一作者 u-b 的第二篇帖子施加去中心化阻尼）
  const v1Rec = rankAndFilterPosts(
    dataset,
    { feed: "recommended", algorithm: "v1" },
    summerViewer,
    new Set(),
    new Date("2026-12-03T12:00:00.000Z").getTime(),
  );
  const v2UbSecond = recRun1.items.find((i) => i.post.id === "p-summer-2")?.breakdown;
  const v1UbSecond = v1Rec.items.find((i) => i.post.id === "p-summer-2")?.breakdown;
  assert.ok(v2UbSecond && v1UbSecond);
  assert.ok(v2UbSecond.diversityAdjustment < 0);
  assert.equal(v1UbSecond.diversityAdjustment, 0);
});
