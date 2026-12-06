import test from "node:test";
import assert from "node:assert/strict";
import {
  computeEngagementHeat,
  matchesColorFilter,
  matchesFeedFilters,
  rankAndFilterPosts,
  scorePostForViewer,
} from "../src/lib/member-c/ranking.ts";
import type { FeedTab } from "../src/lib/member-c/types.ts";
import { MemberCService } from "../src/lib/server/member-c/service.ts";
import {
  createPopulatedMemoryStore,
  FIXTURE_SEED,
  FIXED_NOW_MS,
  generateRecommendationFixture,
} from "./member-c-recommendation-fixture.ts";
import { runFullEvaluation } from "./member-c-recommendation-eval-runner.ts";

const fixture = generateRecommendationFixture(FIXTURE_SEED);
const store = createPopulatedMemoryStore(fixture, { includeObservedUserInteractions: true });
const service = new MemberCService(store);
const publishedPosts = fixture.posts
  .filter((p) => p.record.status === "published")
  .map((p) => p.record);

test("Eval-00: fixture scale, determinism, time-base consistency, and pagination chain", async () => {
  assert.equal(fixture.users.length, 100);
  assert.equal(fixture.posts.length, 1000);
  assert.equal(fixture.interactions.length, 10000);
  assert.equal(
    fixture.trainInteractions.length + fixture.heldoutInteractions.length,
    fixture.interactions.length,
  );
  assert.ok(publishedPosts.length >= 880 && publishedPosts.length <= 900);

  // 同种子重复生成必须完全一致
  const fixture2 = generateRecommendationFixture(FIXTURE_SEED);
  assert.deepEqual(
    fixture.posts.map((p) => p.record.id),
    fixture2.posts.map((p) => p.record.id),
  );
  assert.deepEqual(
    fixture.interactions.map((i) => `${i.id}:${i.uid}:${i.postId}:${i.split}`),
    fixture2.interactions.map((i) => `${i.id}:${i.uid}:${i.postId}:${i.split}`),
  );

  // 固定 FIXED_NOW_MS 下 rankAndFilterPosts 完全可复现
  const sampleUser = fixture.users[0];
  const r1 = rankAndFilterPosts(
    publishedPosts,
    { feed: "recommended", algorithm: "v2" },
    sampleUser.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  const r2 = rankAndFilterPosts(
    publishedPosts,
    { feed: "recommended", algorithm: "v2" },
    sampleUser.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  assert.deepEqual(
    r1.items.map((x) => `${x.post.id}:${x.breakdown?.total}`),
    r2.items.map((x) => `${x.post.id}:${x.breakdown?.total}`),
  );

  // 完整 MemberCService.listCommunityFeed 分页游标（实际耗时与非空响应，内部使用 Date.now()）
  const page1 = await service.listCommunityFeed(sampleUser.actor, {
    feed: "recommended",
    algorithm: "v2",
    cursor: 0,
    limit: 12,
  });
  const page2 = await service.listCommunityFeed(sampleUser.actor, {
    feed: "recommended",
    algorithm: "v2",
    cursor: page1.nextCursor ?? 12,
    limit: 12,
  });
  assert.equal(page1.posts.length, 12);
  assert.equal(page1.nextCursor, 12);
  assert.equal(page2.posts.length, 12);
  assert.equal(page1.viewerSeason, sampleUser.diagnosis?.seasonType ?? null);
  const page1Ids = new Set(page1.posts.map((p) => p.id));
  assert.equal(page2.posts.some((p) => page1Ids.has(p.id)), false);
});

test("Eval-01: cold-start cohorts (guest, no-diag/no-pref, pref-only, low-confidence diagnosis)", async () => {
  // 1. 游客视角
  const guestRec = await service.listCommunityFeed(null, {
    feed: "recommended",
    algorithm: "v2",
    limit: 12,
  });
  assert.equal(guestRec.posts.length, 12);
  assert.equal(guestRec.viewerSeason, null);

  const guestSameSeason = await service.listCommunityFeed(null, {
    feed: "same_season",
    limit: 12,
  });
  assert.equal(guestSameSeason.posts.length, 0);
  assert.ok(guestSameSeason.feedNotice && guestSameSeason.feedNotice.length > 0);

  // 2. 无诊断无偏好冷启动用户
  const coldUser = fixture.users.find((u) => u.cohort === "cold_start")!;
  const coldRec = await service.listCommunityFeed(coldUser.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 10,
  });
  assert.equal(coldRec.posts.length, 10);
  assert.equal(coldRec.viewerSeason, null);
  for (const p of coldRec.posts) {
    assert.equal(p.rankingBreakdown?.seasonPaletteSimilarity, 0);
    assert.equal(p.rankingBreakdown?.preferenceMatch, 0);
  }

  // 3. 仅偏好无诊断用户：preferenceMatch 生效，same_season 为空
  const prefOnlyUser = fixture.users.find((u) => u.cohort === "pref_only")!;
  const prefOnlySame = await service.listCommunityFeed(prefOnlyUser.actor, {
    feed: "same_season",
    limit: 10,
  });
  assert.equal(prefOnlySame.total, 0);
  const prefOnlyRec = rankAndFilterPosts(
    publishedPosts,
    { feed: "recommended", algorithm: "v2" },
    prefOnlyUser.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  assert.ok(prefOnlyRec.items.slice(0, 10).some((i) => (i.breakdown?.preferenceMatch ?? 0) > 0));

  // 4. 低置信度诊断用户 (hasValidSeasonResult: false)
  const lowConfWithPalette = fixture.users.find(
    (u) => u.cohort === "low_conf_diag" && u.hasResidualPaletteInLowConf,
  )!;
  const lowConfEmptyPalette = fixture.users.find(
    (u) => u.cohort === "low_conf_diag" && !u.hasResidualPaletteInLowConf,
  )!;

  const lowConfSame = await service.listCommunityFeed(lowConfWithPalette.actor, {
    feed: "same_season",
    limit: 10,
  });
  assert.equal(lowConfSame.viewerSeason, null);
  assert.equal(lowConfSame.total, 0);
  assert.ok(lowConfSame.feedNotice);

  // service.ts L345 实际行为：即使 hasValidSeasonResult=false，若 diagnosis.colorPalette 非空仍会参与色盘相似度
  const lowConfResWithPalette = await service.listCommunityFeed(lowConfWithPalette.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 10,
  });
  const lowConfResEmptyPalette = await service.listCommunityFeed(lowConfEmptyPalette.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 10,
  });
  assert.ok(
    lowConfResWithPalette.posts.some((p) => (p.rankingBreakdown?.seasonPaletteSimilarity ?? 0) > 0),
  );
  assert.ok(
    lowConfResEmptyPalette.posts.every((p) => (p.rankingBreakdown?.seasonPaletteSimilarity ?? 0) === 0),
  );
});

test("Eval-02: season matching, neutral untagged legacy posts, cross-season exploration, and strict adaptedSeasons vs authorSeason", () => {
  const summerUser = fixture.users.find(
    (u) => u.cohort === "full_profile" && u.diagnosis?.seasonType === "summer",
  )!;

  // 找出作者本身是 summer 但 adaptedSeasons 不含 summer 的帖子
  const authorSummerAdaptedOther = publishedPosts.filter(
    (p) => p.authorSeason === "summer" && p.adaptedSeasons.length > 0 && !p.adaptedSeasons.includes("summer"),
  );
  assert.ok(authorSummerAdaptedOther.length > 0);

  const sameSeasonRes = rankAndFilterPosts(
    publishedPosts,
    { feed: "same_season", algorithm: "v2" },
    summerUser.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  assert.ok(sameSeasonRes.total > 0);
  const sameSeasonIds = new Set(sameSeasonRes.items.map((i) => i.post.id));
  for (const p of authorSummerAdaptedOther) {
    assert.equal(sameSeasonIds.has(p.id), false, `authorSeason 不得泄漏进 same_season: ${p.id}`);
  }
  for (const item of sameSeasonRes.items) {
    assert.equal(item.post.adaptedSeasons.includes("summer"), true);
  }

  // query.season 筛选也严格按 adaptedSeasons
  const seasonFiltered = publishedPosts.filter((p) => matchesFeedFilters(p, { feed: "latest", season: "summer" }));
  assert.equal(
    seasonFiltered.some((p) => authorSummerAdaptedOther.some((other) => other.id === p.id)),
    false,
  );

  // 未标季型 legacy 帖获得中性分 (0.45)，跨季型 V2(0.25) > V1(0.15)
  const untaggedLegacy = fixture.posts.find(
    (p) => p.archetype === "legacy_untagged" && p.record.colorPalette.length === 0,
  )!.record;
  const crossPost = authorSummerAdaptedOther[0];
  const viewerNoPaletteMismatch = { ...summerUser.viewerContext, colorPalette: [] };

  const legacyBreakdown = scorePostForViewer(untaggedLegacy, viewerNoPaletteMismatch, FIXED_NOW_MS, "v2");
  const crossV2 = scorePostForViewer(
    { ...crossPost, colorPalette: [] },
    viewerNoPaletteMismatch,
    FIXED_NOW_MS,
    "v2",
  );
  const crossV1 = scorePostForViewer(
    { ...crossPost, colorPalette: [] },
    viewerNoPaletteMismatch,
    FIXED_NOW_MS,
    "v1",
  );

  assert.equal(legacyBreakdown.seasonPaletteSimilarity, 0.45);
  assert.equal(crossV2.seasonPaletteSimilarity, 0.25);
  assert.equal(crossV1.seasonPaletteSimilarity, 0.15);
});

test("Eval-03: style/persona/scene preference matching and Chinese color name vs Hex favoriteColors boundary", () => {
  const cnUser = fixture.users.find((u) => u.cohort === "cn_color_pref")!;
  const sameSeasonFullUser = fixture.users.find(
    (u) => u.cohort === "full_profile" && u.diagnosis?.seasonType === cnUser.diagnosis?.seasonType,
  )!;

  // 确认中文色名在 query.color 过滤链路可命中（COLOR_KEYWORD_HEX_MAP）
  const summerBluePost = publishedPosts.find((p) => p.colorPalette.some((h) => h.toLowerCase().startsWith("#b8")))!;
  assert.equal(matchesColorFilter(summerBluePost, "雾霾蓝"), true);

  // 但在推荐排序 computePreferenceMatch 中，仅支持 #RRGGBB Hex；中文色名无法命中并稀释 total 分母
  const probePost = fixture.posts.find(
    (p) =>
      p.archetype === "niche_high_match" &&
      p.record.adaptedSeasons.includes(cnUser.diagnosis!.seasonType!),
  )!.record;

  const cnOnlyColorViewer = {
    ...cnUser.viewerContext,
    stylePreferences: [],
    dailyScene: null,
  };
  const hexOnlyColorViewer = {
    ...sameSeasonFullUser.viewerContext,
    stylePreferences: [],
    dailyScene: null,
    favoriteColors: [probePost.colorPalette[0]],
  };

  const cnColorScore = scorePostForViewer(probePost, cnOnlyColorViewer, FIXED_NOW_MS, "v2");
  const hexColorScore = scorePostForViewer(probePost, hexOnlyColorViewer, FIXED_NOW_MS, "v2");
  assert.equal(cnColorScore.preferenceMatch, 0);
  assert.ok(hexColorScore.preferenceMatch > 0);
});

test("Eval-04: personal interaction history not modeled in recommended, repeat exposure, and following vs recommended", async () => {
  const activeUser = fixture.users.find((u) => u.cohort === "high_active")!;
  const noHistoryStore = createPopulatedMemoryStore(fixture, { includeObservedUserInteractions: false });
  const noHistoryService = new MemberCService(noHistoryStore);

  const feedWithHistory = await service.listCommunityFeed(activeUser.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 30,
  });
  const feedWithoutHistory = await noHistoryService.listCommunityFeed(activeUser.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 30,
  });

  // 个人点赞/收藏/评论/复刻记录不改变 recommended 排序
  assert.deepEqual(
    feedWithHistory.posts.map((p) => `${p.id}:${p.rankingScore}`),
    feedWithoutHistory.posts.map((p) => `${p.id}:${p.rankingScore}`),
  );

  // 关注流严格仅包含关注作者
  const followingSet = fixture.followingByUser.get(activeUser.uid)!;
  const followingFeed = await service.listCommunityFeed(activeUser.actor, {
    feed: "following",
    limit: 50,
  });
  assert.ok(followingFeed.posts.length > 0);
  assert.equal(
    followingFeed.posts.every((p) => followingSet.has(p.author.uid)),
    true,
  );
});

test("Eval-05 & Eval-06: popularity bias and V1 vs V2 diversity/coverage improvements", async () => {
  const report = await runFullEvaluation(FIXTURE_SEED);
  const v1Acc10 = report.v1VsV2Comparison.v1.accuracyByK["10"];
  const v2Acc10 = report.v1VsV2Comparison.v2.accuracyByK["10"];
  const v1Div10 = report.v1VsV2Comparison.v1.diversityByK["10"];
  const v2Div10 = report.v1VsV2Comparison.v2.diversityByK["10"];

  // V2 作者去中心化阻尼有效提升 Top-10 作者去重数、作者覆盖率、季型熵并降低单作者集中度
  assert.ok(v2Div10.meanUniqueAuthors > v1Div10.meanUniqueAuthors);
  assert.ok(v2Div10.meanMaxAuthorShare < v1Div10.meanMaxAuthorShare);
  assert.ok(v2Div10.authorCoverage > v1Div10.authorCoverage);
  assert.ok(v2Div10.meanSeasonEntropyBits > v1Div10.meanSeasonEntropyBits);
  assert.ok(v2Div10.crossSeasonExplorationRatio >= v1Div10.crossSeasonExplorationRatio);

  // V2 降低热度的权重后推荐均值热度低于 V1，但在冷启动/缺偏好分群仍存在高热度低匹配爆款入侵
  assert.ok(v2Div10.recommendedMeanHeat < v1Div10.recommendedMeanHeat);
  assert.ok(v2Div10.catalogCoverage > 0 && v2Div10.catalogCoverage <= 1);
  assert.ok(v2Div10.exposureGini >= 0 && v2Div10.exposureGini <= 1);
  assert.ok(v2Div10.highHeatLowMatchIntrusionRate >= 0 && v2Div10.highHeatLowMatchIntrusionRate <= 1);

  const coldV2 = report.cohortBreakdownAt10.find((r) => r.cohort === "cold_start" && r.algorithm === "v2")!;
  const fullV2 = report.cohortBreakdownAt10.find((r) => r.cohort === "full_profile" && r.algorithm === "v2")!;
  const prefV1 = report.cohortBreakdownAt10.find((r) => r.cohort === "pref_only" && r.algorithm === "v1")!;
  const prefV2 = report.cohortBreakdownAt10.find((r) => r.cohort === "pref_only" && r.algorithm === "v2")!;
  assert.equal(fullV2.highHeatLowMatchRateAt10, 0);
  assert.ok(coldV2.highHeatLowMatchRateAt10 > 0.5);
  assert.ok(prefV2.highHeatLowMatchRateAt10 <= prefV1.highHeatLowMatchRateAt10);

  // 画像相关性与留出互动指标均已产出且有限
  assert.ok(v2Acc10.profilePrecision > 0 && v1Acc10.profilePrecision > 0);
  assert.ok(v2Acc10.heldoutRecall >= 0 && v2Acc10.heldoutNdcg >= 0);

  // 验证单高频作者在 V2 下第二篇帖子明确受到负向 diversityAdjustment，V1 恒为 0
  const viewer = fixture.users[10];
  const prolificUid = fixture.users[0].uid;
  const v2Ranked = rankAndFilterPosts(
    publishedPosts,
    { feed: "recommended", algorithm: "v2" },
    viewer.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  const v1Ranked = rankAndFilterPosts(
    publishedPosts,
    { feed: "recommended", algorithm: "v1" },
    viewer.viewerContext,
    new Set(),
    FIXED_NOW_MS,
  );
  const prolificV2Posts = v2Ranked.items.filter((i) => i.post.uid === prolificUid);
  assert.ok(prolificV2Posts.length >= 2);
  assert.ok(prolificV2Posts.some((i) => (i.breakdown?.diversityAdjustment ?? 0) < 0));
  assert.ok(v1Ranked.items.every((i) => i.breakdown?.diversityAdjustment === 0));
});

test("Eval-07: content visibility and permission isolation across all users and all 5 feeds (0 unauthorized exposure)", async () => {
  const postMap = new Map(fixture.posts.map((p) => [p.record.id, p.record]));
  const feeds: FeedTab[] = ["recommended", "same_season", "latest", "hot", "following"];
  let unauthorizedCount = 0;

  // 检查全部 100 名用户 + 游客在全 5 个信息流中的前 100 条结果
  for (const viewer of [null, ...fixture.users]) {
    const blockedPeers = viewer ? fixture.blockedPeersByUser.get(viewer.uid) ?? new Set<string>() : new Set<string>();
    for (const feed of feeds) {
      if (!viewer && feed === "following") {
        await assert.rejects(
          () => service.listCommunityFeed(null, { feed: "following", limit: 20 }),
          (err: unknown) =>
            typeof err === "object" && err !== null && "status" in err && (err as { status: number }).status === 401,
        );
        continue;
      }
      const res = await service.listCommunityFeed(viewer ? viewer.actor : null, {
        feed,
        algorithm: "v2",
        limit: 100,
      });
      for (const dto of res.posts) {
        const raw = postMap.get(dto.id);
        if (!raw || raw.status !== "published" || dto.status !== "published") {
          unauthorizedCount += 1;
        }
        if (blockedPeers.has(dto.author.uid)) {
          unauthorizedCount += 1;
        }
      }
    }
  }

  assert.equal(unauthorizedCount, 0);

  // 专门验证单向屏蔽双方均不可见对方帖子
  const blocker = fixture.users.find((u) => u.uid === "user-009")!;
  const blockedAuthor = fixture.users.find((u) => u.uid === "user-001")!;
  const blockerLatest = await service.listCommunityFeed(blocker.actor, { feed: "latest", limit: 100 });
  const blockedLatest = await service.listCommunityFeed(blockedAuthor.actor, { feed: "latest", limit: 100 });
  assert.equal(blockerLatest.posts.some((p) => p.author.uid === "user-001"), false);
  assert.equal(blockedLatest.posts.some((p) => p.author.uid === "user-009"), false);
});

test("Eval-08: resilience on dirty/anomalous posts (no NaN, no crash, finite bounded scores)", () => {
  const dirtyPosts = fixture.posts.filter((p) => p.archetype === "dirty").map((p) => p.record);
  assert.equal(dirtyPosts.length, 10);

  const viewers = [fixture.guestViewerContext, fixture.users[0].viewerContext, fixture.users[65].viewerContext];
  for (const viewer of viewers) {
    for (const alg of ["v1", "v2"] as const) {
      const ranked = rankAndFilterPosts(
        dirtyPosts,
        { feed: "recommended", algorithm: alg },
        viewer,
        new Set(),
        FIXED_NOW_MS,
      );
      assert.equal(ranked.total, dirtyPosts.length);
      for (const item of ranked.items) {
        const b = item.breakdown!;
        const heat = computeEngagementHeat(item.post, FIXED_NOW_MS);
        const vals = [
          b.seasonPaletteSimilarity,
          b.preferenceMatch,
          b.contentQuality,
          b.engagementHeat,
          b.freshness,
          b.diversityAdjustment,
          b.total,
          heat,
        ];
        for (const v of vals) {
          assert.equal(Number.isFinite(v), true, `检测到非有限数值 (${item.post.id}, alg=${alg})`);
        }
        assert.ok(b.seasonPaletteSimilarity >= 0 && b.seasonPaletteSimilarity <= 1);
        assert.ok(b.preferenceMatch >= 0 && b.preferenceMatch <= 1);
        assert.ok(b.contentQuality >= 0 && b.contentQuality <= 1);
        assert.ok(b.engagementHeat >= 0 && b.engagementHeat <= 1);
        assert.ok(b.freshness >= 0 && b.freshness <= 1);
        assert.ok(b.diversityAdjustment >= -0.18 && b.diversityAdjustment <= 0.025);
        assert.ok(b.total >= 0 && b.total <= 1.025);
      }

      // 筛选链在脏数据上亦不崩溃
      assert.doesNotThrow(() => {
        for (const p of dirtyPosts) {
          matchesFeedFilters(p, {
            feed: "recommended",
            keyword: "穿搭",
            color: "#B8D4E8",
            scene: "通勤",
            style: "极简",
          });
        }
      });
    }
  }
});
