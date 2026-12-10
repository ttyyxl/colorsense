import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";

(process.env as Record<string, string>).NODE_ENV = "test";

import { setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import {
  LocalDevCommunityMediaStorageAdapter,
  setTestCommunityMediaStorage,
} from "../src/lib/server/member-c/media-storage.ts";
import { setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";
import { prepareCommunityPayload } from "../src/lib/server/compositions/community.ts";
import { SavedCompositionSchema } from "../src/lib/composition/persistence/contracts.ts";
import {
  compositionPublicationKey,
  refreshCommunityPublication,
  submitCommunityAfterConfirmation,
  type PublicationAttempt,
} from "../src/lib/composition/persistence/community.ts";
import {
  postCommunityComposition,
  uploadCommunityImage,
} from "../src/lib/composition/persistence/community-upload.ts";
import {
  consumeCommunityHandoff,
  writeCommunityHandoff,
} from "../src/lib/client/community-handoff.ts";
import { buildCreateHref } from "../src/lib/create-workbench.ts";

import * as mediaUploadRoute from "../src/app/api/community/media/upload/route.ts";
import * as mediaItemRoute from "../src/app/api/community/media/[id]/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";
import * as postDetailRoute from "../src/app/api/community/posts/[id]/route.ts";
import * as myPostsRoute from "../src/app/api/me/posts/route.ts";
import * as modReviewRoute from "../src/app/api/community/moderation/posts/[id]/review/route.ts";
import * as recreationRoute from "../src/app/api/community/posts/[id]/recreation/route.ts";
import * as recreationEventsRoute from "../src/app/api/community/posts/[id]/recreation-events/route.ts";
import * as favoriteRoute from "../src/app/api/community/posts/[id]/favorite/route.ts";
import * as myFavoritesRoute from "../src/app/api/me/favorites/route.ts";
import * as creatorContextRoute from "../src/app/api/me/persona/creator-context/route.ts";
import * as dashboardRoute from "../src/app/api/me/dashboard/route.ts";

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const savedFixture = JSON.parse(
  readFileSync(new URL("../mocks/d04/saved-composition.json", import.meta.url), "utf8"),
);

async function makePngBytes(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 80,
      channels: 3,
      background: { r: 238, g: 246, b: 255 },
    },
  })
    .png()
    .toBuffer();
}

function setupHarness() {
  const store = new InMemoryMemberCStore();
  const tempRoot = mkdtempSync(path.join(tmpdir(), "cs-bcd-int-"));
  const mediaAdapter = new LocalDevCommunityMediaStorageAdapter(tempRoot);
  setTestMemberCStore(store);
  setTestCommunityMediaStorage(mediaAdapter);

  let activeActor: { uid: string; email: string } | null = null;
  setTestAuthResolver(async () =>
    activeActor
      ? {
          uid: activeActor.uid,
          email: activeActor.email,
          email_verified: true,
        }
      : null,
  );

  return {
    store,
    setActor(actor: { uid: string; email: string } | null) {
      activeActor = actor;
    },
    cleanup() {
      setTestMemberCStore(null);
      setTestCommunityMediaStorage(null);
      setTestAuthResolver(null);
      rmSync(tempRoot, { recursive: true, force: true });
    },
  };
}

test("D -> C integration: prepareCommunityPayload + media upload + POST /api/community/posts + idempotency + long item name", async () => {
  const harness = setupHarness();
  try {
    const saved = SavedCompositionSchema.parse(structuredClone(savedFixture.data));
    // Verify SavedItemSchema max(100) item name (72 chars) is compatible with prepareCommunityPayload & C submitPost.
    saved.snapshot.items[0].name = "春季柔浅雾霾蓝垂感针织开衫搭配同色系高腰直筒长裤以及米白色乐福鞋组合示例长名称单品".padEnd(72, "X");
    assert.ok(saved.snapshot.items[0].name.length > 60 && saved.snapshot.items[0].name.length <= 100);

    const owner = { uid: saved.ownerUserId, email: "d-owner@example.com" };
    const otherUser = { uid: "other-user-uid", email: "other@example.com" };
    harness.setActor(owner);

    const pngBytes = await makePngBytes();
    const imageFile = new File([new Uint8Array(pngBytes)], "composition.png", { type: "image/png" });
    const attempt: PublicationAttempt = {};

    const createdLongName = saved.snapshot.items[0].name;
    type CapturedPost = { outfitItems?: Array<{ name: string; category: string }> };
    const captured: { createdPost?: CapturedPost; detailPost?: CapturedPost } = {};
    const routeFetcher = async (url: string, init?: RequestInit): Promise<Response> => {
      if (url === "/api/community/media/upload" && init?.method === "POST") {
        return mediaUploadRoute.POST(new Request(`http://localhost${url}`, init));
      }
      if (url === "/api/community/posts" && init?.method === "POST") {
        const res = await postsRoute.POST(new Request(`http://localhost${url}`, init));
        const cloned = (await res.clone().json().catch(() => null)) as {
          post?: CapturedPost;
        } | null;
        if (cloned?.post) {
          captured.createdPost = cloned.post;
        }
        return res;
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
    };

    const submissionInput = {
      compositionVersion: saved.revision,
      caption: "今日春季浅色通勤画布搭配分享",
      tags: ["春季浅色", "通勤"],
      userConfirmed: true,
      idempotencyKey: compositionPublicationKey(saved),
    };

    const result = await submitCommunityAfterConfirmation(saved, submissionInput, imageFile, attempt, {
      prepare: (value) => prepareCommunityPayload(saved, { uid: owner.uid }, value),
      upload: (file) => uploadCommunityImage(file, routeFetcher),
      send: (payload) => postCommunityComposition(payload, routeFetcher),
    });

    assert.equal(result.state, "submitted");
    if (result.state !== "submitted") return;
    assert.equal(result.status, "pending_review");
    assert.equal(result.deduplicated, false);
    assert.equal(captured.createdPost?.outfitItems?.[0]?.name, createdLongName);
    assert.equal(captured.createdPost?.outfitItems?.[0]?.name.length, 72);

    // Retry with identical attempt/idempotencyKey must deduplicate without creating a second post.
    const retryResult = await submitCommunityAfterConfirmation(saved, submissionInput, imageFile, attempt, {
      prepare: (value) => prepareCommunityPayload(saved, { uid: owner.uid }, value),
      upload: (file) => uploadCommunityImage(file, routeFetcher),
      send: (payload) => postCommunityComposition(payload, routeFetcher),
    });
    assert.equal(retryResult.state, "submitted");
    if (retryResult.state === "submitted") {
      assert.equal(retryResult.postId, result.postId);
      assert.equal(retryResult.deduplicated, true);
    }

    // Tampered payload with same idempotencyKey must return 409 IDEMPOTENCY_CONFLICT.
    const conflictRes = await postsRoute.POST(
      new Request("http://localhost/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...attempt.payload!,
          content: "被篡改后的文案",
        }),
      }),
    );
    assert.equal(conflictRes.status, 409);

    // Owner can refresh status via GET /api/community/posts/:id & GET /api/me/posts; other user cannot view pending media.
    const refreshed = await refreshCommunityPublication(saved, result.postId, {
      get: async (id) => {
        const res = await postDetailRoute.GET(new Request(`http://localhost/api/community/posts/${id}`), {
          params: { id },
        });
        const body = (await res.json()) as { post: CapturedPost };
        captured.detailPost = body.post;
        return body.post;
      },
      list: async () => {
        const res = await myPostsRoute.GET();
        const body = (await res.json()) as { posts: unknown[] };
        return body.posts;
      },
    });
    assert.equal(refreshed.state, "submitted");
    if (refreshed.state === "submitted") {
      assert.equal(refreshed.postId, result.postId);
    }
    assert.equal(captured.detailPost?.outfitItems?.[0]?.name, createdLongName);
    assert.equal(captured.detailPost?.outfitItems?.[0]?.name.length, 72);

    // Author PATCH outfitItems preserves >60 (<=100) chars and applies plain-text sanitization consistently.
    const updatedRawName = `${"秋季暖沙米驼色羊毛短外套搭配焦糖半身裙与浅金扣玛丽珍鞋示例长名称更新测试".padEnd(70, "Y")}<script>`;
    const patchRes = await postDetailRoute.PATCH(
      new Request(`http://localhost/api/community/posts/${result.postId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outfitItems: [{ name: updatedRawName, category: "top<", owned: true }],
        }),
      }),
      { params: { id: result.postId } },
    );
    assert.equal(patchRes.status, 200);
    const patchBody = (await patchRes.json()) as {
      post: { outfitItems: Array<{ name: string; category: string }> };
    };
    const expectedSanitizedName = updatedRawName.replace(/</g, "＜").replace(/>/g, "＞");
    assert.equal(patchBody.post.outfitItems[0].name, expectedSanitizedName);
    assert.ok(patchBody.post.outfitItems[0].name.length > 60 && patchBody.post.outfitItems[0].name.length <= 100);
    assert.equal(patchBody.post.outfitItems[0].category, "top＜");

    const mediaId = attempt.asset!.id;
    harness.setActor(otherUser);
    const otherMediaRes = await mediaItemRoute.GET(
      new Request(`http://localhost/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(otherMediaRes.status, 403);

    // Cross-user cannot reference owner's uploaded asset in a new post.
    const stealRes = await postsRoute.POST(
      new Request("http://localhost/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "盗用他人媒体",
          media: [{ url: `/api/community/media/${mediaId}`, order: 0 }],
          tags: [],
          sourceType: "manual",
          isAiGenerated: false,
          allowRecreation: false,
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(stealRes.status, 403);
  } finally {
    harness.cleanup();
  }
});

test("B -> C integration: handoff storage one-time consumption + create href + manual/ai_draft post creation", async () => {
  const harness = setupHarness();
  const storageMap = new Map<string, string>();
  const globalAny = globalThis as unknown as { window?: unknown };
  const prevWindow = globalAny.window;
  globalAny.window = {
    sessionStorage: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
    },
  };

  try {
    assert.equal(buildCreateHref({ source: "community", mode: "manual" }), "/create?mode=manual&source=community");
    assert.equal(writeCommunityHandoff("  早春鹅黄开衫搭配灵感  "), true);
    assert.deepEqual(consumeCommunityHandoff(), {
      content: "早春鹅黄开衫搭配灵感",
      title: "",
      tags: [],
    });
    assert.equal(consumeCommunityHandoff(), null);

    harness.setActor({ uid: "b-user-1", email: "b1@example.com" });
    const aiRes = await postsRoute.POST(
      new Request("http://localhost/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "AI 形象图卡草稿",
          content: "早春鹅黄开衫搭配灵感",
          media: [],
          tags: ["早春搭配"],
          sourceType: "ai_draft",
          sourceId: "draft-001",
          sourceVersion: "1",
          isAiGenerated: false,
          allowRecreation: true,
          userConfirmed: true,
          idempotencyKey: "B:draft-001:v1",
        }),
      }),
    );
    assert.equal(aiRes.status, 201);
    const aiPayload = (await aiRes.json()) as {
      success: boolean;
      post: { isAiGenerated: boolean; aiLabel: string; sourceType: string; status: string };
    };
    assert.equal(aiPayload.success, true);
    assert.equal(aiPayload.post.sourceType, "ai_draft");
    assert.equal(aiPayload.post.isAiGenerated, true);
    assert.equal(aiPayload.post.aiLabel, "AI 辅助生成");
    assert.equal(aiPayload.post.status, "pending_review");
  } finally {
    globalAny.window = prevWindow;
    harness.cleanup();
  }
});

test("A <-> C integration: recreation auth, recreation event dedupe, favorites inspirationRef, creator-context & dashboard", async () => {
  const harness = setupHarness();
  try {
    const author = { uid: "a-author-1", email: "author@example.com" };
    const recreator = { uid: "a-recreator-1", email: "recreator@example.com" };
    const mod = { uid: "mod-1", email: "mod@example.com" };
    await harness.store.upsertUser(mod.uid, { email: mod.email, role: "moderator" });

    harness.setActor(author);
    const createRes = await postsRoute.POST(
      new Request("http://localhost/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "可复刻通勤模板",
          content: "雾霾蓝外套 + 米白直筒裤",
          media: [],
          adaptedSeasons: ["summer"],
          colorPalette: ["#B8D4E8", "#F4EFE6"],
          tags: ["通勤"],
          outfitItems: [{ name: "雾霾蓝西装", category: "top", colorHex: "#B8D4E8", owned: true }],
          sourceType: "manual",
          isAiGenerated: false,
          allowRecreation: true,
          userConfirmed: true,
        }),
      }),
    );
    const created = (await createRes.json()) as { id: string };

    // Pending post cannot be recreated.
    harness.setActor(recreator);
    const pendingRecRes = await recreationRoute.GET(
      new Request(`http://localhost/api/community/posts/${created.id}/recreation`),
      { params: { id: created.id } },
    );
    const pendingRec = (await pendingRecRes.json()) as { recreation: { allowed: boolean } };
    assert.equal(pendingRec.recreation.allowed, false);

    // Approve post via moderator.
    harness.setActor(mod);
    const approveRes = await modReviewRoute.POST(
      new Request(`http://localhost/api/community/moderation/posts/${created.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "approve", reason: "符合社区规范" }),
      }),
      { params: { id: created.id } },
    );
    assert.equal(approveRes.status, 200);

    // Published + allowRecreation=true allows recreation & favorite inspirationRef.
    harness.setActor(recreator);
    const authRecRes = await recreationRoute.GET(
      new Request(`http://localhost/api/community/posts/${created.id}/recreation`),
      { params: { id: created.id } },
    );
    const authRec = (await authRecRes.json()) as {
      recreation: { allowed: boolean; outfitItems: unknown[]; contractVersion: string };
    };
    assert.equal(authRec.recreation.allowed, true);
    assert.equal(authRec.recreation.outfitItems.length, 1);
    assert.equal(authRec.recreation.contractVersion, "1.0");

    const ev1 = await recreationEventsRoute.POST(
      new Request(`http://localhost/api/community/posts/${created.id}/recreation-events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dedupeKey: "rec-dedupe-1", recreationId: "rec-001" }),
      }),
      { params: { id: created.id } },
    );
    const ev1Body = (await ev1.json()) as { recorded: boolean; recreationCount: number };
    assert.equal(ev1Body.recorded, true);
    assert.equal(ev1Body.recreationCount, 1);

    const ev2 = await recreationEventsRoute.POST(
      new Request(`http://localhost/api/community/posts/${created.id}/recreation-events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dedupeKey: "rec-dedupe-1", recreationId: "rec-001" }),
      }),
      { params: { id: created.id } },
    );
    const ev2Body = (await ev2.json()) as { recorded: boolean; recreationCount: number };
    assert.equal(ev2Body.recorded, false);
    assert.equal(ev2Body.recreationCount, 1);

    await favoriteRoute.PUT(
      new Request(`http://localhost/api/community/posts/${created.id}/favorite`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sceneCategory: "通勤", styleCategory: "极简", note: "参考配色" }),
      }),
      { params: { id: created.id } },
    );
    const favsRes = await myFavoritesRoute.GET(new Request("http://localhost/api/me/favorites"));
    const favsBody = (await favsRes.json()) as {
      favorites: Array<{ inspirationRef: { sourcePostId: string; available: boolean; allowRecreation: boolean } }>;
    };
    assert.equal(favsBody.favorites[0].inspirationRef.sourcePostId, created.id);
    assert.equal(favsBody.favorites[0].inspirationRef.available, true);
    assert.equal(favsBody.favorites[0].inspirationRef.allowRecreation, true);

    const ctxRes = await creatorContextRoute.GET(new Request("http://localhost/api/me/persona/creator-context"));
    const ctxBody = (await ctxRes.json()) as { context: { privacyLocks: { enforcedByServer: boolean } } };
    assert.equal(ctxBody.context.privacyLocks.enforcedByServer, true);

    const dashRes = await dashboardRoute.GET();
    const dashBody = (await dashRes.json()) as {
      success: boolean;
      dashboard: { cDomainSummary: { favoriteCount: number } };
    };
    assert.equal(dashBody.success, true);
    assert.equal(dashBody.dashboard.cDomainSummary.favoriteCount, 1);
  } finally {
    harness.cleanup();
  }
});
