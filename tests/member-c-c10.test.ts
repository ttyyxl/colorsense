import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";

import { hashAdminPassword, signAdminSessionToken } from "../src/lib/server/member-c/admin-crypto.ts";
import { setTestAdminCookieResolver, setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import { setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";

import * as mePersonaRoute from "../src/app/api/me/persona/route.ts";
import * as creatorContextRoute from "../src/app/api/me/persona/creator-context/route.ts";
import * as mePersonasRoute from "../src/app/api/me/personas/route.ts";
import * as mePersonaDetailRoute from "../src/app/api/me/personas/[id]/route.ts";
import * as mePersonaSelectRoute from "../src/app/api/me/personas/[id]/select/route.ts";
import * as mePersonaDefaultRoute from "../src/app/api/me/personas/[id]/default/route.ts";
import * as meStatsRoute from "../src/app/api/me/stats/route.ts";
import * as adminAnalyticsRoute from "../src/app/api/admin/analytics/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";
import * as postDetailRoute from "../src/app/api/community/posts/[id]/route.ts";
import * as likeRoute from "../src/app/api/community/posts/[id]/like/route.ts";
import * as commentsRoute from "../src/app/api/community/posts/[id]/comments/route.ts";
import * as commentDeleteRoute from "../src/app/api/community/posts/[id]/comments/[commentId]/route.ts";
import * as favoriteRoute from "../src/app/api/community/posts/[id]/favorite/route.ts";
import * as recreationEventsRoute from "../src/app/api/community/posts/[id]/recreation-events/route.ts";
import * as modReviewRoute from "../src/app/api/community/moderation/posts/[id]/review/route.ts";
import * as reportsRoute from "../src/app/api/community/reports/route.ts";
import * as appealsRoute from "../src/app/api/me/appeals/route.ts";

const UP_C10_SQL_PATH = path.resolve(process.cwd(), "db/migrations/20261206_member_c_c10_up.sql");
const DOWN_C10_SQL_PATH = path.resolve(process.cwd(), "db/migrations/20261206_member_c_c10_down.sql");

interface ActorSpec {
  uid: string;
  email: string;
}

const U1: ActorSpec = { uid: "u1-c10", email: "u1-c10@example.com" };
const U2: ActorSpec = { uid: "u2-c10", email: "u2-c10@example.com" };

let activeCloudBaseActor: ActorSpec | null = null;
let activeAdminCookie: string | null = null;

function asUser(actor: ActorSpec | null) {
  activeCloudBaseActor = actor;
  activeAdminCookie = null;
}

function asAdminCookie(token: string | null) {
  activeCloudBaseActor = null;
  activeAdminCookie = token;
}

function jsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function setupC10Fixture() {
  const store = new InMemoryMemberCStore();
  setTestMemberCStore(store);
  activeCloudBaseActor = null;
  activeAdminCookie = null;

  setTestAuthResolver(async () =>
    activeCloudBaseActor
      ? {
          uid: activeCloudBaseActor.uid,
          email: activeCloudBaseActor.email,
          email_verified: true,
        }
      : null,
  );
  setTestAdminCookieResolver(async () => activeAdminCookie);

  // Seed U1 with a legacy single persona (no rows in cs_creator_personas yet)
  await store.upsertUser(U1.uid, {
    email: U1.email,
    nickname: "创作者U1",
    role: "user",
    onboardingCompleted: true,
    personaSkipped: false,
    persona: {
      positioning: ["职场"],
      audienceGoals: ["穿搭分享"],
      visualPreferences: ["杂志"],
      copyTone: "干货利落",
      copyLanguage: "zh-CN",
      copyLength: "medium",
      commonWords: ["通勤", "显白"],
      forbiddenWords: ["夸张"],
      publishPlatforms: ["小红书"],
    },
    privacySettings: {
      noFace: true,
      preserveSkinTone: true,
      noUnauthorizedPortrait: true,
      publicFields: ["bio", "seasonType"],
    },
  });

  await store.upsertUser(U2.uid, {
    email: U2.email,
    nickname: "用户U2",
    role: "user",
    onboardingCompleted: true,
  });

  store.seedDiagnosis(U1.uid, {
    id: "diag-u1-c10",
    seasonType: "summer",
    confidence: 0.93,
    colorPalette: ["#B8D4E8", "#D4B8E0"],
    diagnosisStatus: "CONFIDENT",
    hasValidSeasonResult: true,
    createdAt: new Date().toISOString(),
  });

  // Independent Admin & Moderator accounts
  await store.upsertUser("admin:super1", {
    email: "",
    nickname: "超级管理员",
    role: "admin",
    onboardingCompleted: true,
    personaSkipped: true,
  });
  const adminAcc = await store.createAdminAccount({
    username: "super1",
    passwordHash: hashAdminPassword("AdminPass123"),
    userId: "admin:super1",
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 1,
    lastLoginAt: null,
    passwordChangedAt: new Date().toISOString(),
    createdBy: "fixture",
  });

  await store.upsertUser("admin:mod1", {
    email: "",
    nickname: "审核员",
    role: "moderator",
    onboardingCompleted: true,
    personaSkipped: true,
  });
  const modAcc = await store.createAdminAccount({
    username: "mod1",
    passwordHash: hashAdminPassword("ModPass123"),
    userId: "admin:mod1",
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 1,
    lastLoginAt: null,
    passwordChangedAt: new Date().toISOString(),
    createdBy: "fixture",
  });

  const adminToken = signAdminSessionToken({
    sub: adminAcc.id,
    uid: adminAcc.userId,
    username: adminAcc.username,
    role: "admin",
    tv: 1,
  }).token;
  const modToken = signAdminSessionToken({
    sub: modAcc.id,
    uid: modAcc.userId,
    username: modAcc.username,
    role: "moderator",
    tv: 1,
  }).token;

  return { store, adminToken, modToken };
}

test("C-T31: multi-persona CRUD, legacy migration, boundaries, creator-context & post immutability", async () => {
  const { store, modToken } = await setupC10Fixture();

  // 1. Unauthenticated rejected
  asUser(null);
  const unauthRes = await mePersonasRoute.GET();
  assert.equal(unauthRes.status, 401);

  // 2. Legacy single persona auto-materialization on GET /api/me/personas
  asUser(U1);
  const listRes1 = await mePersonasRoute.GET();
  assert.equal(listRes1.status, 200);
  const listJson1 = await listRes1.json();
  assert.equal(listJson1.multiPersonaStorageReady, true);
  assert.equal(listJson1.maxPersonas, 10);
  assert.equal(listJson1.personas.length, 1);
  const legacyPersonaId = listJson1.personas[0].id as string;
  assert.equal(listJson1.personas[0].name, "默认创作人设");
  assert.equal(listJson1.personas[0].isDefault, true);
  assert.equal(listJson1.personas[0].isActive, true);
  assert.equal(listJson1.activePersonaId, legacyPersonaId);

  // 3. Backward compatible GET & PUT /api/me/persona
  const legacyGetRes = await mePersonaRoute.GET();
  assert.equal(legacyGetRes.status, 200);
  const legacyGetJson = await legacyGetRes.json();
  assert.equal(legacyGetJson.multiPersonaSupported, true);
  assert.equal(legacyGetJson.c10Status, "independent_ready");
  assert.equal(legacyGetJson.persona.copyTone, "干货利落");

  const legacyPutRes = await mePersonaRoute.PUT(
    jsonReq("http://localhost/api/me/persona", "PUT", {
      persona: { positioning: ["极简", "职场"], copyTone: "温和克制" },
    }),
  );
  assert.equal(legacyPutRes.status, 200);
  const legacyPutJson = await legacyPutRes.json();
  assert.equal(legacyPutJson.persona.copyTone, "温和克制");
  assert.equal((await store.getCreatorPersonaById(legacyPersonaId))?.persona.copyTone, "温和克制");

  // 4. Create 2nd persona + publish a post under U1
  const create2Res = await mePersonasRoute.POST(
    jsonReq("http://localhost/api/me/personas", "POST", {
      name: "胶片日常",
      description: "周末松弛感胶片记录",
      persona: {
        positioning: ["复古"],
        visualPreferences: ["胶片"],
        copyTone: "松弛温柔",
        publishPlatforms: ["Instagram"],
      },
      setActive: true,
    }),
  );
  assert.equal(create2Res.status, 201);
  const create2Json = await create2Res.json();
  const persona2Id = create2Json.persona.id as string;
  assert.equal(create2Json.persona.isActive, true);
  assert.equal(create2Json.persona.isDefault, false);

  // Publish & approve a post for U1 to verify immutability when personas change/delete
  const postRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "初夏蓝调通勤示范",
      content: "这是一篇用于验证多套人设修改和删除不会改写历史作品的正文内容。",
      adaptedSeasons: ["summer"],
      styles: ["极简"],
      userConfirmed: true,
      allowRecreation: true,
    }),
  );
  assert.equal(postRes.status, 201);
  const createdPost = (await postRes.json()).post;
  asAdminCookie(modToken);
  const approveRes = await modReviewRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${createdPost.id}/review`, "POST", {
      decision: "approve",
      reason: "合规",
    }),
    { params: { id: createdPost.id } },
  );
  assert.equal(approveRes.status, 200);

  // 5. Validation guards: duplicate name 409, forbidden fields 403, missing 404, cross-user 403
  asUser(U1);
  const dupRes = await mePersonasRoute.POST(
    jsonReq("http://localhost/api/me/personas", "POST", {
      name: "胶片日常",
      persona: { positioning: ["复古"] },
    }),
  );
  assert.equal(dupRes.status, 409);

  const forbiddenFieldRes = await mePersonasRoute.POST(
    jsonReq("http://localhost/api/me/personas", "POST", {
      name: "非法字段测试",
      role: "admin",
      persona: {},
    }),
  );
  assert.equal(forbiddenFieldRes.status, 403);

  const notFoundRes = await mePersonaDetailRoute.GET(
    new Request("http://localhost/api/me/personas/00000000-0000-4000-8000-999999999999"),
    { params: { id: "00000000-0000-4000-8000-999999999999" } },
  );
  assert.equal(notFoundRes.status, 404);

  asUser(U2);
  const crossGetRes = await mePersonaDetailRoute.GET(
    new Request(`http://localhost/api/me/personas/${persona2Id}`),
    { params: { id: persona2Id } },
  );
  assert.equal(crossGetRes.status, 403);
  const crossPatchRes = await mePersonaDetailRoute.PATCH(
    jsonReq(`http://localhost/api/me/personas/${persona2Id}`, "PATCH", { name: "被篡改" }),
    { params: { id: persona2Id } },
  );
  assert.equal(crossPatchRes.status, 403);
  const crossDeleteRes = await mePersonaDetailRoute.DELETE(
    new Request(`http://localhost/api/me/personas/${persona2Id}`, { method: "DELETE" }),
    { params: { id: persona2Id } },
  );
  assert.equal(crossDeleteRes.status, 403);

  // Cross-user creator-context with U1's personaId rejected 403
  const crossCtxRes = await creatorContextRoute.GET(
    new Request(`http://localhost/api/me/persona/creator-context?personaId=${persona2Id}`),
  );
  assert.equal(crossCtxRes.status, 403);

  // 6. Member B creator-context resolution (explicit personaId vs active vs privacy lock)
  asUser(U1);
  const ctxActiveRes = await creatorContextRoute.GET(
    new Request("http://localhost/api/me/persona/creator-context"),
  );
  assert.equal(ctxActiveRes.status, 200);
  const ctxActive = (await ctxActiveRes.json()).context;
  assert.equal(ctxActive.contractVersion, "1.1");
  assert.equal(ctxActive.selectedPersona.id, persona2Id);
  assert.equal(ctxActive.selectedPersona.source, "active");
  assert.equal(ctxActive.personaDefaults.copyTone, "松弛温柔");
  assert.equal(ctxActive.availablePersonas.length, 2);

  const ctxExplicitRes = await creatorContextRoute.POST(
    jsonReq("http://localhost/api/me/persona/creator-context", "POST", {
      personaId: legacyPersonaId,
      overrideTone: "临场覆盖语气",
      noFace: false, // Attempt to relax privacy lock -> MUST be ignored!
    }),
  );
  assert.equal(ctxExplicitRes.status, 200);
  const ctxExplicit = (await ctxExplicitRes.json()).context;
  assert.equal(ctxExplicit.selectedPersona.id, legacyPersonaId);
  assert.equal(ctxExplicit.selectedPersona.source, "explicit_param");
  assert.equal(ctxExplicit.personaDefaults.copyTone, "温和克制");
  assert.equal(ctxExplicit.effectiveRunConfig.tone, "临场覆盖语气");
  assert.equal(ctxExplicit.privacyLocks.noFace, true);
  assert.equal(ctxExplicit.privacyLocks.enforcedByServer, true);

  // 7. PATCH, select & default switching + maxPersonas=10 limit
  const patch2Res = await mePersonaDetailRoute.PATCH(
    jsonReq(`http://localhost/api/me/personas/${persona2Id}`, "PATCH", {
      name: "胶片日常V2",
      persona: { positioning: ["复古"], copyTone: "叙事感" },
    }),
    { params: { id: persona2Id } },
  );
  assert.equal(patch2Res.status, 200);
  assert.equal((await patch2Res.json()).persona.name, "胶片日常V2");

  const select1Res = await mePersonaSelectRoute.POST(
    new Request(`http://localhost/api/me/personas/${legacyPersonaId}/select`, { method: "POST" }),
    { params: { id: legacyPersonaId } },
  );
  assert.equal(select1Res.status, 200);
  assert.equal((await select1Res.json()).activePersonaId, legacyPersonaId);

  const setDef2Res = await mePersonaDefaultRoute.POST(
    new Request(`http://localhost/api/me/personas/${persona2Id}/default`, { method: "POST" }),
    { params: { id: persona2Id } },
  );
  assert.equal(setDef2Res.status, 200);
  assert.equal((await store.getCreatorPersonaById(legacyPersonaId))?.isDefault, false);
  assert.equal((await store.getCreatorPersonaById(persona2Id))?.isDefault, true);

  // Create up to 10 total (currently 2 -> create 8 more)
  const extraIds: string[] = [];
  for (let i = 3; i <= 10; i += 1) {
    const r = await mePersonasRoute.POST(
      jsonReq("http://localhost/api/me/personas", "POST", {
        name: `人设_${i}`,
        persona: { positioning: ["校园"] },
      }),
    );
    assert.equal(r.status, 201);
    extraIds.push((await r.json()).persona.id);
  }
  const overLimitRes = await mePersonasRoute.POST(
    jsonReq("http://localhost/api/me/personas", "POST", {
      name: "人设_11",
      persona: { positioning: ["校园"] },
    }),
  );
  assert.equal(overLimitRes.status, 422);

  // Clean extras down to 2 (legacyPersonaId active, persona2Id default)
  for (const eid of extraIds) {
    const delR = await mePersonaDetailRoute.DELETE(
      new Request(`http://localhost/api/me/personas/${eid}`, { method: "DELETE" }),
      { params: { id: eid } },
    );
    assert.equal(delR.status, 200);
  }

  // 8. Delete boundary cases:
  // 8a. Delete active non-default (legacyPersonaId) -> active falls back to default (persona2Id)
  const delActiveRes = await mePersonaDetailRoute.DELETE(
    new Request(`http://localhost/api/me/personas/${legacyPersonaId}`, { method: "DELETE" }),
    { params: { id: legacyPersonaId } },
  );
  assert.equal(delActiveRes.status, 200);
  const delActiveJson = await delActiveRes.json();
  assert.equal(delActiveJson.activePersonaId, persona2Id);
  assert.equal(delActiveJson.defaultPersonaId, persona2Id);

  // Create one more (persona3) while persona2Id is both active & default, then delete default persona2Id
  const create3Res = await mePersonasRoute.POST(
    jsonReq("http://localhost/api/me/personas", "POST", {
      name: "第三套备选",
      persona: { positioning: ["极简"] },
      setActive: false,
    }),
  );
  assert.equal(create3Res.status, 201);
  const persona3Id = (await create3Res.json()).persona.id as string;

  const delDefaultRes = await mePersonaDetailRoute.DELETE(
    new Request(`http://localhost/api/me/personas/${persona2Id}`, { method: "DELETE" }),
    { params: { id: persona2Id } },
  );
  assert.equal(delDefaultRes.status, 200);
  const delDefaultJson = await delDefaultRes.json();
  assert.equal(delDefaultJson.defaultPersonaId, persona3Id);
  assert.equal(delDefaultJson.activePersonaId, persona3Id);

  // 8b. Delete last persona -> remainingCount=0, activePersonaId=null, cs_users.persona=null
  const delLastRes = await mePersonaDetailRoute.DELETE(
    new Request(`http://localhost/api/me/personas/${persona3Id}`, { method: "DELETE" }),
    { params: { id: persona3Id } },
  );
  assert.equal(delLastRes.status, 200);
  const delLastJson = await delLastRes.json();
  assert.equal(delLastJson.remainingCount, 0);
  assert.equal(delLastJson.activePersonaId, null);
  const finalUser = await store.getUser(U1.uid);
  assert.equal(finalUser?.activePersonaId, null);
  assert.equal(finalUser?.persona, null);

  // Verify historical published post was NEVER mutated by persona edits/deletions
  const historicalPost = await store.getPostById(createdPost.id);
  assert.equal(historicalPost?.title, "初夏蓝调通勤示范");
  assert.deepEqual(historicalPost?.styles, ["极简"]);
  assert.deepEqual(historicalPost?.adaptedSeasons, ["summer"]);

  // Creator context after deleting all personas gracefully returns empty_default
  const emptyCtxRes = await creatorContextRoute.GET(
    new Request("http://localhost/api/me/persona/creator-context"),
  );
  assert.equal(emptyCtxRes.status, 200);
  assert.equal((await emptyCtxRes.json()).context.selectedPersona.source, "empty_default");
});

test("C-T31: C10 SQL UP/DOWN scripts are idempotent, preserve baseline tables, and write back persona on rollback", () => {
  const upSql = fs.readFileSync(UP_C10_SQL_PATH, "utf8");
  const downSql = fs.readFileSync(DOWN_C10_SQL_PATH, "utf8");

  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_creator_personas/i);
  assert.match(upSql, /add\s+column\s+if\s+not\s+exists\s+active_persona_id\s+uuid/i);
  assert.match(upSql, /cs_creator_personas_user_default_uidx/i);
  assert.match(upSql, /alter\s+table\s+cs_creator_personas\s+enable\s+row\s+level\s+security/i);
  assert.match(upSql, /cs_creator_personas_service_all/i);
  assert.match(upSql, /cs_engagement_events_type_created_idx/i);
  assert.match(upSql, /cs_post_likes_post_created_idx/i);
  assert.match(upSql, /cs_post_favorites_post_created_idx/i);
  assert.match(upSql, /cs_post_comments_post_created_idx/i);
  assert.match(upSql, /cs_users_created_at_idx/i);

  // Down must write back active/default persona to cs_users.persona and reset active_persona_id
  assert.match(downSql, /update\s+cs_users\s+u\s+set\s+persona\s*=/i);
  assert.match(downSql, /set\s+active_persona_id\s*=\s*null/i);
  assert.match(downSql, /drop\s+table\s+if\s+exists\s+cs_creator_personas/i);

  // Protected baseline & A/B/D tables must NEVER be dropped
  for (const tbl of [
    "cs_users",
    "cs_community_posts",
    "cs_post_likes",
    "cs_post_comments",
    "cs_diagnoses",
    "cs_outfit_records",
    "cs_wardrobe_items",
  ]) {
    assert.equal(new RegExp(`drop\\s+table[^;]*\\b${tbl}\\b`, "i").test(downSql), false);
  }
});

test("C-T32: personal works stats reconciliation, range filtering, admin analytics & 4-role isolation", async () => {
  const { store, adminToken, modToken } = await setupC10Fixture();

  // Create 3 posts for U1: p1 (published), p2 (published), p3 (deleted - must be excluded)
  asUser(U1);
  const createPost = async (title: string) => {
    const res = await postsRoute.POST(
      jsonReq("http://localhost/api/community/posts", "POST", {
        title,
        content: `${title} 的详细穿搭说明，至少满足正文校验长度。`,
        adaptedSeasons: ["summer"],
        userConfirmed: true,
        allowRecreation: true,
      }),
    );
    assert.equal(res.status, 201);
    return (await res.json()).post.id as string;
  };

  const p1Id = await createPost("作品一_近7天主推");
  const p2Id = await createPost("作品二_早期作品");
  const p3DeletedId = await createPost("作品三_已删除");

  asAdminCookie(modToken);
  for (const pid of [p1Id, p2Id, p3DeletedId]) {
    await modReviewRoute.POST(
      jsonReq(`http://localhost/api/community/moderation/posts/${pid}/review`, "POST", {
        decision: "approve",
        reason: "通过",
      }),
      { params: { id: pid } },
    );
  }

  asUser(U1);
  await postDetailRoute.DELETE(
    new Request(`http://localhost/api/community/posts/${p3DeletedId}`, { method: "DELETE" }),
    { params: { id: p3DeletedId } },
  );

  // U2 views, likes (toggle), comments (1 published + 1 soft deleted), favorites, recreates
  asUser(U2);
  await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${p1Id}`), { params: { id: p1Id } });
  await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${p2Id}`), { params: { id: p2Id } });
  // Author self-view must NOT record view event
  asUser(U1);
  await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${p1Id}`), { params: { id: p1Id } });

  asUser(U2);
  await likeRoute.PUT(jsonReq(`http://localhost/api/community/posts/${p1Id}/like`, "PUT", {}), { params: { id: p1Id } });
  await likeRoute.PUT(jsonReq(`http://localhost/api/community/posts/${p2Id}/like`, "PUT", {}), { params: { id: p2Id } });
  await likeRoute.DELETE(new Request(`http://localhost/api/community/posts/${p2Id}/like`, { method: "DELETE" }), {
    params: { id: p2Id },
  }); // unliked -> must NOT count

  const c1Res = await commentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${p1Id}/comments`, "POST", { content: "很好看的一套！" }),
    { params: { id: p1Id } },
  );
  assert.equal(c1Res.status, 201);
  const c2Res = await commentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${p1Id}/comments`, "POST", { content: "误发待删评论" }),
    { params: { id: p1Id } },
  );
  const c2Id = (await c2Res.json()).id as string;
  await commentDeleteRoute.DELETE(
    new Request(`http://localhost/api/community/posts/${p1Id}/comments/${c2Id}`, { method: "DELETE" }),
    { params: { id: p1Id, commentId: c2Id } },
  ); // soft-deleted -> must NOT count!

  await favoriteRoute.PUT(
    jsonReq(`http://localhost/api/community/posts/${p1Id}/favorite`, "PUT", { sceneCategory: "通勤" }),
    { params: { id: p1Id } },
  );
  // Update favorite note -> createdAt preserved
  await favoriteRoute.PUT(
    jsonReq(`http://localhost/api/community/posts/${p1Id}/favorite`, "PUT", { note: "补充备注" }),
    { params: { id: p1Id } },
  );

  await recreationEventsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${p1Id}/recreation-events`, "POST", {
      dedupeKey: "rec-u2-p1-1",
    }),
    { params: { id: p1Id } },
  );

  // Also submit 1 report & verify governance aggregation
  await reportsRoute.POST(
    jsonReq("http://localhost/api/community/reports", "POST", {
      targetType: "post",
      targetId: p2Id,
      reason: "测试举报",
    }),
  );

  // Adjust timestamps on p2 and p2's view event to 45 days ago so 7d/30d vs 90d/all differ accurately
  const daysAgoIso = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const p2Record = store.posts.get(p2Id)!;
  store.posts.set(p2Id, { ...p2Record, createdAt: daysAgoIso(45), publishedAt: daysAgoIso(45) });
  for (const [key, ev] of store.engagementEvents.entries()) {
    if (ev.postId === p2Id) {
      store.engagementEvents.set(key, { ...ev, createdAt: daysAgoIso(45) });
    }
  }

  // Personal stats: security & validation guards
  asUser(null);
  assert.equal((await meStatsRoute.GET(new Request("http://localhost/api/me/stats"))).status, 401);

  asUser(U1);
  assert.equal((await meStatsRoute.GET(new Request("http://localhost/api/me/stats?uid=u2-c10"))).status, 403);
  assert.equal((await meStatsRoute.GET(new Request("http://localhost/api/me/stats?userId=u2-c10"))).status, 403);
  assert.equal((await meStatsRoute.GET(new Request("http://localhost/api/me/stats?range=99d"))).status, 400);
  assert.equal((await meStatsRoute.GET(new Request(`http://localhost/api/me/stats?postId=${p3DeletedId}`))).status, 404);

  asUser(U2);
  assert.equal((await meStatsRoute.GET(new Request(`http://localhost/api/me/stats?postId=${p1Id}`))).status, 403);

  // Personal stats reconciliation across 30d and 90d
  asUser(U1);
  const stats30Res = await meStatsRoute.GET(new Request("http://localhost/api/me/stats?range=30d"));
  assert.equal(stats30Res.status, 200);
  const stats30 = (await stats30Res.json()).stats;
  assert.equal(stats30.summary.postCount, 2); // excludes deleted p3
  assert.equal(stats30.summary.views, 1); // p2's view was 45d ago
  assert.equal(stats30.allTimeTotals.views, 2); // p1 + p2
  assert.equal(stats30.summary.likes, 1);
  assert.equal(stats30.summary.comments, 1); // excludes soft-deleted comment
  assert.equal(stats30.summary.favorites, 1);
  assert.equal(stats30.summary.recreations, 1);

  const sumTrend = (arr: Array<Record<string, number>>, field: string) =>
    arr.reduce((acc, row) => acc + (row[field] ?? 0), 0);
  assert.equal(sumTrend(stats30.trend, "views"), stats30.summary.views);
  assert.equal(sumTrend(stats30.trend, "likes"), stats30.summary.likes);
  assert.equal(sumTrend(stats30.trend, "comments"), stats30.summary.comments);
  assert.equal(sumTrend(stats30.trend, "favorites"), stats30.summary.favorites);
  assert.equal(sumTrend(stats30.trend, "recreations"), stats30.summary.recreations);

  // Explicitly unavailable A/B/D placeholders
  assert.equal(stats30.crossModuleMetrics.length, 3);
  for (const metric of stats30.crossModuleMetrics) {
    assert.equal(metric.available, false);
    assert.equal(metric.status, "unavailable");
    assert.equal(metric.value, null);
  }

  // 90d includes p2's 45-day-old view
  const stats90Res = await meStatsRoute.GET(new Request("http://localhost/api/me/stats?range=90d"));
  assert.equal(stats90Res.status, 200);
  const stats90 = (await stats90Res.json()).stats;
  assert.equal(stats90.summary.views, 2);
  assert.equal(sumTrend(stats90.trend, "views"), stats90.summary.views);

  // Single post filter
  const statsSingleRes = await meStatsRoute.GET(new Request(`http://localhost/api/me/stats?range=all&postId=${p1Id}`));
  assert.equal(statsSingleRes.status, 200);
  const statsSingle = (await statsSingleRes.json()).stats;
  assert.equal(statsSingle.posts.length, 1);
  assert.equal(statsSingle.summary.views, 1);
  assert.equal(sumTrend(statsSingle.trend, "views"), 1);

  // 4-role isolation on /api/admin/analytics
  asUser(null);
  assert.equal((await adminAnalyticsRoute.GET(new Request("http://localhost/api/admin/analytics"))).status, 401);

  asUser(U1);
  assert.equal((await adminAnalyticsRoute.GET(new Request("http://localhost/api/admin/analytics"))).status, 403);

  asUser(null);
  asAdminCookie(modToken);
  assert.equal((await adminAnalyticsRoute.GET(new Request("http://localhost/api/admin/analytics"))).status, 403);

  // Super Admin access -> 200 + full reconciliation
  asAdminCookie(adminToken);
  assert.equal(
    (await adminAnalyticsRoute.GET(new Request("http://localhost/api/admin/analytics?range=bad"))).status,
    400,
  );
  const adminRes = await adminAnalyticsRoute.GET(new Request("http://localhost/api/admin/analytics?range=30d"));
  assert.equal(adminRes.status, 200);
  const analytics = (await adminRes.json()).analytics;
  assert.equal(analytics.userSummary.totalUsers, 4); // U1, U2, super1, mod1
  assert.equal(analytics.postSummary.totalNonDeleted, 2);
  assert.equal(analytics.engagementSummary.inRange.views, 1);
  assert.equal(analytics.engagementSummary.allTime.views, 2);
  assert.equal(analytics.engagementSummary.inRange.likes, 1);
  assert.equal(analytics.engagementSummary.inRange.comments, 1);
  assert.equal(analytics.engagementSummary.inRange.favorites, 1);
  assert.equal(analytics.engagementSummary.inRange.recreations, 1);
  assert.equal(analytics.governanceSummary.openReports, 1);
  assert.equal(analytics.governanceSummary.moderationActionsInRange, 3);

  assert.equal(sumTrend(analytics.trend, "views"), analytics.engagementSummary.inRange.views);
  assert.equal(sumTrend(analytics.trend, "likes"), analytics.engagementSummary.inRange.likes);
  assert.equal(sumTrend(analytics.trend, "comments"), analytics.engagementSummary.inRange.comments);
  assert.equal(sumTrend(analytics.trend, "favorites"), analytics.engagementSummary.inRange.favorites);
  assert.equal(sumTrend(analytics.trend, "recreations"), analytics.engagementSummary.inRange.recreations);
  assert.equal(sumTrend(analytics.trend, "moderationActions"), analytics.governanceSummary.moderationActionsInRange);

  assert.equal(analytics.unavailableModules.length, 4);
  for (const mod of analytics.unavailableModules) {
    assert.equal(mod.available, false);
    assert.equal(mod.status, "unavailable");
    assert.equal(mod.value, null);
  }

  // Keep appealsRoute referenced cleanly if needed (unused import check avoided)
  assert.ok(appealsRoute.GET);
});
