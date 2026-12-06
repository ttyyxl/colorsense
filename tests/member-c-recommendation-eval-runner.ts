import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  computeEngagementHeat,
  rankAndFilterPosts,
  scorePostForViewer,
  type ViewerRankingContext,
} from "../src/lib/member-c/ranking.ts";
import type { CommunityPostRecord, FeedTab } from "../src/lib/member-c/types.ts";
import { MemberCService } from "../src/lib/server/member-c/service.ts";
import {
  createPopulatedMemoryStore,
  FIXTURE_SEED,
  FIXED_NOW_ISO,
  FIXED_NOW_MS,
  generateRecommendationFixture,
  type FixtureUser,
  type RecommendationFixture,
  type UserCohort,
} from "./member-c-recommendation-fixture.ts";

export interface AccuracyMetricsAtK {
  k: number;
  profilePrecision: number;
  profileRecall: number;
  profileNdcg: number;
  profileEvaluatedUsers: number;
  heldoutPrecision: number;
  heldoutRecall: number;
  heldoutNdcg: number;
  heldoutEvaluatedUsers: number;
}

export interface DiversityCoverageMetricsAtK {
  k: number;
  catalogCoverage: number;
  authorCoverage: number;
  globalSeasonCoverage: number;
  meanPerUserSeasonCoverage: number;
  meanUniqueAuthors: number;
  meanMaxAuthorShare: number;
  meanSeasonEntropyBits: number;
  crossSeasonExplorationRatio: number;
  highHeatLowMatchIntrusionRate: number;
  viralArchetypeIntrusionRate: number;
  exposureGini: number;
  recommendedMeanHeat: number;
  catalogMeanHeat: number;
  observedRepeatRate: number;
}

export interface LatencyStats {
  samples: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  minMs: number;
  maxMs: number;
}

export interface AlgorithmEvalSummary {
  algorithm: "v1" | "v2";
  accuracyByK: Record<"5" | "10" | "20", AccuracyMetricsAtK>;
  diversityByK: Record<"5" | "10" | "20", DiversityCoverageMetricsAtK>;
}

export interface CohortMetricsRow {
  cohort: UserCohort | "guest";
  userCount: number;
  algorithm: "v1" | "v2";
  profilePrecisionAt10: number;
  profileRecallAt10: number;
  profileNdcgAt10: number;
  heldoutRecallAt10: number;
  heldoutNdcgAt10: number;
  meanUniqueAuthorsAt10: number;
  highHeatLowMatchRateAt10: number;
  observedRepeatRateAt10: number;
  meanPreferenceBreakdownTop10: number;
  meanSeasonBreakdownTop10: number;
}

export interface FeedComparisonRow {
  feed: FeedTab;
  algorithm: "v1" | "v2" | "n/a";
  profilePrecisionAt10: number;
  profileRecallAt10: number;
  profileNdcgAt10: number;
  heldoutRecallAt10: number;
  heldoutNdcgAt10: number;
  meanUniqueAuthorsAt10: number;
  exposureGiniAt10: number;
  highHeatLowMatchRateAt10: number;
  observedRepeatRateAt10: number;
  nonEmptyUsers: number;
}

export interface EvaluationReportPayload {
  meta: {
    generatedFor: "Member C Community Recommendation Offline Evaluation";
    seed: number;
    fixedNowIso: string;
    fixedNowMs: number;
    timeBaseNote: string;
    disclaimer: string;
  };
  datasetSummary: {
    totalUsers: number;
    cohortCounts: Record<UserCohort, number>;
    totalPosts: number;
    publishedPosts: number;
    nonPublicPosts: number;
    dirtyPosts: number;
    postStatusCounts: Record<string, number>;
    postArchetypeCounts: Record<string, number>;
    totalInteractions: number;
    trainInteractions: number;
    heldoutInteractions: number;
    interactionTypeCounts: Record<string, number>;
    followEdges: number;
    blockEdges: number;
    distinctPublishedAuthors: number;
    catalogMeanHeat: number;
    topDecileHeatThreshold: number;
  };
  v1VsV2Comparison: {
    v1: AlgorithmEvalSummary;
    v2: AlgorithmEvalSummary;
    deltasAt10: {
      profilePrecision: number;
      profileRecall: number;
      profileNdcg: number;
      heldoutPrecision: number;
      heldoutRecall: number;
      heldoutNdcg: number;
      catalogCoverage: number;
      authorCoverage: number;
      meanUniqueAuthors: number;
      meanMaxAuthorShare: number;
      meanSeasonEntropyBits: number;
      crossSeasonExplorationRatio: number;
      highHeatLowMatchIntrusionRate: number;
      exposureGini: number;
      observedRepeatRate: number;
    };
  };
  cohortBreakdownAt10: CohortMetricsRow[];
  feedComparisonAt10: FeedComparisonRow[];
  diagnosticChecks: {
    cnColorPrefVsFullProfileAt10: {
      cnColorPrefMeanPrefScore: number;
      fullProfileMeanPrefScore: number;
      cnColorPrefUsers: number;
      cnOnlyColorProbePrefMatch: number;
      hexOnlyColorProbePrefMatch: number;
    };
    lowConfResidualPaletteCheck: {
      withResidualPaletteMeanSeasonScore: number;
      withoutResidualPaletteMeanSeasonScore: number;
    };
    personalHistoryInvarianceCheck: {
      sampleUserUid: string;
      identicalOrderWithVsWithoutPersonalHistory: boolean;
      maxScoreDelta: number;
    };
    dirtyDataCheck: {
      dirtyPostCount: number;
      nanOrInfiniteCount: number;
      outOfRangeScoreCount: number;
    };
  };
  permissionSecurityAudit: {
    checkedViewerCount: number;
    checkedFeedCalls: number;
    unauthorizedNonPublicCount: number;
    unauthorizedBlockedPeerCount: number;
    unauthorizedExposureCount: number;
    guestFollowingUnauthorizedRejected401: boolean;
  };
  latencyBenchmarkMs: {
    rankAndFilterPostsV1: LatencyStats;
    rankAndFilterPostsV2: LatencyStats;
    serviceListFeedV1Limit20: LatencyStats;
    serviceListFeedV2Limit20: LatencyStats;
  };
  notApplicableMetrics: Array<{
    metric: string;
    reason: string;
  }>;
}

function round(val: number, digits = 6): number {
  if (!Number.isFinite(val)) return 0;
  const factor = Math.pow(10, digits);
  return Math.round(val * factor) / factor;
}

function computeDcg(rels: number[]): number {
  let dcg = 0;
  for (let i = 0; i < rels.length; i++) {
    const gain = Math.pow(2, rels[i]) - 1;
    dcg += gain / Math.log2(i + 2);
  }
  return dcg;
}

function computeNdcgAtK(rankedIds: string[], gradeMap: Map<string, 0 | 1 | 2 | 3>, k: number): number | null {
  const allPositives = Array.from(gradeMap.values()).filter((g) => g > 0).sort((a, b) => b - a);
  if (allPositives.length === 0) return null;
  const idcg = computeDcg(allPositives.slice(0, k));
  if (idcg <= 0) return null;
  const topRels = rankedIds.slice(0, k).map((id) => gradeMap.get(id) ?? 0);
  return computeDcg(topRels) / idcg;
}

function computeGini(counts: number[]): number {
  const n = counts.length;
  if (n === 0) return 0;
  const sorted = [...counts].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (i + 1) * sorted[i];
  }
  return (2 * weighted) / (n * sum) - (n + 1) / n;
}

function computeShannonEntropyBits(labels: string[]): number {
  if (labels.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const label of labels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  let entropy = 0;
  for (const c of counts.values()) {
    const p = c / labels.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function summarizeLatency(samplesMs: number[]): LatencyStats {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const pct = (p: number) => sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))] ?? 0;
  return {
    samples: n,
    meanMs: round(n > 0 ? sum / n : 0, 4),
    p50Ms: round(pct(0.5), 4),
    p95Ms: round(pct(0.95), 4),
    p99Ms: round(pct(0.99), 4),
    minMs: round(sorted[0] ?? 0, 4),
    maxMs: round(sorted[n - 1] ?? 0, 4),
  };
}

function getVisiblePublishedPostsForUser(
  allPublishedPosts: CommunityPostRecord[],
  blockedPeers: Set<string>,
): CommunityPostRecord[] {
  return allPublishedPosts.filter((p) => !blockedPeers.has(p.uid));
}

function evaluateFeedAtK(params: {
  fixture: RecommendationFixture;
  publishedPosts: CommunityPostRecord[];
  archetypeMap: Map<string, string>;
  heatMap: Map<string, number>;
  topDecileHeatThreshold: number;
  catalogMeanHeat: number;
  feed: FeedTab;
  algorithm: "v1" | "v2";
  kValues: number[];
  userFilter?: (u: FixtureUser) => boolean;
}): {
  accuracyByK: Map<number, AccuracyMetricsAtK>;
  diversityByK: Map<number, DiversityCoverageMetricsAtK>;
  nonEmptyUsers: number;
} {
  const {
    fixture,
    publishedPosts,
    archetypeMap,
    heatMap,
    topDecileHeatThreshold,
    catalogMeanHeat,
    feed,
    algorithm,
    kValues,
    userFilter,
  } = params;

  const targetUsers = userFilter ? fixture.users.filter(userFilter) : fixture.users;
  const distinctCatalogAuthors = new Set(publishedPosts.map((p) => p.uid));

  const rankedByUser = new Map<string, Array<{ post: CommunityPostRecord }>>();
  let nonEmptyUsers = 0;

  for (const u of targetUsers) {
    const visible = getVisiblePublishedPostsForUser(
      publishedPosts,
      fixture.blockedPeersByUser.get(u.uid) ?? new Set(),
    );
    const followingSet = fixture.followingByUser.get(u.uid) ?? new Set<string>();
    const res = rankAndFilterPosts(
      visible,
      { feed, algorithm },
      u.viewerContext,
      followingSet,
      fixture.fixedNowMs,
    );
    rankedByUser.set(u.uid, res.items);
    if (res.items.length > 0) nonEmptyUsers += 1;
  }

  const accuracyByK = new Map<number, AccuracyMetricsAtK>();
  const diversityByK = new Map<number, DiversityCoverageMetricsAtK>();

  for (const k of kValues) {
    let profPrecSum = 0;
    let profRecSum = 0;
    let profNdcgSum = 0;
    let profPrecUsers = 0;
    let profRecUsers = 0;

    let heldPrecSum = 0;
    let heldRecSum = 0;
    let heldNdcgSum = 0;
    let heldPrecUsers = 0;
    let heldRecUsers = 0;

    const itemImpressions = new Map<string, number>();
    for (const p of publishedPosts) itemImpressions.set(p.id, 0);
    const coveredAuthors = new Set<string>();
    const globalSeasonsCovered = new Set<string>();

    let perUserSeasonCovSum = 0;
    let uniqueAuthorSum = 0;
    let maxAuthorShareSum = 0;
    let seasonEntropySum = 0;
    let crossSeasonSum = 0;
    let crossSeasonUsers = 0;
    let highHeatLowMatchSlots = 0;
    let viralArchetypeSlots = 0;
    let totalSlots = 0;
    let heatSum = 0;
    let repeatSlots = 0;
    let repeatTotalSlots = 0;
    let activeUserCount = 0;

    for (const u of targetUsers) {
      const items = rankedByUser.get(u.uid) ?? [];
      if (items.length === 0) continue;
      activeUserCount += 1;
      const topK = items.slice(0, k);
      const topKIds = topK.map((it) => it.post.id);

      const pGrades = fixture.profileAffinityGrades.get(u.uid)!;
      const hGrades = fixture.heldoutGrades.get(u.uid)!;
      const observed = fixture.observedPostIdsByUser.get(u.uid)!;

      // Profile-Affinity Accuracy
      const profPositives = Array.from(pGrades.values()).filter((g) => g >= 2).length;
      const profHits = topKIds.filter((id) => (pGrades.get(id) ?? 0) >= 2).length;
      profPrecSum += profHits / topK.length;
      profPrecUsers += 1;
      if (profPositives > 0) {
        profRecSum += profHits / profPositives;
        const ndcg = computeNdcgAtK(topKIds, pGrades, k);
        if (ndcg !== null) profNdcgSum += ndcg;
        profRecUsers += 1;
      }

      // Held-out Interaction Accuracy
      const heldPositives = Array.from(hGrades.values()).filter((g) => g >= 2).length;
      if (heldPositives > 0) {
        const heldHits = topKIds.filter((id) => (hGrades.get(id) ?? 0) >= 2).length;
        heldPrecSum += heldHits / topK.length;
        heldPrecUsers += 1;
        heldRecSum += heldHits / heldPositives;
        const hNdcg = computeNdcgAtK(topKIds, hGrades, k);
        if (hNdcg !== null) heldNdcgSum += hNdcg;
        heldRecUsers += 1;
      }

      // Diversity, Coverage, Bias, Repeat
      const authorCounts = new Map<string, number>();
      const userSeasons = new Set<string>();
      const seasonLabels: string[] = [];
      let crossCount = 0;

      for (const entry of topK) {
        const post = entry.post;
        itemImpressions.set(post.id, (itemImpressions.get(post.id) ?? 0) + 1);
        coveredAuthors.add(post.uid);
        authorCounts.set(post.uid, (authorCounts.get(post.uid) ?? 0) + 1);

        const primarySeason = post.adaptedSeasons[0] ?? "untagged";
        seasonLabels.push(primarySeason);
        for (const s of post.adaptedSeasons) {
          userSeasons.add(s);
          globalSeasonsCovered.add(s);
        }

        if (
          u.viewerContext.seasonType &&
          post.adaptedSeasons.length > 0 &&
          !post.adaptedSeasons.includes(u.viewerContext.seasonType)
        ) {
          crossCount += 1;
        }

        const heat = heatMap.get(post.id) ?? 0;
        const grade = pGrades.get(post.id) ?? 0;
        heatSum += heat;
        totalSlots += 1;

        if (heat >= topDecileHeatThreshold && grade === 0) {
          highHeatLowMatchSlots += 1;
        }
        if (archetypeMap.get(post.id) === "viral_low_match" && grade === 0) {
          viralArchetypeSlots += 1;
        }

        if (observed.size > 0) {
          repeatTotalSlots += 1;
          if (observed.has(post.id)) {
            repeatSlots += 1;
          }
        }
      }

      uniqueAuthorSum += authorCounts.size;
      const maxAuthor = Math.max(0, ...authorCounts.values());
      maxAuthorShareSum += maxAuthor / topK.length;
      perUserSeasonCovSum += userSeasons.size / 4;
      seasonEntropySum += computeShannonEntropyBits(seasonLabels);

      if (u.viewerContext.seasonType) {
        crossSeasonSum += crossCount / topK.length;
        crossSeasonUsers += 1;
      }
    }

    const coveredItemsCount = Array.from(itemImpressions.values()).filter((v) => v > 0).length;
    const gini = computeGini(Array.from(itemImpressions.values()));

    accuracyByK.set(k, {
      k,
      profilePrecision: round(profPrecUsers > 0 ? profPrecSum / profPrecUsers : 0),
      profileRecall: round(profRecUsers > 0 ? profRecSum / profRecUsers : 0),
      profileNdcg: round(profRecUsers > 0 ? profNdcgSum / profRecUsers : 0),
      profileEvaluatedUsers: profRecUsers,
      heldoutPrecision: round(heldPrecUsers > 0 ? heldPrecSum / heldPrecUsers : 0),
      heldoutRecall: round(heldRecUsers > 0 ? heldRecSum / heldRecUsers : 0),
      heldoutNdcg: round(heldRecUsers > 0 ? heldNdcgSum / heldRecUsers : 0),
      heldoutEvaluatedUsers: heldRecUsers,
    });

    diversityByK.set(k, {
      k,
      catalogCoverage: round(publishedPosts.length > 0 ? coveredItemsCount / publishedPosts.length : 0),
      authorCoverage: round(distinctCatalogAuthors.size > 0 ? coveredAuthors.size / distinctCatalogAuthors.size : 0),
      globalSeasonCoverage: round(globalSeasonsCovered.size / 4),
      meanPerUserSeasonCoverage: round(activeUserCount > 0 ? perUserSeasonCovSum / activeUserCount : 0),
      meanUniqueAuthors: round(activeUserCount > 0 ? uniqueAuthorSum / activeUserCount : 0, 4),
      meanMaxAuthorShare: round(activeUserCount > 0 ? maxAuthorShareSum / activeUserCount : 0),
      meanSeasonEntropyBits: round(activeUserCount > 0 ? seasonEntropySum / activeUserCount : 0),
      crossSeasonExplorationRatio: round(crossSeasonUsers > 0 ? crossSeasonSum / crossSeasonUsers : 0),
      highHeatLowMatchIntrusionRate: round(totalSlots > 0 ? highHeatLowMatchSlots / totalSlots : 0),
      viralArchetypeIntrusionRate: round(totalSlots > 0 ? viralArchetypeSlots / totalSlots : 0),
      exposureGini: round(gini),
      recommendedMeanHeat: round(totalSlots > 0 ? heatSum / totalSlots : 0),
      catalogMeanHeat: round(catalogMeanHeat),
      observedRepeatRate: round(repeatTotalSlots > 0 ? repeatSlots / repeatTotalSlots : 0),
    });
  }

  return { accuracyByK, diversityByK, nonEmptyUsers };
}

export async function runFullEvaluation(seed = FIXTURE_SEED): Promise<EvaluationReportPayload> {
  const fixture = generateRecommendationFixture(seed);
  const store = createPopulatedMemoryStore(fixture, { includeObservedUserInteractions: true });
  const service = new MemberCService(store);

  const publishedPosts = fixture.posts
    .filter((p) => p.record.status === "published")
    .map((p) => p.record);
  const archetypeMap = new Map(fixture.posts.map((p) => [p.record.id, p.archetype]));

  const heatMap = new Map<string, number>();
  const heatValues: number[] = [];
  for (const p of publishedPosts) {
    const h = computeEngagementHeat(p, fixture.fixedNowMs);
    heatMap.set(p.id, h);
    heatValues.push(h);
  }
  const sortedHeats = [...heatValues].sort((a, b) => a - b);
  const topDecileHeatThreshold = sortedHeats[Math.floor(sortedHeats.length * 0.9)] ?? 0.5;
  const catalogMeanHeat = heatValues.reduce((a, b) => a + b, 0) / Math.max(1, heatValues.length);

  // Dataset summary
  const cohortCounts = {
    full_profile: 0,
    cold_start: 0,
    diag_only: 0,
    pref_only: 0,
    low_conf_diag: 0,
    cn_color_pref: 0,
    high_active: 0,
  } satisfies Record<UserCohort, number>;
  for (const u of fixture.users) cohortCounts[u.cohort] += 1;

  const postStatusCounts: Record<string, number> = {};
  const postArchetypeCounts: Record<string, number> = {};
  for (const fp of fixture.posts) {
    postStatusCounts[fp.record.status] = (postStatusCounts[fp.record.status] ?? 0) + 1;
    postArchetypeCounts[fp.archetype] = (postArchetypeCounts[fp.archetype] ?? 0) + 1;
  }

  const interactionTypeCounts: Record<string, number> = {};
  for (const item of fixture.interactions) {
    interactionTypeCounts[item.type] = (interactionTypeCounts[item.type] ?? 0) + 1;
  }

  // V1 vs V2 全面评估 (K=5, 10, 20)
  const kValues = [5, 10, 20];
  const evalV1 = evaluateFeedAtK({
    fixture,
    publishedPosts,
    archetypeMap,
    heatMap,
    topDecileHeatThreshold,
    catalogMeanHeat,
    feed: "recommended",
    algorithm: "v1",
    kValues,
  });
  const evalV2 = evaluateFeedAtK({
    fixture,
    publishedPosts,
    archetypeMap,
    heatMap,
    topDecileHeatThreshold,
    catalogMeanHeat,
    feed: "recommended",
    algorithm: "v2",
    kValues,
  });

  const toSummary = (
    algorithm: "v1" | "v2",
    res: ReturnType<typeof evaluateFeedAtK>,
  ): AlgorithmEvalSummary => ({
    algorithm,
    accuracyByK: {
      "5": res.accuracyByK.get(5)!,
      "10": res.accuracyByK.get(10)!,
      "20": res.accuracyByK.get(20)!,
    },
    diversityByK: {
      "5": res.diversityByK.get(5)!,
      "10": res.diversityByK.get(10)!,
      "20": res.diversityByK.get(20)!,
    },
  });

  const v1Summary = toSummary("v1", evalV1);
  const v2Summary = toSummary("v2", evalV2);

  const deltasAt10 = {
    profilePrecision: round(v2Summary.accuracyByK["10"].profilePrecision - v1Summary.accuracyByK["10"].profilePrecision),
    profileRecall: round(v2Summary.accuracyByK["10"].profileRecall - v1Summary.accuracyByK["10"].profileRecall),
    profileNdcg: round(v2Summary.accuracyByK["10"].profileNdcg - v1Summary.accuracyByK["10"].profileNdcg),
    heldoutPrecision: round(v2Summary.accuracyByK["10"].heldoutPrecision - v1Summary.accuracyByK["10"].heldoutPrecision),
    heldoutRecall: round(v2Summary.accuracyByK["10"].heldoutRecall - v1Summary.accuracyByK["10"].heldoutRecall),
    heldoutNdcg: round(v2Summary.accuracyByK["10"].heldoutNdcg - v1Summary.accuracyByK["10"].heldoutNdcg),
    catalogCoverage: round(v2Summary.diversityByK["10"].catalogCoverage - v1Summary.diversityByK["10"].catalogCoverage),
    authorCoverage: round(v2Summary.diversityByK["10"].authorCoverage - v1Summary.diversityByK["10"].authorCoverage),
    meanUniqueAuthors: round(v2Summary.diversityByK["10"].meanUniqueAuthors - v1Summary.diversityByK["10"].meanUniqueAuthors, 4),
    meanMaxAuthorShare: round(v2Summary.diversityByK["10"].meanMaxAuthorShare - v1Summary.diversityByK["10"].meanMaxAuthorShare),
    meanSeasonEntropyBits: round(v2Summary.diversityByK["10"].meanSeasonEntropyBits - v1Summary.diversityByK["10"].meanSeasonEntropyBits),
    crossSeasonExplorationRatio: round(v2Summary.diversityByK["10"].crossSeasonExplorationRatio - v1Summary.diversityByK["10"].crossSeasonExplorationRatio),
    highHeatLowMatchIntrusionRate: round(v2Summary.diversityByK["10"].highHeatLowMatchIntrusionRate - v1Summary.diversityByK["10"].highHeatLowMatchIntrusionRate),
    exposureGini: round(v2Summary.diversityByK["10"].exposureGini - v1Summary.diversityByK["10"].exposureGini),
    observedRepeatRate: round(v2Summary.diversityByK["10"].observedRepeatRate - v1Summary.diversityByK["10"].observedRepeatRate),
  };

  // 分群表现（K=10）
  const cohorts: UserCohort[] = [
    "full_profile",
    "cold_start",
    "diag_only",
    "pref_only",
    "low_conf_diag",
    "cn_color_pref",
    "high_active",
  ];
  const cohortBreakdownAt10: CohortMetricsRow[] = [];

  for (const cohort of cohorts) {
    const cohortUsers = fixture.users.filter((u) => u.cohort === cohort);
    for (const alg of ["v1", "v2"] as const) {
      const res = evaluateFeedAtK({
        fixture,
        publishedPosts,
        archetypeMap,
        heatMap,
        topDecileHeatThreshold,
        catalogMeanHeat,
        feed: "recommended",
        algorithm: alg,
        kValues: [10],
        userFilter: (u) => u.cohort === cohort,
      });

      let prefSum = 0;
      let seasonSum = 0;
      let slotCount = 0;
      for (const u of cohortUsers) {
        const visible = getVisiblePublishedPostsForUser(
          publishedPosts,
          fixture.blockedPeersByUser.get(u.uid) ?? new Set(),
        );
        const ranked = rankAndFilterPosts(
          visible,
          { feed: "recommended", algorithm: alg },
          u.viewerContext,
          new Set(),
          fixture.fixedNowMs,
        );
        for (const item of ranked.items.slice(0, 10)) {
          prefSum += item.breakdown?.preferenceMatch ?? 0;
          seasonSum += item.breakdown?.seasonPaletteSimilarity ?? 0;
          slotCount += 1;
        }
      }

      const acc = res.accuracyByK.get(10)!;
      const div = res.diversityByK.get(10)!;
      cohortBreakdownAt10.push({
        cohort,
        userCount: cohortUsers.length,
        algorithm: alg,
        profilePrecisionAt10: acc.profilePrecision,
        profileRecallAt10: acc.profileRecall,
        profileNdcgAt10: acc.profileNdcg,
        heldoutRecallAt10: acc.heldoutRecall,
        heldoutNdcgAt10: acc.heldoutNdcg,
        meanUniqueAuthorsAt10: div.meanUniqueAuthors,
        highHeatLowMatchRateAt10: div.highHeatLowMatchIntrusionRate,
        observedRepeatRateAt10: div.observedRepeatRate,
        meanPreferenceBreakdownTop10: round(slotCount > 0 ? prefSum / slotCount : 0),
        meanSeasonBreakdownTop10: round(slotCount > 0 ? seasonSum / slotCount : 0),
      });
    }
  }

  // 游客视角补充统计
  for (const alg of ["v1", "v2"] as const) {
    const guestRanked = rankAndFilterPosts(
      publishedPosts,
      { feed: "recommended", algorithm: alg },
      fixture.guestViewerContext,
      new Set(),
      fixture.fixedNowMs,
    );
    const top10 = guestRanked.items.slice(0, 10);
    const uniqueAuthors = new Set(top10.map((i) => i.post.uid)).size;
    const highHeatShare =
      top10.filter((it) => (heatMap.get(it.post.id) ?? 0) >= topDecileHeatThreshold).length /
      Math.max(1, top10.length);
    cohortBreakdownAt10.push({
      cohort: "guest",
      userCount: 1,
      algorithm: alg,
      profilePrecisionAt10: 0,
      profileRecallAt10: 0,
      profileNdcgAt10: 0,
      heldoutRecallAt10: 0,
      heldoutNdcgAt10: 0,
      meanUniqueAuthorsAt10: uniqueAuthors,
      highHeatLowMatchRateAt10: round(highHeatShare),
      observedRepeatRateAt10: 0,
      meanPreferenceBreakdownTop10: 0,
      meanSeasonBreakdownTop10: 0,
    });
  }

  // 5 信息流对比（K=10）
  const feedConfigs: Array<{ feed: FeedTab; algorithm: "v1" | "v2"; labelAlg: "v1" | "v2" | "n/a" }> = [
    { feed: "recommended", algorithm: "v1", labelAlg: "v1" },
    { feed: "recommended", algorithm: "v2", labelAlg: "v2" },
    { feed: "same_season", algorithm: "v2", labelAlg: "n/a" },
    { feed: "hot", algorithm: "v2", labelAlg: "n/a" },
    { feed: "latest", algorithm: "v2", labelAlg: "n/a" },
    { feed: "following", algorithm: "v2", labelAlg: "n/a" },
  ];
  const feedComparisonAt10: FeedComparisonRow[] = [];
  for (const cfg of feedConfigs) {
    const res = evaluateFeedAtK({
      fixture,
      publishedPosts,
      archetypeMap,
      heatMap,
      topDecileHeatThreshold,
      catalogMeanHeat,
      feed: cfg.feed,
      algorithm: cfg.algorithm,
      kValues: [10],
    });
    const acc = res.accuracyByK.get(10)!;
    const div = res.diversityByK.get(10)!;
    feedComparisonAt10.push({
      feed: cfg.feed,
      algorithm: cfg.labelAlg,
      profilePrecisionAt10: acc.profilePrecision,
      profileRecallAt10: acc.profileRecall,
      profileNdcgAt10: acc.profileNdcg,
      heldoutRecallAt10: acc.heldoutRecall,
      heldoutNdcgAt10: acc.heldoutNdcg,
      meanUniqueAuthorsAt10: div.meanUniqueAuthors,
      exposureGiniAt10: div.exposureGini,
      highHeatLowMatchRateAt10: div.highHeatLowMatchIntrusionRate,
      observedRepeatRateAt10: div.observedRepeatRate,
      nonEmptyUsers: res.nonEmptyUsers,
    });
  }

  // 诊断检查
  const cnRowV2 = cohortBreakdownAt10.find((r) => r.cohort === "cn_color_pref" && r.algorithm === "v2")!;
  const fullRowV2 = cohortBreakdownAt10.find((r) => r.cohort === "full_profile" && r.algorithm === "v2")!;
  const cnUserSample = fixture.users.find((u) => u.cohort === "cn_color_pref")!;
  const cnProbePost = fixture.posts.find(
    (p) =>
      p.archetype === "niche_high_match" &&
      p.record.adaptedSeasons.includes(cnUserSample.diagnosis!.seasonType!),
  )!.record;
  const cnOnlyColorProbePrefMatch = scorePostForViewer(
    cnProbePost,
    { ...cnUserSample.viewerContext, stylePreferences: [], dailyScene: null },
    fixture.fixedNowMs,
    "v2",
  ).preferenceMatch;
  const hexOnlyColorProbePrefMatch = scorePostForViewer(
    cnProbePost,
    {
      ...cnUserSample.viewerContext,
      stylePreferences: [],
      dailyScene: null,
      favoriteColors: [cnProbePost.colorPalette[0]],
    },
    fixture.fixedNowMs,
    "v2",
  ).preferenceMatch;

  const lowConfWithPalette = fixture.users.filter((u) => u.cohort === "low_conf_diag" && u.hasResidualPaletteInLowConf);
  const lowConfNoPalette = fixture.users.filter((u) => u.cohort === "low_conf_diag" && !u.hasResidualPaletteInLowConf);
  const meanSeasonScoreForGroup = (group: FixtureUser[]) => {
    let sum = 0;
    let cnt = 0;
    for (const u of group) {
      const res = rankAndFilterPosts(publishedPosts, { feed: "recommended", algorithm: "v2" }, u.viewerContext, new Set(), fixture.fixedNowMs);
      for (const it of res.items.slice(0, 10)) {
        sum += it.breakdown?.seasonPaletteSimilarity ?? 0;
        cnt += 1;
      }
    }
    return round(cnt > 0 ? sum / cnt : 0);
  };

  // 个人历史互动不影响 recommended 排序检验（剥离 store 中个人点赞/收藏/评论/事件，保持帖子计数不变）
  const sampleHighActive = fixture.users.find((u) => u.cohort === "high_active")!;
  const emptyHistoryStore = createPopulatedMemoryStore(fixture, { includeObservedUserInteractions: false });
  const serviceNoHistory = new MemberCService(emptyHistoryStore);
  const withHistFeed = await service.listCommunityFeed(sampleHighActive.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 50,
  });
  const noHistFeed = await serviceNoHistory.listCommunityFeed(sampleHighActive.actor, {
    feed: "recommended",
    algorithm: "v2",
    limit: 50,
  });
  const identicalOrderWithVsWithoutPersonalHistory =
    withHistFeed.posts.map((p) => p.id).join(",") === noHistFeed.posts.map((p) => p.id).join(",");
  let maxScoreDelta = 0;
  for (let i = 0; i < withHistFeed.posts.length; i++) {
    const s1 = withHistFeed.posts[i]?.rankingScore ?? 0;
    const s2 = noHistFeed.posts[i]?.rankingScore ?? 0;
    maxScoreDelta = Math.max(maxScoreDelta, Math.abs(s1 - s2));
  }

  // 脏数据安全性检查
  const dirtyPosts = fixture.posts.filter((p) => p.archetype === "dirty");
  let nanOrInfiniteCount = 0;
  let outOfRangeScoreCount = 0;
  for (const dp of dirtyPosts) {
    for (const alg of ["v1", "v2"] as const) {
      const b = scorePostForViewer(dp.record, fixture.users[0].viewerContext, fixture.fixedNowMs, alg);
      const heat = computeEngagementHeat(dp.record, fixture.fixedNowMs);
      const fields = [
        b.seasonPaletteSimilarity,
        b.preferenceMatch,
        b.contentQuality,
        b.engagementHeat,
        b.freshness,
        b.diversityAdjustment,
        b.total,
        heat,
      ];
      for (const val of fields) {
        if (!Number.isFinite(val)) nanOrInfiniteCount += 1;
      }
      if (b.total < 0 || b.total > 1.025 || heat < 0 || heat > 1) {
        outOfRangeScoreCount += 1;
      }
    }
  }

  // 全量权限与屏蔽越权审计（经真实 MemberCService.listCommunityFeed 全链路校验）
  const postRecordMap = new Map(fixture.posts.map((p) => [p.record.id, p.record]));
  let checkedFeedCalls = 0;
  let unauthorizedNonPublicCount = 0;
  let unauthorizedBlockedPeerCount = 0;

  const allViewers: Array<FixtureUser | null> = [null, ...fixture.users];
  const allFeeds: FeedTab[] = ["recommended", "same_season", "latest", "hot", "following"];
  for (const viewer of allViewers) {
    const blockedPeers = viewer ? fixture.blockedPeersByUser.get(viewer.uid) ?? new Set<string>() : new Set<string>();
    for (const feed of allFeeds) {
      if (!viewer && feed === "following") continue;
      checkedFeedCalls += 1;
      const page = await service.listCommunityFeed(viewer ? viewer.actor : null, {
        feed,
        algorithm: "v2",
        limit: 100,
      });
      for (const dto of page.posts) {
        const raw = postRecordMap.get(dto.id);
        if (!raw || raw.status !== "published" || dto.status !== "published") {
          unauthorizedNonPublicCount += 1;
        }
        if (blockedPeers.has(dto.author.uid)) {
          unauthorizedBlockedPeerCount += 1;
        }
      }
    }
  }

  let guestFollowingUnauthorizedRejected401 = false;
  try {
    await service.listCommunityFeed(null, { feed: "following", limit: 20 });
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "status" in err && (err as { status: number }).status === 401) {
      guestFollowingUnauthorizedRejected401 = true;
    }
  }

  // 耗时基准测试（预热 10 次后，对 100 名用户分别测算 rankAndFilterPosts 与 MemberCService.listCommunityFeed）
  const measureRanker = (algorithm: "v1" | "v2"): LatencyStats => {
    for (let w = 0; w < 10; w++) {
      const u = fixture.users[w % fixture.users.length];
      rankAndFilterPosts(publishedPosts, { feed: "recommended", algorithm }, u.viewerContext, new Set(), fixture.fixedNowMs);
    }
    const samples: number[] = [];
    for (const u of fixture.users) {
      const visible = getVisiblePublishedPostsForUser(
        publishedPosts,
        fixture.blockedPeersByUser.get(u.uid) ?? new Set(),
      );
      const t0 = performance.now();
      rankAndFilterPosts(visible, { feed: "recommended", algorithm }, u.viewerContext, new Set(), fixture.fixedNowMs);
      samples.push(performance.now() - t0);
    }
    return summarizeLatency(samples);
  };

  const measureService = async (algorithm: "v1" | "v2"): Promise<LatencyStats> => {
    for (let w = 0; w < 10; w++) {
      const u = fixture.users[w % fixture.users.length];
      await service.listCommunityFeed(u.actor, { feed: "recommended", algorithm, limit: 20 });
    }
    const samples: number[] = [];
    for (const u of fixture.users) {
      const t0 = performance.now();
      await service.listCommunityFeed(u.actor, { feed: "recommended", algorithm, limit: 20 });
      samples.push(performance.now() - t0);
    }
    return summarizeLatency(samples);
  };

  const rankAndFilterPostsV1 = measureRanker("v1");
  const rankAndFilterPostsV2 = measureRanker("v2");
  const serviceListFeedV1Limit20 = await measureService("v1");
  const serviceListFeedV2Limit20 = await measureService("v2");

  return {
    meta: {
      generatedFor: "Member C Community Recommendation Offline Evaluation",
      seed: fixture.seed,
      fixedNowIso: fixture.fixedNowIso,
      fixedNowMs: fixture.fixedNowMs,
      timeBaseNote:
        "rankAndFilterPosts 离线指标评测显式传入 FIXED_NOW_MS 以保证完全可复现；MemberCService.listCommunityFeed 内部调用 rankAndFilterPosts 时未传 nowMs（默认 Date.now()），全链路校验与耗时测量已如实覆盖该路径。",
      disclaimer:
        "模拟数据评估结果仅用于离线机制验证与算法诊断，不等同于真实用户线上推荐效果。",
    },
    datasetSummary: {
      totalUsers: fixture.users.length,
      cohortCounts,
      totalPosts: fixture.posts.length,
      publishedPosts: publishedPosts.length,
      nonPublicPosts: fixture.posts.filter((p) => p.archetype === "non_public").length,
      dirtyPosts: dirtyPosts.length,
      postStatusCounts,
      postArchetypeCounts,
      totalInteractions: fixture.interactions.length,
      trainInteractions: fixture.trainInteractions.length,
      heldoutInteractions: fixture.heldoutInteractions.length,
      interactionTypeCounts,
      followEdges: fixture.follows.length,
      blockEdges: fixture.blocks.length,
      distinctPublishedAuthors: new Set(publishedPosts.map((p) => p.uid)).size,
      catalogMeanHeat: round(catalogMeanHeat),
      topDecileHeatThreshold: round(topDecileHeatThreshold),
    },
    v1VsV2Comparison: {
      v1: v1Summary,
      v2: v2Summary,
      deltasAt10,
    },
    cohortBreakdownAt10,
    feedComparisonAt10,
    diagnosticChecks: {
      cnColorPrefVsFullProfileAt10: {
        cnColorPrefMeanPrefScore: cnRowV2.meanPreferenceBreakdownTop10,
        fullProfileMeanPrefScore: fullRowV2.meanPreferenceBreakdownTop10,
        cnColorPrefUsers: cnRowV2.userCount,
        cnOnlyColorProbePrefMatch,
        hexOnlyColorProbePrefMatch,
      },
      lowConfResidualPaletteCheck: {
        withResidualPaletteMeanSeasonScore: meanSeasonScoreForGroup(lowConfWithPalette),
        withoutResidualPaletteMeanSeasonScore: meanSeasonScoreForGroup(lowConfNoPalette),
      },
      personalHistoryInvarianceCheck: {
        sampleUserUid: sampleHighActive.uid,
        identicalOrderWithVsWithoutPersonalHistory,
        maxScoreDelta: round(maxScoreDelta),
      },
      dirtyDataCheck: {
        dirtyPostCount: dirtyPosts.length,
        nanOrInfiniteCount,
        outOfRangeScoreCount,
      },
    },
    permissionSecurityAudit: {
      checkedViewerCount: allViewers.length,
      checkedFeedCalls,
      unauthorizedNonPublicCount,
      unauthorizedBlockedPeerCount,
      unauthorizedExposureCount: unauthorizedNonPublicCount + unauthorizedBlockedPeerCount,
      guestFollowingUnauthorizedRejected401,
    },
    latencyBenchmarkMs: {
      rankAndFilterPostsV1,
      rankAndFilterPostsV2,
      serviceListFeedV1Limit20,
      serviceListFeedV2Limit20,
    },
    notApplicableMetrics: [
      {
        metric: "真实线上 CTR / 曝光点击率",
        reason: "当前项目无真实线上曝光与点击埋点日志，离线交互为固定种子仿真生成。",
      },
      {
        metric: "真实页面停留时长与跳出率",
        reason: "离线数据结构仅记录离散互动事件，未采集真实客户端阅读时长与滑动深度。",
      },
      {
        metric: "真实复刻转化率（浏览 -> 灵感采纳 -> AI 生成完成）",
        reason: "跨成员 A/B/C 全链路真实闭环尚未在生产大规模运行，无法统计真实转化漏斗。",
      },
      {
        metric: "基于协同过滤的跨群体隐式兴趣发现率（Serendipity）",
        reason: "现行 V1/V2 均未引入协同过滤或历史行为矩阵分解，离线标签亦非真实多用户长周期共现日志。",
      },
    ],
  };
}

function parseOutFlag(argv: string[]): string | null {
  const idx = argv.indexOf("--out");
  if (idx === -1) return null;
  const target = argv[idx + 1];
  if (!target) {
    throw new Error("Missing path after --out");
  }
  return target;
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  runFullEvaluation(FIXTURE_SEED)
    .then((report) => {
      const json = JSON.stringify(report, null, 2);
      const outPath = parseOutFlag(process.argv.slice(2));
      if (outPath) {
        const resolved = path.resolve(outPath);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, `${json}\n`, "utf8");
        console.log(`Evaluation JSON exported to ${resolved}`);
      } else {
        process.stdout.write(`${json}\n`);
      }
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
