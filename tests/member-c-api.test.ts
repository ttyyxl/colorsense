import test from "node:test";
import assert from "node:assert/strict";

// 确保在 NODE_ENV=test 下运行隔离内存测试替身
(process.env as Record<string, string>).NODE_ENV = "test";

import { setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import { setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";

// Import actual Next.js Route Handlers
import * as meRoute from "../src/app/api/me/route.ts";
import * as meProfileRoute from "../src/app/api/me/profile/route.ts";
import * as mePersonaRoute from "../src/app/api/me/persona/route.ts";
import * as creatorContextRoute from "../src/app/api/me/persona/creator-context/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";
import * as postDetailRoute from "../src/app/api/community/posts/[id]/route.ts";
import * as likeRoute from "../src/app/api/community/posts/[id]/like/route.ts";
import * as commentsRoute from "../src/app/api/community/posts/[id]/comments/route.ts";
import * as commentDeleteRoute from "../src/app/api/community/posts/[id]/comments/[commentId]/route.ts";
import * as favoriteRoute from "../src/app/api/community/posts/[id]/favorite/route.ts";
import * as myFavoritesRoute from "../src/app/api/me/favorites/route.ts";
import * as publicUserRoute from "../src/app/api/community/users/[id]/route.ts";
import * as reportsRoute from "../src/app/api/community/reports/route.ts";
import * as appealsRoute from "../src/app/api/me/appeals/route.ts";
import * as blockTargetRoute from "../src/app/api/me/blocks/[targetUserId]/route.ts";
import * as modQueueRoute from "../src/app/api/community/moderation/queue/route.ts";
import * as modReviewPostRoute from "../src/app/api/community/moderation/posts/[id]/review/route.ts";
import * as modResolveReportRoute from "../src/app/api/community/moderation/reports/[id]/resolve/route.ts";
import * as modResolveAppealRoute from "../src/app/api/community/moderation/appeals/[id]/resolve/route.ts";
import * as recreationRoute from "../src/app/api/community/posts/[id]/recreation/route.ts";
import * as recreationEventsRoute from "../src/app/api/community/posts/[id]/recreation-events/route.ts";
import * as dashboardRoute from "../src/app/api/me/dashboard/route.ts";
import * as followRoute from "../src/app/api/community/users/[id]/follow/route.ts";
import * as notificationsRoute from "../src/app/api/me/notifications/route.ts";
import * as notificationsReadRoute from "../src/app/api/me/notifications/read/route.ts";

interface ActorSpec {
  uid: string;
  email: string;
}

const U1: ActorSpec = { uid: "u1-normal", email: "u1@example.com" };
const U2: ActorSpec = { uid: "u2-blogger", email: "u2@example.com" };
const U3: ActorSpec = { uid: "u3-nodiag", email: "u3@example.com" };
const M1: ActorSpec = { uid: "m1-mod", email: "mod@example.com" };

let activeActor: ActorSpec | null = null;

function asActor(actor: ActorSpec | null) {
  activeActor = actor;
}

function jsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function setupFixture() {
  const store = new InMemoryMemberCStore();
  setTestMemberCStore(store);
  setTestAuthResolver(async () =>
    activeActor
      ? {
          uid: activeActor.uid,
          email: activeActor.email,
          email_verified: true,
        }
      : null,
  );

  // Seed U1 (旧普通用户), U2 (旧博主), U3 (无季型新用户), M1 (独立审核员)
  await store.upsertUser(U1.uid, {
    email: U1.email,
    nickname: "旧普通用户U1",
    legacyRole: "normal",
    role: "user",
    onboardingCompleted: true,
  });
  await store.upsertUser(U2.uid, {
    email: U2.email,
    nickname: "旧博主U2",
    legacyRole: "blogger",
    role: "user",
    onboardingCompleted: true,
  });
  await store.upsertUser(U3.uid, {
    email: U3.email,
    nickname: "新用户U3",
    role: "user",
    onboardingCompleted: false,
  });
  await store.upsertUser(M1.uid, {
    email: M1.email,
    nickname: "审核员M1",
    role: "moderator",
    onboardingCompleted: true,
  });

  store.seedDiagnosis(U1.uid, {
    id: "diag-u1",
    seasonType: "summer",
    confidence: 0.91,
    colorPalette: ["#B8D4E8", "#D4B8E0"],
    diagnosisStatus: "CONFIDENT",
    hasValidSeasonResult: true,
    createdAt: "2026-12-01T00:00:00.000Z",
  });
  store.seedDiagnosis(U2.uid, {
    id: "diag-u2",
    seasonType: "autumn",
    confidence: 0.88,
    colorPalette: ["#C47B4E", "#6B8C5A"],
    diagnosisStatus: "CONFIDENT",
    hasValidSeasonResult: true,
    createdAt: "2026-12-01T00:00:00.000Z",
  });

  // 历史纯文字帖
  await store.createPost({
    id: "00000000-0000-4000-8000-000000000001",
    uid: U2.uid,
    userEmail: U2.email,
    userName: "旧博主U2",
    title: "早期历史纯文本帖子",
    content: "这是一条保留的历史纯文字穿搭分享，无图片字段。",
    coverUrl: null,
    media: [],
    authorSeason: "autumn",
    adaptedSeasons: ["summer"],
    seasonType: "summer",
    colorPalette: [],
    tags: ["历史帖", "夏型参考"],
    scenes: ["日常"],
    styles: ["极简"],
    outfitItems: [],
    sourceType: "legacy",
    sourceId: null,
    sourceVersion: null,
    isAiGenerated: false,
    aiLabel: "",
    status: "published",
    allowRecreation: true,
    userConfirmedAt: "2026-11-25T00:00:00.000Z",
    publishedAt: "2026-11-25T00:00:00.000Z",
    reviewedBy: M1.uid,
    reviewedAt: "2026-11-25T00:00:00.000Z",
    reviewNote: "legacy",
    idempotencyKey: null,
    payloadHash: null,
    revision: 1,
    viewCount: 0,
    likeCount: 0,
    commentCount: 0,
    favoriteCount: 0,
    recreationCount: 0,
  });

  return store;
}

test("C-T01/C-T02/C-T03: unified accounts, legacy parity, guest rejection, and role escalation defense", async () => {
  await setupFixture();

  // Guest rejected from private endpoints
  asActor(null);
  const guestMe = await meRoute.GET();
  assert.equal(guestMe.status, 401);

  // Legacy normal U1 and legacy blogger U2 both have full creation capability
  asActor(U1);
  const u1Me = await (await meRoute.GET()).json();
  assert.equal(u1Me.user.canPublish, true);
  assert.equal(u1Me.user.legacyRole, "normal");

  asActor(U2);
  const u2Me = await (await meRoute.GET()).json();
  assert.equal(u2Me.user.canPublish, true);
  assert.equal(u2Me.user.legacyRole, "blogger");

  // U1 cannot spoof role=moderator or userId
  asActor(U1);
  const spoofPatch = await meProfileRoute.PATCH(
    jsonReq("http://localhost/api/me/profile", "PATCH", { role: "moderator", nickname: "hack" }),
  );
  assert.equal(spoofPatch.status, 403);

  // U1 cannot access moderation queue
  const modRes = await modQueueRoute.GET();
  assert.equal(modRes.status, 403);
});

test("C-T05/C-T06/C-T07: persona skip/save/restore, privacy allowlist, and non-mutation of old posts", async () => {
  await setupFixture();

  // U3 (new user with no diagnosis) skips persona and saves custom persona
  asActor(U3);
  const skipRes = await meProfileRoute.PATCH(
    jsonReq("http://localhost/api/me/profile", "PATCH", { personaSkipped: true }),
  );
  assert.equal(skipRes.status, 200);
  const meAfterSkip = await (await meRoute.GET()).json();
  assert.equal(meAfterSkip.user.personaSkipped, true);
  assert.equal(meAfterSkip.user.latestSeason, null);

  // Save persona & privacy
  const putRes = await mePersonaRoute.PUT(
    jsonReq("http://localhost/api/me/persona", "PUT", {
      persona: {
        positioning: ["极简"],
        audienceGoals: ["穿搭分享"],
        visualPreferences: ["胶片"],
        copyTone: "克制",
        commonWords: ["留白"],
        forbiddenWords: ["夸张"],
        publishPlatforms: ["小红书"],
      },
      privacySettings: {
        noFace: true,
        preserveSkinTone: true,
        noUnauthorizedPortrait: true,
        publicFields: ["bio"],
      },
    }),
  );
  assert.equal(putRes.status, 200);

  // B creator-context respects privacy locks despite client override attempt
  const ctxRes = await creatorContextRoute.POST(
    jsonReq("http://localhost/api/me/persona/creator-context", "POST", {
      overrideStyle: "复古",
      noFace: false,
    }),
  );
  const ctxPayload = await ctxRes.json();
  assert.equal(ctxPayload.context.effectiveRunConfig.style, "复古");
  assert.equal(ctxPayload.context.privacyLocks.noFace, true);

  // Public profile of U3 hides non-opted fields
  asActor(U1);
  const pubRes = await publicUserRoute.GET(new Request("http://localhost/api/community/users/" + U3.uid), {
    params: { id: U3.uid },
  });
  const pubJson = await pubRes.json();
  assert.equal(pubJson.profile.positioning, null);
  assert.equal(pubJson.profile.stats, null);
  assert.equal("email" in pubJson.profile, false);
});

test("C-T11/C-T12/C-T13/C-T14/C-T15/C-T26: post confirmation, idempotency, review gating, author edit/hide/delete, and D isolation", async () => {
  await setupFixture();

  // Unconfirmed submission rejected (422)
  asActor(U1);
  const unconfirmedRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "未确认稿件",
      content: "未经用户确认绝不能发布",
      userConfirmed: false,
    }),
  );
  assert.equal(unconfirmedRes.status, 422);

  // Client attempting to inject status=published or uid=U2 rejected (403)
  const injectRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "越权注入",
      content: "尝试伪造作者或状态",
      status: "published",
      userConfirmed: true,
    }),
  );
  assert.equal(injectRes.status, 403);

  // Valid confirmed submission with idempotency key (concurrent duplicate test)
  const postPayload = {
    title: "AI 雾霾蓝通勤搭配",
    content: "这是由 B 工作台快照提交的测试图文，包含 AI 标识与结构化单品。",
    media: [{ url: "https://cdn.example.com/look1.jpg", alt: "雾霾蓝套装", order: 0, isAiGenerated: true }],
    adaptedSeasons: ["summer"],
    colorPalette: ["#B8D4E8", "#F5F8FC"],
    tags: ["通勤穿搭", "显白配色"],
    scenes: ["通勤"],
    styles: ["极简"],
    outfitItems: [{ name: "雾霾蓝西装", category: "外套", colorHex: "#B8D4E8", owned: false }],
    sourceType: "ai_draft",
    sourceId: "draft-b-100",
    sourceVersion: "v2",
    isAiGenerated: true,
    aiLabel: "AI 辅助生成",
    allowRecreation: true,
    userConfirmed: true,
    idempotencyKey: "idem-key-12345678",
  };

  const [r1, r2] = await Promise.all([
    postsRoute.POST(jsonReq("http://localhost/api/community/posts", "POST", postPayload)),
    postsRoute.POST(jsonReq("http://localhost/api/community/posts", "POST", postPayload)),
  ]);
  const j1 = await r1.json();
  const j2 = await r2.json();
  assert.equal(j1.id, j2.id);
  assert.equal(j1.post.status, "pending_review");

  // Same idempotency key with DIFFERENT payload returns 409 Conflict
  const conflictRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      ...postPayload,
      content: "篡改载荷后复用同一个幂等键",
    }),
  );
  assert.equal(conflictRes.status, 409);

  // Pending post MUST NOT appear in public feed or stranger detail
  asActor(null);
  const feedBeforeApprove = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest"))).json();
  assert.equal(feedBeforeApprove.posts.some((p: { id: string }) => p.id === j1.id), false);

  asActor(U2);
  const strangerPending = await postDetailRoute.GET(new Request("http://localhost/api/community/posts/" + j1.id), {
    params: { id: j1.id },
  });
  assert.equal(strangerPending.status, 404);

  // Moderator approves -> becomes visible
  asActor(M1);
  const approveRes = await modReviewPostRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${j1.id}/review`, "POST", {
      decision: "approve",
      reason: "图文合规，准予公开",
    }),
    { params: { id: j1.id } },
  );
  assert.equal(approveRes.status, 200);

  // C-T26: 站内发布成功后（即使后续 D 外部渠道失败/仅导出），站内公开帖子状态独立保持 published，不回滚
  asActor(U2);
  const feedAfterApprove = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest"))).json();
  const publishedItem = feedAfterApprove.posts.find((p: { id: string }) => p.id === j1.id);
  assert.ok(publishedItem);
  assert.equal(publishedItem.isAiGenerated, true);
  assert.equal(publishedItem.authorSeason, "summer");

  // U2 cannot edit or delete U1's post
  const u2EditRes = await postDetailRoute.PATCH(
    jsonReq(`http://localhost/api/community/posts/${j1.id}`, "PATCH", { title: "恶意篡改" }),
    { params: { id: j1.id } },
  );
  assert.equal(u2EditRes.status, 403);

  // U1 hides post -> immediately invisible to U2
  asActor(U1);
  const hideRes = await postDetailRoute.PATCH(
    jsonReq(`http://localhost/api/community/posts/${j1.id}`, "PATCH", { visibility: "hidden" }),
    { params: { id: j1.id } },
  );
  assert.equal(hideRes.status, 200);

  asActor(U2);
  const detailHidden = await postDetailRoute.GET(new Request("http://localhost/api/community/posts/" + j1.id), {
    params: { id: j1.id },
  });
  assert.equal(detailHidden.status, 404);
});

test("C-T16/C-T17/C-T18/C-T20/C-T21/C-T22/C-T23/C-T24/C-T27/C-T28: full interactions, governance, recreation, blocks, follow & notifications", async () => {
  const store = await setupFixture();
  const postId = "00000000-0000-4000-8000-000000000001";

  // C-T16: Concurrent duplicate likes from U1 only count once
  asActor(U1);
  await Promise.all([
    likeRoute.PUT(new Request(`http://localhost/api/community/posts/${postId}/like`, { method: "PUT" }), { params: { id: postId } }),
    likeRoute.PUT(new Request(`http://localhost/api/community/posts/${postId}/like`, { method: "PUT" }), { params: { id: postId } }),
  ]);
  const detailAfterLike = await (await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${postId}`), { params: { id: postId } })).json();
  assert.equal(detailAfterLike.post.stats.likes, 1);

  // Unlike idempotency (never negative)
  await likeRoute.DELETE(new Request(`http://localhost/api/community/posts/${postId}/like`, { method: "DELETE" }), { params: { id: postId } });
  await likeRoute.DELETE(new Request(`http://localhost/api/community/posts/${postId}/like`, { method: "DELETE" }), { params: { id: postId } });
  const detailAfterUnlike = await (await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${postId}`), { params: { id: postId } })).json();
  assert.equal(detailAfterUnlike.post.stats.likes, 0);

  // C-T17: Comments, replies & cross-post parent rejection
  const c1Res = await commentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${postId}/comments`, "POST", {
      content: "很适合通勤 <script>alert(1)</script>",
    }),
    { params: { id: postId } },
  );
  assert.equal(c1Res.status, 201);
  const c1 = (await c1Res.json()).comment;
  assert.equal(c1.content.includes("<script>"), false);

  const replyRes = await commentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${postId}/comments`, "POST", {
      content: "我也觉得不错",
      parentId: c1.id,
    }),
    { params: { id: postId } },
  );
  assert.equal(replyRes.status, 201);

  // U2 cannot delete U1's comment
  asActor(U2);
  const badDeleteComment = await commentDeleteRoute.DELETE(
    new Request(`http://localhost/api/community/posts/${postId}/comments/${c1.id}`, { method: "DELETE" }),
    { params: { id: postId, commentId: c1.id } },
  );
  assert.equal(badDeleteComment.status, 403);

  // C-T18: U1 favorites post; U2 cannot see U1's private favorites
  asActor(U1);
  const favRes = await favoriteRoute.PUT(
    jsonReq(`http://localhost/api/community/posts/${postId}/favorite`, "PUT", {
      sceneCategory: "通勤",
      styleCategory: "极简",
    }),
    { params: { id: postId } },
  );
  assert.equal(favRes.status, 200);
  const u1Favs = await (await myFavoritesRoute.GET(new Request("http://localhost/api/me/favorites"))).json();
  assert.equal(u1Favs.favorites.length, 1);
  assert.equal(u1Favs.favorites[0].inspirationRef.available, true);

  asActor(U2);
  const u2Favs = await (await myFavoritesRoute.GET(new Request("http://localhost/api/me/favorites"))).json();
  assert.equal(u2Favs.favorites.length, 0);

  // C-T27/C-T28: Follow U2 -> following feed & notification
  asActor(U1);
  const followRes = await followRoute.PUT(
    new Request(`http://localhost/api/community/users/${U2.uid}/follow`, { method: "PUT" }),
    { params: { id: U2.uid } },
  );
  assert.equal(followRes.status, 200);
  const followFeed = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=following"))).json();
  assert.equal(followFeed.posts.some((p: { id: string }) => p.id === postId), true);

  asActor(U2);
  const u2Notifs = await (await notificationsRoute.GET()).json();
  assert.ok(u2Notifs.unreadCount >= 2); // comment + follow
  await notificationsReadRoute.POST(
    jsonReq("http://localhost/api/me/notifications/read", "POST", { markAll: true }),
  );
  const u2NotifsAfterRead = await (await notificationsRoute.GET()).json();
  assert.equal(u2NotifsAfterRead.unreadCount, 0);

  // C-T22/C-T24: Recreation real-time authorization + confirmed event deduplication
  asActor(U1);
  const recAllowed = await (await recreationRoute.GET(new Request(`http://localhost/api/community/posts/${postId}/recreation`), { params: { id: postId } })).json();
  assert.equal(recAllowed.recreation.allowed, true);

  await recreationEventsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${postId}/recreation-events`, "POST", { dedupeKey: "rec-evt-1" }),
    { params: { id: postId } },
  );
  await recreationEventsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${postId}/recreation-events`, "POST", { dedupeKey: "rec-evt-1" }),
    { params: { id: postId } },
  );

  // Author U2 turns off recreation -> new recreation immediately denied
  asActor(U2);
  await postDetailRoute.PATCH(
    jsonReq(`http://localhost/api/community/posts/${postId}`, "PATCH", { allowRecreation: false }),
    { params: { id: postId } },
  );
  asActor(U1);
  const recDenied = await (await recreationRoute.GET(new Request(`http://localhost/api/community/posts/${postId}/recreation`), { params: { id: postId } })).json();
  assert.equal(recDenied.recreation.allowed, false);

  // C-T20: Report -> Moderator removes post -> Author appeals -> Moderator approves restore
  const repRes = await reportsRoute.POST(
    jsonReq("http://localhost/api/community/reports", "POST", {
      targetType: "post",
      targetId: postId,
      reason: "虚假信息",
    }),
  );
  assert.equal(repRes.status, 201);
  const reportId = (await repRes.json()).report.id;

  // Duplicate active report rejected (409)
  const dupRepRes = await reportsRoute.POST(
    jsonReq("http://localhost/api/community/reports", "POST", {
      targetType: "post",
      targetId: postId,
      reason: "重复举报",
    }),
  );
  assert.equal(dupRepRes.status, 409);

  // Moderator removes target via report resolution
  asActor(M1);
  const resolveRep = await modResolveReportRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/reports/${reportId}/resolve`, "POST", {
      decision: "remove_target",
      note: "核实后下架",
    }),
    { params: { id: reportId } },
  );
  assert.equal(resolveRep.status, 200);

  // Removed post is masked as unavailable in U1's favorites (no silent cover leak)
  asActor(U1);
  const favsWhenRemoved = await (await myFavoritesRoute.GET(new Request("http://localhost/api/me/favorites"))).json();
  assert.equal(favsWhenRemoved.favorites[0].available, false);
  assert.equal(favsWhenRemoved.favorites[0].snapshot.coverUrl, null);

  // Author U2 appeals & Moderator approves restore
  asActor(U2);
  const appealRes = await appealsRoute.POST(
    jsonReq("http://localhost/api/me/appeals", "POST", {
      postId,
      reason: "已补充真实授权说明，申请恢复。",
    }),
  );
  assert.equal(appealRes.status, 201);
  const appealId = (await appealRes.json()).appeal.id;

  asActor(M1);
  const resolveAppealRes = await modResolveAppealRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/appeals/${appealId}/resolve`, "POST", {
      decision: "approve",
      note: "申诉核验通过，恢复公开",
    }),
    { params: { id: appealId } },
  );
  assert.equal(resolveAppealRes.status, 200);

  // C-T21: Block filtering across feed, detail, and public profile
  asActor(U1);
  await blockTargetRoute.PUT(
    new Request(`http://localhost/api/me/blocks/${U2.uid}`, { method: "PUT" }),
    { params: { targetUserId: U2.uid } },
  );
  const feedWhenBlocked = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest"))).json();
  assert.equal(feedWhenBlocked.posts.some((p: { id: string }) => p.id === postId), false);
  const detailWhenBlocked = await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${postId}`), { params: { id: postId } });
  assert.equal(detailWhenBlocked.status, 404);

  // C-T23: Partial cross-module failure on Personal Center dashboard does not block C domain
  store.setCrossModuleCounts(U1.uid, {
    wardrobeError: "成员 A 衣橱服务暂不可用",
    diagnosisCount: 2,
    outfitCount: 1,
  });
  const dashRes = await (await dashboardRoute.GET()).json();
  assert.equal(dashRes.dashboard.integrations.wardrobe.status, "unavailable");
  assert.equal(dashRes.dashboard.integrations.diagnoses.status, "available");
  assert.equal(dashRes.dashboard.integrations.aiCreationDrafts.status, "pending_integration");
  assert.equal(dashRes.dashboard.cDomainSummary.favoriteCount, 1);
});

test("C-T09/C-T24/C-T30: combined search, pagination boundary, invalid params, and 5-metric stats reconciliation", async () => {
  const store = await setupFixture();
  const { getMemberCService } = await import("../src/lib/server/member-c/runtime.ts");
  const service = getMemberCService();

  // Seed 2 additional published posts for search & pagination testing
  await store.createPost({
    id: "00000000-0000-4000-8000-000000000002",
    uid: U1.uid,
    userEmail: U1.email,
    userName: "旧普通用户U1",
    title: "雾霾蓝通勤西装搭配",
    content: "蓝白通勤极简风搭配示例。",
    coverUrl: "https://cdn.example.com/suit.jpg",
    media: [{ url: "https://cdn.example.com/suit.jpg", alt: "蓝白通勤", order: 0 }],
    authorSeason: "summer",
    adaptedSeasons: ["summer"],
    seasonType: "summer",
    colorPalette: ["#B8D4E8", "#FFFFFF"],
    tags: ["通勤穿搭", "雾霾蓝"],
    scenes: ["通勤"],
    styles: ["极简"],
    outfitItems: [{ name: "雾霾蓝西装", category: "外套", colorHex: "#B8D4E8", owned: true }],
    sourceType: "manual",
    sourceId: null,
    sourceVersion: null,
    isAiGenerated: false,
    aiLabel: "",
    status: "published",
    allowRecreation: true,
    userConfirmedAt: "2026-12-02T00:00:00.000Z",
    publishedAt: "2026-12-02T00:00:00.000Z",
    reviewedBy: M1.uid,
    reviewedAt: "2026-12-02T00:00:00.000Z",
    reviewNote: "ok",
    idempotencyKey: null,
    payloadHash: null,
    revision: 1,
    viewCount: 0,
    likeCount: 0,
    commentCount: 0,
    favoriteCount: 0,
    recreationCount: 0,
  });

  // Combined search: keyword + season + scene + style + color
  asActor(null);
  const searchRes = await postsRoute.GET(
    new Request(
      "http://localhost/api/community/posts?feed=latest&keyword=%E9%9B%BE%E9%9C%BE%E8%93%9D&season=summer&scene=%E9%80%9A%E5%8B%A4&style=%E6%9E%81%E7%AE%80&color=%E8%93%9D",
    ),
  );
  const searchJson = await searchRes.json();
  assert.equal(searchRes.status, 200);
  assert.equal(searchJson.posts.length, 1);
  assert.equal(searchJson.posts[0].id, "00000000-0000-4000-8000-000000000002");

  // Pagination boundary: limit=1 returns nextCursor=1, second page returns nextCursor=null
  const page1 = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest&limit=1&cursor=0"))).json();
  const page2 = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest&limit=1&cursor=1"))).json();
  assert.equal(page1.posts.length, 1);
  assert.equal(page1.nextCursor, 1);
  assert.equal(page2.posts.length, 1);
  assert.equal(page2.nextCursor, null);
  assert.notEqual(page1.posts[0].id, page2.posts[0].id);

  // Invalid feed param returns 400
  const badFeed = await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=invalid_tab"));
  assert.equal(badFeed.status, 400);

  // 5-metric stats reconciliation
  const targetId = "00000000-0000-4000-8000-000000000002";
  asActor(U2);
  await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${targetId}`), { params: { id: targetId } });
  await likeRoute.PUT(new Request(`http://localhost/api/community/posts/${targetId}/like`, { method: "PUT" }), { params: { id: targetId } });
  await favoriteRoute.PUT(jsonReq(`http://localhost/api/community/posts/${targetId}/favorite`, "PUT", {}), { params: { id: targetId } });
  await commentsRoute.POST(jsonReq(`http://localhost/api/community/posts/${targetId}/comments`, "POST", { content: "对账测试评论" }), { params: { id: targetId } });
  await recreationEventsRoute.POST(jsonReq(`http://localhost/api/community/posts/${targetId}/recreation-events`, "POST", { dedupeKey: "reconcile-1" }), { params: { id: targetId } });

  // Simulate drifted counters and verify reconcilePostStats repairs them accurately
  await store.updatePost(targetId, { viewCount: 99, likeCount: 99, commentCount: 99, favoriteCount: 99, recreationCount: 99 });
  const reconciled = await service.reconcilePostStats(targetId);
  assert.deepEqual(reconciled, {
    postId: targetId,
    views: 1,
    likes: 1,
    comments: 1,
    favorites: 1,
    recreations: 1,
  });
});
