import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

(process.env as Record<string, string>).NODE_ENV = "test";

import { signAdminSessionToken } from "../src/lib/server/member-c/admin-crypto.ts";
import { setTestAdminCookieResolver, setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import {
  LocalDevCommunityMediaStorageAdapter,
  MAX_COMMUNITY_IMAGE_BYTES,
  MAX_COMMUNITY_IMAGE_LONG_EDGE,
  setTestCommunityMediaStorage,
  validateAndSanitizeImageBuffer,
} from "../src/lib/server/member-c/media-storage.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import { getMemberCService, setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";
import { createPostSchema } from "../src/lib/member-c/validation.ts";
import { sanitizeDraftMediaList } from "../src/lib/client/community-draft.ts";

import * as mediaUploadRoute from "../src/app/api/community/media/upload/route.ts";
import * as mediaGetRoute from "../src/app/api/community/media/[id]/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";

async function setupMediaTestEnv() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cs-media-test-"));
  const store = new InMemoryMemberCStore();
  const storage = new LocalDevCommunityMediaStorageAdapter(tempRoot);

  setTestMemberCStore(store);
  setTestCommunityMediaStorage(storage);

  let currentRegularActor: { uid: string; email: string } | null = null;
  let currentAdminCookie: string | null = null;

  setTestAuthResolver(async () =>
    currentRegularActor
      ? { uid: currentRegularActor.uid, email: currentRegularActor.email, email_verified: true }
      : null,
  );
  setTestAdminCookieResolver(async () => currentAdminCookie);

  await store.upsertUser("user-a", {
    email: "usera@example.com",
    nickname: "作者A",
    role: "user",
    onboardingCompleted: true,
  });
  await store.upsertUser("user-b", {
    email: "userb@example.com",
    nickname: "用户B",
    role: "user",
    onboardingCompleted: true,
  });
  await store.upsertUser("admin:csadmin", {
    email: "",
    nickname: "管理员",
    role: "admin",
    onboardingCompleted: true,
    personaSkipped: true,
  });

  const adminAcc = await store.createAdminAccount({
    username: "csadmin",
    passwordHash: "unused",
    userId: "admin:csadmin",
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 1,
    lastLoginAt: null,
    passwordChangedAt: new Date().toISOString(),
    createdBy: "test",
  });

  const adminCookie = signAdminSessionToken({
    sub: adminAcc.id,
    uid: "admin:csadmin",
    username: "csadmin",
    role: "admin",
    tv: 1,
  }).token;

  return {
    tempRoot,
    store,
    storage,
    adminCookie,
    setActor(actor: { uid: string; email: string } | null, cookie: string | null = null) {
      currentRegularActor = actor;
      currentAdminCookie = cookie;
    },
    async cleanup() {
      setTestAuthResolver(null);
      setTestAdminCookieResolver(null);
      setTestMemberCStore(null);
      setTestCommunityMediaStorage(null);
      await fs.rm(tempRoot, { recursive: true, force: true });
    },
  };
}

async function createSampleImageBuffer(format: "png" | "jpeg" | "webp" | "gif", withExif = false): Promise<Buffer> {
  const base = sharp({
    create: {
      width: 24,
      height: 24,
      channels: 3,
      background: { r: 220, g: 160, b: 140 },
    },
  });
  if (format === "png") return base.png().toBuffer();
  if (format === "webp") return base.webp().toBuffer();
  if (format === "gif") return base.gif().toBuffer();
  if (withExif) {
    return base
      .jpeg({ quality: 85 })
      .withMetadata({ exif: { IFD0: { Make: "SecretPhoneModel", Software: "EXIF-Test" } } })
      .toBuffer();
  }
  return base.jpeg().toBuffer();
}

function buildUploadRequest(buffer: Buffer, filename: string, mimeType: string): Request {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  form.append("file", blob, filename);
  return new Request("http://localhost:3000/api/community/media/upload", {
    method: "POST",
    body: form,
  });
}

test("Media upload rejects guest and admin-only cookie sessions", async () => {
  const env = await setupMediaTestEnv();
  try {
    const pngBuf = await createSampleImageBuffer("png");

    // 1. Guest
    env.setActor(null, null);
    const guestRes = await mediaUploadRoute.POST(buildUploadRequest(pngBuf, "a.png", "image/png"));
    assert.equal(guestRes.status, 401);
    const guestJson = await guestRes.json();
    assert.equal(guestJson.error, "UNAUTHORIZED");

    // 2. Admin-only cookie (cannot upload as regular user)
    env.setActor(null, env.adminCookie);
    const adminRes = await mediaUploadRoute.POST(buildUploadRequest(pngBuf, "a.png", "image/png"));
    assert.equal(adminRes.status, 401);
    const adminJson = await adminRes.json();
    assert.equal(adminJson.error, "USER_SESSION_REQUIRED");
  } finally {
    await env.cleanup();
  }
});

test("Media upload accepts JPEG/PNG/WebP/GIF, strips EXIF, and stores outside public/", async () => {
  const env = await setupMediaTestEnv();
  try {
    env.setActor({ uid: "user-a", email: "usera@example.com" });

    // JPEG with EXIF metadata should succeed and strip EXIF
    const jpgWithExif = await createSampleImageBuffer("jpeg", true);
    const sourceMeta = await sharp(jpgWithExif).metadata();
    assert.ok(sourceMeta.exif, "test input JPEG should carry EXIF before sanitization");

    const jpgRes = await mediaUploadRoute.POST(buildUploadRequest(jpgWithExif, "outfit.jpg", "image/jpeg"));
    assert.equal(jpgRes.status, 201);
    const jpgBody = await jpgRes.json();
    assert.equal(jpgBody.success, true);
    assert.equal(jpgBody.asset.storageMode, "local_dev_only");
    assert.equal(jpgBody.asset.mimeType, "image/jpeg");
    assert.match(jpgBody.asset.url, /^\/api\/community\/media\/[0-9a-f-]{36}$/);

    const loaded = await env.storage.getObject(jpgBody.asset.id);
    assert.ok(loaded);
    const storedMeta = await sharp(loaded.buffer).metadata();
    assert.equal(storedMeta.exif, undefined, "stored JPEG must have EXIF stripped");

    // Verify stored under tempRoot (outside workspace `public/`)
    const diskStat = await fs.stat(path.join(env.tempRoot, `${jpgBody.asset.id}.bin`));
    assert.ok(diskStat.isFile());

    // PNG, WebP, GIF
    for (const [fmt, mime, ext] of [
      ["png", "image/png", "png"],
      ["webp", "image/webp", "webp"],
      ["gif", "image/gif", "gif"],
    ] as const) {
      const buf = await createSampleImageBuffer(fmt);
      const res = await mediaUploadRoute.POST(buildUploadRequest(buf, `sample.${ext}`, mime));
      assert.equal(res.status, 201, `expected ${fmt} upload to succeed`);
      const body = await res.json();
      assert.equal(body.asset.mimeType, mime);
    }
  } finally {
    await env.cleanup();
  }
});

test("Media upload rejects SVG, spoofed MIME, corrupt bytes, oversized files, and traversal IDs", async () => {
  const env = await setupMediaTestEnv();
  try {
    env.setActor({ uid: "user-a", email: "usera@example.com" });

    // 1. SVG script payload
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "utf8");
    const svgRes = await mediaUploadRoute.POST(buildUploadRequest(svgBuf, "evil.svg", "image/svg+xml"));
    assert.equal(svgRes.status, 400);

    // 2. HTML masquerading as .jpg
    const fakeJpg = Buffer.from("<html><body>not an image</body></html>", "utf8");
    const fakeRes = await mediaUploadRoute.POST(buildUploadRequest(fakeJpg, "fake.jpg", "image/jpeg"));
    assert.equal(fakeRes.status, 400);

    // 3. Corrupt binary claiming JPEG header
    const corrupt = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const corruptRes = await mediaUploadRoute.POST(buildUploadRequest(corrupt, "bad.jpg", "image/jpeg"));
    assert.equal(corruptRes.status, 400);

    // 4. Oversized > 8 MB
    const oversized = Buffer.alloc(MAX_COMMUNITY_IMAGE_BYTES + 16, 0xff);
    const overRes = await mediaUploadRoute.POST(buildUploadRequest(oversized, "huge.jpg", "image/jpeg"));
    assert.equal(overRes.status, 413);

    // 5. Path traversal ID on GET
    const traversalRes = await mediaGetRoute.GET(
      new Request("http://localhost:3000/api/community/media/..%2F..%2F.env"),
      { params: { id: "../../.env" } },
    );
    assert.equal(traversalRes.status, 400);
    const traversalBody = await traversalRes.json();
    assert.equal(traversalBody.error, "INVALID_MEDIA_ID");
  } finally {
    await env.cleanup();
  }
});

test("Media GET enforces strict ACL across unattached, pending_review, published, blocked, and deleted posts", async () => {
  const env = await setupMediaTestEnv();
  try {
    const pngBuf = await createSampleImageBuffer("png");
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const uploadRes = await mediaUploadRoute.POST(buildUploadRequest(pngBuf, "look.png", "image/png"));
    assert.equal(uploadRes.status, 201);
    const { asset } = await uploadRes.json();
    const mediaId: string = asset.id;

    // 1. Unattached draft: author -> 200 (private), other user -> 403, guest -> 403, admin -> 200
    const authorDraftRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(authorDraftRes.status, 200);
    assert.equal(authorDraftRes.headers.get("X-Content-Type-Options"), "nosniff");
    assert.match(authorDraftRes.headers.get("Cache-Control") ?? "", /private/);

    env.setActor({ uid: "user-b", email: "userb@example.com" });
    const userBDraftRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(userBDraftRes.status, 403);

    env.setActor(null, null);
    const guestDraftRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(guestDraftRes.status, 403);

    env.setActor(null, env.adminCookie);
    const adminDraftRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(adminDraftRes.status, 200);

    // 2. Attach to image-only post (status = pending_review)
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const postCreateRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "",
          media: [{ url: asset.url, alt: "封面", order: 0 }],
          tags: ["春浅色"],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(postCreateRes.status, 201);
    const createdPayload = await postCreateRes.json();
    assert.equal(createdPayload.post.status, "pending_review");
    assert.equal(createdPayload.post.allowRecreation, false);
    assert.equal(createdPayload.post.title, "穿搭分享");

    // Pending: guest & user-b get 403, author & admin get 200
    env.setActor({ uid: "user-b", email: "userb@example.com" });
    const pendingUserB = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(pendingUserB.status, 403);

    env.setActor(null, env.adminCookie);
    const pendingAdmin = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(pendingAdmin.status, 200);

    // 3. Approve post -> published -> guest & user-b get 200
    const service = getMemberCService();
    await service.reviewPost(
      createdPayload.id,
      {
        uid: "admin:csadmin",
        email: null,
        email_verified: true,
        role: "admin",
        legacyRole: null,
        authSource: "admin_session",
      },
      { decision: "approve", reason: "合规通过" },
    );

    env.setActor(null, null);
    const pubGuest = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(pubGuest.status, 200);
    assert.match(pubGuest.headers.get("Cache-Control") ?? "", /public/);

    // 4. Blocked peer cannot access published post's media
    await env.store.addBlock("user-b", "user-a");
    env.setActor({ uid: "user-b", email: "userb@example.com" });
    const blockedRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(blockedRes.status, 403);

    // 5. Delete post -> author/guest get 404, moderator still gets 200 for audit
    await env.store.removeBlock("user-b", "user-a");
    await env.store.updatePost(createdPayload.id, { status: "deleted" });
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const deletedAuthorRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(deletedAuthorRes.status, 404);

    env.setActor(null, env.adminCookie);
    const deletedAdminRes = await mediaGetRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${mediaId}`),
      { params: { id: mediaId } },
    );
    assert.equal(deletedAdminRes.status, 200);
  } finally {
    await env.cleanup();
  }
});

test("Validation, draft sanitizer, and detail isFollowingAuthor contract hold", async () => {
  const env = await setupMediaTestEnv();
  try {
    // createPostSchema defaults allowRecreation to false and permits image-only posts
    const validImageOnly = createPostSchema.safeParse({
      content: "",
      media: [{ url: "/api/community/media/11111111-1111-4111-8111-111111111111", alt: "图1", order: 0 }],
      userConfirmed: true,
    });
    assert.equal(validImageOnly.success, true);
    if (validImageOnly.success) {
      assert.equal(validImageOnly.data.allowRecreation, false);
    }

    // Empty content + empty media must fail
    const emptyBoth = createPostSchema.safeParse({
      content: "",
      media: [],
      userConfirmed: true,
    });
    assert.equal(emptyBoth.success, false);

    // Reject blob:, data:, file:, signed URLs
    const blobMedia = createPostSchema.safeParse({
      content: "test",
      media: [{ url: "blob:http://localhost:3000/123", alt: "x", order: 0 }],
      userConfirmed: true,
    });
    assert.equal(blobMedia.success, false);

    // Client draft sanitizer drops blob:/data:/file: and keeps /api/community/media/<id>
    const sanitized = sanitizeDraftMediaList([
      { url: "blob:http://localhost:3000/abc", alt: "bad1" },
      { url: "data:image/png;base64,AAAA", alt: "bad2" },
      { url: "file:///C:/secret.png", alt: "bad3" },
      { url: "/api/community/media/11111111-1111-4111-8111-111111111111", alt: "good" },
    ]);
    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].url, "/api/community/media/11111111-1111-4111-8111-111111111111");

    // getPostDetail sets viewerState.isFollowingAuthor accurately
    const service = getMemberCService();
    const created = await service.submitPost(
      {
        uid: "user-a",
        email: "usera@example.com",
        email_verified: true,
        role: "user",
        legacyRole: null,
        authSource: "test",
      },
      { content: "春季柔和穿搭", tags: ["春季型"], userConfirmed: true },
    );
    await service.reviewPost(
      created.post.id,
      {
        uid: "admin:csadmin",
        email: null,
        email_verified: true,
        role: "admin",
        legacyRole: null,
        authSource: "admin_session",
      },
      { decision: "approve", reason: "pass" },
    );

    const beforeFollow = await service.getPostDetail(created.post.id, {
      uid: "user-b",
      email: "userb@example.com",
      email_verified: true,
      role: "user",
      legacyRole: null,
      authSource: "test",
    });
    assert.equal(beforeFollow.viewerState.isFollowingAuthor, false);

    await env.store.setFollow("user-b", "user-a", true);
    const afterFollow = await service.getPostDetail(created.post.id, {
      uid: "user-b",
      email: "userb@example.com",
      email_verified: true,
      role: "user",
      legacyRole: null,
      authSource: "test",
    });
    assert.equal(afterFollow.viewerState.isFollowingAuthor, true);
  } finally {
    await env.cleanup();
  }
});

test("validateAndSanitizeImageBuffer resizes >2048px JPEG/PNG/WebP, preserves alpha & GIF frames, strips EXIF, and never upscales small images", async () => {
  // 1. Large JPEG (3200x2400) with EXIF -> resized to 2048x1536, EXIF stripped, real dimensions returned
  const largeJpegWithExif = await sharp({
    create: {
      width: 3200,
      height: 2400,
      channels: 3,
      background: { r: 190, g: 130, b: 110 },
    },
  })
    .jpeg({ quality: 92 })
    .withMetadata({ exif: { IFD0: { Make: "TestCamera", Model: "SecretModel" } } })
    .toBuffer();

  const sanitizedJpg = await validateAndSanitizeImageBuffer(largeJpegWithExif, "image/jpeg");
  assert.equal(sanitizedJpg.mimeType, "image/jpeg");
  assert.equal(sanitizedJpg.width, MAX_COMMUNITY_IMAGE_LONG_EDGE);
  assert.equal(sanitizedJpg.height, 1536);
  assert.equal(sanitizedJpg.sizeBytes, sanitizedJpg.buffer.length);
  const jpgMeta = await sharp(sanitizedJpg.buffer).metadata();
  assert.equal(jpgMeta.width, 2048);
  assert.equal(jpgMeta.height, 1536);
  assert.equal(jpgMeta.exif, undefined);

  // 2. Large RGBA PNG (3000x2000) -> resized to 2048x1365, alpha channel preserved
  const largeRgbaPng = await sharp({
    create: {
      width: 3000,
      height: 2000,
      channels: 4,
      background: { r: 80, g: 150, b: 220, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();

  const sanitizedPng = await validateAndSanitizeImageBuffer(largeRgbaPng, "image/png");
  assert.equal(sanitizedPng.mimeType, "image/png");
  assert.equal(sanitizedPng.width, 2048);
  assert.equal(sanitizedPng.height, 1365);
  assert.equal(sanitizedPng.sizeBytes, sanitizedPng.buffer.length);
  const pngMeta = await sharp(sanitizedPng.buffer).metadata();
  assert.equal(pngMeta.hasAlpha, true);
  assert.equal(pngMeta.channels, 4);

  // 3. Large portrait RGBA WebP (2400x3200) -> resized to 1536x2048, alpha preserved
  const largeRgbaWebp = await sharp({
    create: {
      width: 2400,
      height: 3200,
      channels: 4,
      background: { r: 120, g: 200, b: 170, alpha: 0.7 },
    },
  })
    .webp({ quality: 90 })
    .toBuffer();

  const sanitizedWebp = await validateAndSanitizeImageBuffer(largeRgbaWebp, "image/webp");
  assert.equal(sanitizedWebp.mimeType, "image/webp");
  assert.equal(sanitizedWebp.width, 1536);
  assert.equal(sanitizedWebp.height, 2048);
  assert.equal(sanitizedWebp.sizeBytes, sanitizedWebp.buffer.length);
  const webpMeta = await sharp(sanitizedWebp.buffer).metadata();
  assert.equal(webpMeta.hasAlpha, true);

  // 4. Small images (320x240) must NEVER be upscaled
  for (const [fmt, mime] of [
    ["jpeg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ] as const) {
    const smallBuf = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 210, g: 180, b: 150 } },
    })
      [fmt]()
      .toBuffer();
    const out = await validateAndSanitizeImageBuffer(smallBuf, mime);
    assert.equal(out.width, 320, `${fmt} small image width must not be upscaled`);
    assert.equal(out.height, 240, `${fmt} small image height must not be upscaled`);
    assert.equal(out.mimeType, mime);
  }

  // 5. Animated GIF (2 distinct frames via Create.pageHeight + noise) preserves all frames
  const animatedGif = await sharp({
    create: {
      width: 32,
      height: 64,
      channels: 4,
      background: { r: 220, g: 140, b: 120, alpha: 1 },
      noise: { type: "gaussian", mean: 128, sigma: 30 },
      pageHeight: 32,
    },
  })
    .gif()
    .toBuffer();
  const inputGifMeta = await sharp(animatedGif, { animated: true }).metadata();
  assert.equal(inputGifMeta.pages, 2);
  const sanitizedGif = await validateAndSanitizeImageBuffer(animatedGif, "image/gif");
  assert.equal(sanitizedGif.mimeType, "image/gif");
  const gifMeta = await sharp(sanitizedGif.buffer, { animated: true }).metadata();
  assert.equal(gifMeta.pages, 2);

  // 6. High-entropy JPEG (>2048px, >1.5MB at q=84) exercises bounded q=82 fallback and caps dimensions
  const noisyJpeg = await sharp({
    create: {
      width: 2400,
      height: 1600,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .jpeg({ quality: 92 })
    .toBuffer();
  const sanitizedNoisy = await validateAndSanitizeImageBuffer(noisyJpeg, "image/jpeg");
  assert.equal(sanitizedNoisy.mimeType, "image/jpeg");
  assert.equal(sanitizedNoisy.width, 2048);
  assert.equal(sanitizedNoisy.height, 1365);
  assert.equal(sanitizedNoisy.sizeBytes, sanitizedNoisy.buffer.length);
  assert.ok(sanitizedNoisy.sizeBytes < noisyJpeg.length);
});
