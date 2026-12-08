import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

(process.env as Record<string, string>).NODE_ENV = "test";

import { signAdminSessionToken } from "../src/lib/server/member-c/admin-crypto.ts";
import { setTestAdminCookieResolver, setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import { errorResponsePayload } from "../src/lib/server/member-c/errors.ts";
import {
  getCommunityMediaStorage,
  K03CommunityMediaStorageAdapter,
  LocalDevCommunityMediaStorageAdapter,
  setTestCommunityMediaStorage,
  validateAndSanitizeImageBuffer,
} from "../src/lib/server/member-c/media-storage.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import { setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";
import { createCommunityResourceService, PersistentStorageAdapter } from "../src/lib/server/resources/index.ts";
import {
  CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS,
  CloudBaseObjectStore,
} from "../src/lib/server/resources/cloudbase.ts";
import type { PrivateObjectStore, ResourceRepository, StoredResource } from "../src/lib/server/resources/types.ts";
import { ApiError } from "../src/lib/shared/api-types.ts";
import type { CommunityPostRecord } from "../src/lib/member-c/types.ts";

import * as mediaUploadRoute from "../src/app/api/community/media/upload/route.ts";
import * as mediaItemRoute from "../src/app/api/community/media/[id]/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";
import * as postItemRoute from "../src/app/api/community/posts/[id]/route.ts";

class InMemoryResourceRepository implements ResourceRepository {
  rows = new Map<string, StoredResource>();

  async find(id: string): Promise<StoredResource | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async insert(resource: StoredResource): Promise<void> {
    if (this.rows.has(resource.resourceId)) {
      throw new ApiError("CONFLICT");
    }
    this.rows.set(resource.resourceId, { ...resource });
  }

  async transition(
    id: string,
    version: number,
    state: StoredResource["state"],
    patch: Partial<Pick<StoredResource, "state" | "status" | "version" | "updatedAt">>,
  ): Promise<StoredResource | null> {
    const current = this.rows.get(id);
    if (!current || current.version !== version || current.state !== state) {
      return null;
    }
    const next: StoredResource = {
      ...current,
      ...(patch.state !== undefined ? { state: patch.state } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.version !== undefined ? { version: patch.version } : {}),
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };
    this.rows.set(id, next);
    return { ...next };
  }
}

class InMemoryPrivateObjectStore implements PrivateObjectStore {
  readonly bucketId: string;
  private readonly buckets = new Map<string, Map<string, { bytes: Uint8Array; mediaType: string }>>();
  failNextPutError: Error | null = null;
  failNextReadError: Error | null = null;
  failNextRemoveError: Error | null = null;

  constructor(bucketId = "colorsense-private-test") {
    this.bucketId = bucketId;
  }

  bucket(bucketId?: string): Map<string, { bytes: Uint8Array; mediaType: string }> {
    const key = bucketId ?? this.bucketId;
    let map = this.buckets.get(key);
    if (!map) {
      map = new Map();
      this.buckets.set(key, map);
    }
    return map;
  }

  get objects(): Map<string, { bytes: Uint8Array; mediaType: string }> {
    return this.bucket(this.bucketId);
  }

  async put(
    key: string,
    bytes: Uint8Array,
    mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif",
    bucketId?: string,
  ): Promise<void> {
    if (this.failNextPutError) {
      const err = this.failNextPutError;
      this.failNextPutError = null;
      throw err;
    }
    this.bucket(bucketId).set(key, { bytes: new Uint8Array(bytes), mediaType });
  }

  async read(key: string, bucketId?: string): Promise<Uint8Array> {
    if (this.failNextReadError) {
      const err = this.failNextReadError;
      this.failNextReadError = null;
      throw err;
    }
    const found = this.bucket(bucketId).get(key);
    if (!found) {
      throw new ApiError("NOT_FOUND");
    }
    return new Uint8Array(found.bytes);
  }

  async remove(key: string, bucketId?: string): Promise<void> {
    if (this.failNextRemoveError) {
      const err = this.failNextRemoveError;
      this.failNextRemoveError = null;
      throw err;
    }
    this.bucket(bucketId).delete(key);
  }

  async sign(key: string, expiresIn: number, bucketId?: string): Promise<string> {
    const targetBucket = bucketId ?? this.bucketId;
    return `https://signed.example.invalid/${targetBucket}/${key}?expiresIn=${expiresIn}&token=test`;
  }
}

async function createSamplePng(r = 120, g = 180, b = 240): Promise<Buffer> {
  return sharp({
    create: { width: 32, height: 32, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

function buildUploadRequest(buffer: Buffer, filename = "look.png", mimeType = "image/png"): Request {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
  return new Request("http://localhost:3000/api/community/media/upload", {
    method: "POST",
    body: form,
  });
}

async function setupK03IntegrationEnv() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cs-k03-media-"));
  const store = new InMemoryMemberCStore();
  const repo = new InMemoryResourceRepository();
  const objects = new InMemoryPrivateObjectStore();
  const persistent = new PersistentStorageAdapter(repo, objects);
  const resourceService = createCommunityResourceService(persistent);
  const legacyLocal = new LocalDevCommunityMediaStorageAdapter(tempRoot);
  const k03Adapter = new K03CommunityMediaStorageAdapter({
    service: resourceService,
    legacyLocalAdapter: legacyLocal,
  });

  setTestMemberCStore(store);
  setTestCommunityMediaStorage(k03Adapter);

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
    repo,
    objects,
    persistent,
    legacyLocal,
    k03Adapter,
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

test("K03CommunityMediaStorageAdapter supports upload, metadata, read, delete with tombstone, retry, and cross-kind isolation", async () => {
  const env = await setupK03IntegrationEnv();
  try {
    const pngBuf = await createSamplePng();
    const sanitized = await validateAndSanitizeImageBuffer(pngBuf, "image/png");
    const assetId = randomUUID();

    // 1. Put + getMetadata + getObject
    const meta = await env.k03Adapter.putObject({
      assetId,
      ownerUid: "user-a",
      payload: sanitized,
    });
    assert.equal(meta.id, assetId);
    assert.equal(meta.ownerUid, "user-a");
    assert.equal(meta.storageMode, "external");
    assert.equal(meta.lifecycleState, "ready");
    assert.equal(meta.resourceStatus, "active");

    const fetchedMeta = await env.k03Adapter.getMetadata(assetId);
    assert.ok(fetchedMeta);
    assert.equal(fetchedMeta.id, assetId);

    const fetchedObj = await env.k03Adapter.getObject(assetId);
    assert.ok(fetchedObj);
    assert.equal(fetchedObj.meta.storageMode, "external");
    assert.equal(fetchedObj.buffer.length, sanitized.sizeBytes);

    // 2. Delete retains tombstone in cs_resources and removes object bytes
    const deleted = await env.k03Adapter.deleteObject(assetId);
    assert.equal(deleted, true);
    const tombstone = await env.repo.find(assetId);
    assert.ok(tombstone);
    assert.equal(tombstone.status, "deleted");
    assert.equal(tombstone.state, "deleted");
    assert.equal(env.objects.objects.size, 0);

    // Active metadata & object become null, includeInactive still exposes tombstone
    assert.equal(await env.k03Adapter.getMetadata(assetId), null);
    assert.equal(await env.k03Adapter.getObject(assetId), null);
    const inactiveMeta = await env.k03Adapter.getMetadata(assetId, { includeInactive: true });
    assert.ok(inactiveMeta);
    assert.equal(inactiveMeta.lifecycleState, "deleted");
    assert.equal(inactiveMeta.resourceStatus, "deleted");

    // Idempotent repeat delete succeeds cleanly
    assert.equal(await env.k03Adapter.deleteObject(assetId), true);

    // 3. Failure & retry: failed upload keeps record for cleanup; failed remove retries cleanly
    const failedPutId = randomUUID();
    env.objects.failNextPutError = new ApiError("UPSTREAM_TIMEOUT");
    await assert.rejects(
      () => env.k03Adapter.putObject({ assetId: failedPutId, ownerUid: "user-a", payload: sanitized }),
      (err: unknown) => err instanceof Error && "status" in err && (err as { status: number }).status === 504,
    );
    const failedRow = await env.repo.find(failedPutId);
    assert.ok(failedRow);
    assert.equal(failedRow.state, "failed");
    assert.equal(await env.k03Adapter.getMetadata(failedPutId), null);
    assert.equal(await env.k03Adapter.getObject(failedPutId), null);
    assert.equal(await env.k03Adapter.deleteObject(failedPutId), true);
    assert.equal((await env.repo.find(failedPutId))?.state, "deleted");

    // Failed remove (state=deleting) -> retry succeeds
    const retryDelId = randomUUID();
    await env.k03Adapter.putObject({ assetId: retryDelId, ownerUid: "user-a", payload: sanitized });
    env.objects.failNextRemoveError = new ApiError("UPSTREAM_ERROR");
    await assert.rejects(
      () => env.k03Adapter.deleteObject(retryDelId),
      (err: unknown) => err instanceof Error && "status" in err && (err as { status: number }).status === 502,
    );
    assert.equal((await env.repo.find(retryDelId))?.state, "deleting");
    assert.equal(await env.k03Adapter.deleteObject(retryDelId), true);
    assert.equal((await env.repo.find(retryDelId))?.state, "deleted");

    // 4. Cross-kind isolation: non-community_image (outfit_cover) returns null/false and 404 on GET
    const privateResult = await env.persistent.put(
      { kind: "outfit_cover", mediaType: "image/png", bytes: new Uint8Array(sanitized.buffer) },
      { user: { uid: "user-a" }, purpose: "view" },
    );
    const outfitId = privateResult.resource.resourceId;
    assert.equal(await env.k03Adapter.getMetadata(outfitId), null);
    assert.equal(await env.k03Adapter.getMetadata(outfitId, { includeInactive: true }), null);
    assert.equal(await env.k03Adapter.getObject(outfitId), null);
    assert.equal(await env.k03Adapter.deleteObject(outfitId), false);

    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const crossKindRes = await mediaItemRoute.GET(
      new Request(`http://localhost:3000/api/community/media/${outfitId}`),
      { params: { id: outfitId } },
    );
    assert.equal(crossKindRes.status, 404);

    // 5. Corrupted checksum on active/ready object must surface as 503 MEDIA_STORAGE_UNAVAILABLE
    const corruptId = randomUUID();
    await env.k03Adapter.putObject({ assetId: corruptId, ownerUid: "user-a", payload: sanitized });
    const row = env.repo.rows.get(corruptId)!;
    env.objects.objects.set(row.storageKey, { bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" });
    await assert.rejects(
      () => env.k03Adapter.getObject(corruptId),
      (err: unknown) => err instanceof Error && "status" in err && (err as { status: number }).status === 503,
    );
  } finally {
    await env.cleanup();
  }
});

test("getCommunityMediaStorage fails closed (503) when K02/K03 env is missing, and honors local_dev_only and legacy read fallback flags", async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    RESOURCES_DB_READY: process.env.RESOURCES_DB_READY,
    CLOUDBASE_STORAGE_BUCKET: process.env.CLOUDBASE_STORAGE_BUCKET,
    CLOUDBASE_COMMUNITY_STORAGE_BUCKET: process.env.CLOUDBASE_COMMUNITY_STORAGE_BUCKET,
    CLOUDBASE_APIKEY: process.env.CLOUDBASE_APIKEY,
    NEXT_PUBLIC_CLOUDBASE_ENV_ID: process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID,
    COMMUNITY_MEDIA_STORAGE_MODE: process.env.COMMUNITY_MEDIA_STORAGE_MODE,
    COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK: process.env.COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK,
  };
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cs-k03-fallback-"));
  const store = new InMemoryMemberCStore();
  setTestMemberCStore(store);
  setTestCommunityMediaStorage(null);
  setTestAuthResolver(async () => ({ uid: "user-a", email: "usera@example.com", email_verified: true }));
  setTestAdminCookieResolver(async () => null);

  try {
    // 1. Missing RESOURCES_DB_READY / CLOUDBASE_COMMUNITY_STORAGE_BUCKET -> fail closed 503 across upload/get/delete
    process.env.RESOURCES_DB_READY = "true";
    process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = "test-env";
    process.env.CLOUDBASE_APIKEY = "test-key";
    process.env.CLOUDBASE_STORAGE_BUCKET = "colorsense-private";
    delete process.env.CLOUDBASE_COMMUNITY_STORAGE_BUCKET;
    delete process.env.COMMUNITY_MEDIA_STORAGE_MODE;
    process.env.COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK = "true";

    const adapterDefault = getCommunityMediaStorage();
    assert.equal(adapterDefault.storageMode, "external");

    const pngBuf = await createSamplePng();
    const uploadRes = await mediaUploadRoute.POST(buildUploadRequest(pngBuf));
    assert.equal(uploadRes.status, 503);
    assert.equal((await uploadRes.json()).error, "MEDIA_STORAGE_UNAVAILABLE");

    delete process.env.RESOURCES_DB_READY;
    delete process.env.CLOUDBASE_STORAGE_BUCKET;

    const randomId = randomUUID();
    const getRes = await mediaItemRoute.GET(new Request(`http://localhost:3000/api/community/media/${randomId}`), {
      params: { id: randomId },
    });
    assert.equal(getRes.status, 503);
    assert.equal((await getRes.json()).error, "MEDIA_STORAGE_UNAVAILABLE");

    const delRes = await mediaItemRoute.DELETE(new Request(`http://localhost:3000/api/community/media/${randomId}`, { method: "DELETE" }), {
      params: { id: randomId },
    });
    assert.equal(delRes.status, 503);
    assert.equal((await delRes.json()).error, "MEDIA_STORAGE_UNAVAILABLE");

    // 2. Production ignores COMMUNITY_MEDIA_STORAGE_MODE=local_dev_only
    (process.env as Record<string, string>).NODE_ENV = "production";
    process.env.COMMUNITY_MEDIA_STORAGE_MODE = "local_dev_only";
    assert.equal(getCommunityMediaStorage().storageMode, "external");

    // 3. Non-production with COMMUNITY_MEDIA_STORAGE_MODE=local_dev_only returns local_dev_only
    (process.env as Record<string, string>).NODE_ENV = "test";
    assert.equal(getCommunityMediaStorage().storageMode, "local_dev_only");

    // 4. Legacy local read fallback works ONLY when K03 is healthy & returns NOT_FOUND
    delete process.env.COMMUNITY_MEDIA_STORAGE_MODE;
    const legacyLocal = new LocalDevCommunityMediaStorageAdapter(tempRoot);
    const sanitized = await validateAndSanitizeImageBuffer(pngBuf, "image/png");
    const legacyId = randomUUID();
    await legacyLocal.putObject({ assetId: legacyId, ownerUid: "user-a", payload: sanitized });

    const repo = new InMemoryResourceRepository();
    const objects = new InMemoryPrivateObjectStore();
    const k03WithFallback = new K03CommunityMediaStorageAdapter({
      service: createCommunityResourceService(new PersistentStorageAdapter(repo, objects)),
      legacyLocalAdapter: legacyLocal,
    });

    process.env.COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK = "false";
    assert.equal(await k03WithFallback.getMetadata(legacyId), null);
    assert.equal(await k03WithFallback.getObject(legacyId), null);

    process.env.COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK = "true";
    const fallbackMeta = await k03WithFallback.getMetadata(legacyId);
    assert.ok(fallbackMeta);
    assert.equal(fallbackMeta.storageMode, "local_dev_only");
    const fallbackObj = await k03WithFallback.getObject(legacyId);
    assert.ok(fallbackObj);
    assert.equal(fallbackObj.buffer.length, sanitized.sizeBytes);
    // deleteObject never falls back to local disk
    assert.equal(await k03WithFallback.deleteObject(legacyId), false);
    assert.ok(await legacyLocal.getMetadata(legacyId));
  } finally {
    setTestAuthResolver(null);
    setTestAdminCookieResolver(null);
    setTestMemberCStore(null);
    setTestCommunityMediaStorage(null);
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) {
        delete (process.env as Record<string, string | undefined>)[k];
      } else {
        (process.env as Record<string, string | undefined>)[k] = v;
      }
    }
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test("POST and PATCH posts validate community media ownership and existence", async () => {
  const env = await setupK03IntegrationEnv();
  try {
    const pngBuf = await createSamplePng();

    // User A uploads image A
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const uploadA = await mediaUploadRoute.POST(buildUploadRequest(pngBuf));
    assert.equal(uploadA.status, 201);
    const assetA = (await uploadA.json()).asset as { id: string; url: string };

    // User B cannot attach User A's media on POST
    env.setActor({ uid: "user-b", email: "userb@example.com" });
    const stolenPostRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "盗图测试",
          content: "尝试引用他人图片",
          media: [{ url: assetA.url, alt: "图1", order: 0 }],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(stolenPostRes.status, 403);
    assert.equal((await stolenPostRes.json()).error, "MEDIA_OWNERSHIP_FORBIDDEN");

    // User B cannot attach nonexistent media UUID on POST
    const missingId = randomUUID();
    const missingPostRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "不存在的图片",
          media: [{ url: `/api/community/media/${missingId}`, alt: "图1", order: 0 }],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(missingPostRes.status, 400);
    assert.equal((await missingPostRes.json()).error, "MEDIA_NOT_FOUND");

    // User B cannot attach malformed /api/community/media/bad on POST
    const badIdPostRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "畸形图片 ID",
          media: [{ url: "/api/community/media/bad", alt: "图1", order: 0 }],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(badIdPostRes.status, 400);
    assert.equal((await badIdPostRes.json()).error, "INVALID_MEDIA_ID");

    // User B creates own text post, then tries to PATCH with User A's media -> 403
    const createBRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "B的原帖",
          content: "纯文本",
          media: [],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(createBRes.status, 201);
    const postBId = (await createBRes.json()).id as string;

    const stolenPatchRes = await postItemRoute.PATCH(
      new Request(`http://localhost:3000/api/community/posts/${postBId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          media: [{ url: assetA.url, alt: "盗用", order: 0 }],
        }),
      }),
      { params: { id: postBId } },
    );
    assert.equal(stolenPatchRes.status, 403);
    assert.equal((await stolenPatchRes.json()).error, "MEDIA_OWNERSHIP_FORBIDDEN");
  } finally {
    await env.cleanup();
  }
});

test("DELETE /api/community/media/[id] enforces auth, ownership, post reference, and governance retention before tombstone deletion", async () => {
  const env = await setupK03IntegrationEnv();
  try {
    const pngBuf = await createSamplePng();

    // User A uploads 2 images
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const upload1 = await mediaUploadRoute.POST(buildUploadRequest(pngBuf));
    const asset1 = (await upload1.json()).asset as { id: string; url: string };
    const upload2 = await mediaUploadRoute.POST(buildUploadRequest(pngBuf));
    const asset2 = (await upload2.json()).asset as { id: string; url: string };

    // 1. Guest rejected (401)
    env.setActor(null, null);
    const guestDel = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(guestDel.status, 401);
    assert.equal((await guestDel.json()).error, "UNAUTHORIZED");

    // 2. Admin-only cookie rejected (401 USER_SESSION_REQUIRED)
    env.setActor(null, env.adminCookie);
    const adminDel = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(adminDel.status, 401);
    assert.equal((await adminDel.json()).error, "USER_SESSION_REQUIRED");

    // 3. Non-owner rejected (403)
    env.setActor({ uid: "user-b", email: "userb@example.com" });
    const otherDel = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(otherDel.status, 403);
    assert.equal((await otherDel.json()).error, "MEDIA_FORBIDDEN");

    // 4. Attach asset1 & asset2 to a post -> deletion blocked with 409 MEDIA_IN_USE
    env.setActor({ uid: "user-a", email: "usera@example.com" });
    const postRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "双图穿搭",
          content: "测试图片删除约束",
          media: [
            { url: asset1.url, alt: "图1", order: 0 },
            { url: asset2.url, alt: "图2", order: 1 },
          ],
          userConfirmed: true,
        }),
      }),
    );
    assert.equal(postRes.status, 201);
    const postId = (await postRes.json()).id as string;

    const inUseDel = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset2.id}`, { method: "DELETE" }),
      { params: { id: asset2.id } },
    );
    assert.equal(inUseDel.status, 409);
    assert.equal((await inUseDel.json()).error, "MEDIA_IN_USE");

    // 5. PATCH post to remove asset2 -> asset2 can now be deleted with tombstone retained
    const patchRes = await postItemRoute.PATCH(
      new Request(`http://localhost:3000/api/community/posts/${postId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          media: [{ url: asset1.url, alt: "图1", order: 0 }],
        }),
      }),
      { params: { id: postId } },
    );
    assert.equal(patchRes.status, 200);

    const delAsset2Res = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset2.id}`, { method: "DELETE" }),
      { params: { id: asset2.id } },
    );
    assert.equal(delAsset2Res.status, 200);
    const delAsset2Json = await delAsset2Res.json();
    assert.equal(delAsset2Json.deleted, true);
    assert.equal(delAsset2Json.storageMode, "external");
    assert.equal(delAsset2Json.tombstoneRetained, true);
    assert.equal((await env.repo.find(asset2.id))?.state, "deleted");

    // 6. Soft-delete post with an open report -> blocked with 409 MEDIA_RETENTION_REQUIRED
    const report = await env.store.createReport({
      reporterUid: "user-b",
      targetType: "post",
      targetId: postId,
      reason: "待核查",
      detail: "需保留证据",
      status: "open",
      resolvedBy: null,
      resolvedAt: null,
      resolutionNote: null,
    });
    const delPostRes = await postItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/posts/${postId}`, { method: "DELETE" }),
      { params: { id: postId } },
    );
    assert.equal(delPostRes.status, 200);

    const retentionRes = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(retentionRes.status, 409);
    assert.equal((await retentionRes.json()).error, "MEDIA_RETENTION_REQUIRED");

    // Resolve report, add open appeal -> still 409 MEDIA_RETENTION_REQUIRED
    await env.store.updateReport(report.id, { status: "dismissed", resolvedBy: "admin:csadmin", resolvedAt: new Date().toISOString() });
    const appeal = await env.store.createAppeal({
      postId,
      authorUid: "user-a",
      reason: "申请核验留存",
      status: "open",
      resolvedBy: null,
      resolvedAt: null,
      resolutionNote: null,
    });
    const appealRetentionRes = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(appealRetentionRes.status, 409);
    assert.equal((await appealRetentionRes.json()).error, "MEDIA_RETENTION_REQUIRED");

    // Resolve appeal -> asset1 can now be deleted cleanly
    await env.store.updateAppeal(appeal.id, { status: "rejected", resolvedBy: "admin:csadmin", resolvedAt: new Date().toISOString() });
    const delAsset1Res = await mediaItemRoute.DELETE(
      new Request(`http://localhost:3000/api/community/media/${asset1.id}`, { method: "DELETE" }),
      { params: { id: asset1.id } },
    );
    assert.equal(delAsset1Res.status, 200);
    assert.equal((await env.repo.find(asset1.id))?.state, "deleted");
  } finally {
    await env.cleanup();
  }
});

test("POST /api/community/posts returns 201 for first idempotent submit even with PostgREST +00:00 timestamps and 200 on replay", async () => {
  const store = new InMemoryMemberCStore();
  // Simulate PostgREST returning microsecond `+00:00` timestamps instead of JS `.toISOString()` `Z`
  const origCreatePost = store.createPost.bind(store);
  store.createPost = async (input) => {
    const created: CommunityPostRecord = await origCreatePost(input);
    const toPostgrestTz = (iso: string) => iso.replace("Z", "000+00:00");
    return {
      ...created,
      createdAt: toPostgrestTz(created.createdAt),
      updatedAt: toPostgrestTz(created.updatedAt),
      userConfirmedAt: created.userConfirmedAt ? toPostgrestTz(created.userConfirmedAt) : null,
    };
  };

  setTestMemberCStore(store);
  setTestAuthResolver(async () => ({ uid: "user-a", email: "usera@example.com", email_verified: true }));
  setTestAdminCookieResolver(async () => null);
  await store.upsertUser("user-a", {
    email: "usera@example.com",
    nickname: "作者A",
    role: "user",
    onboardingCompleted: true,
  });

  try {
    const idempotencyKey = `idem-${randomUUID()}`;
    const payload = {
      title: "幂等状态码测试",
      content: "验证 PostgREST +00:00 时间格式下首次提交返回 201",
      media: [],
      userConfirmed: true,
      idempotencyKey,
    };

    const firstRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
    assert.equal(firstRes.status, 201);
    const firstJson = await firstRes.json();
    assert.equal(firstJson.deduplicated, false);

    const replayRes = await postsRoute.POST(
      new Request("http://localhost:3000/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
    assert.equal(replayRes.status, 200);
    const replayJson = await replayRes.json();
    assert.equal(replayJson.deduplicated, true);
    assert.equal(replayJson.id, firstJson.id);

    // Safe ApiError mapping in errorResponsePayload
    const safeErr = errorResponsePayload(new ApiError("UPSTREAM_ERROR"));
    assert.equal(safeErr.status, 502);
    assert.equal(safeErr.body.error, "UPSTREAM_ERROR");
  } finally {
    setTestAuthResolver(null);
    setTestAdminCookieResolver(null);
    setTestMemberCStore(null);
  }
});

test("CloudBaseObjectStore enforces per-operation timeouts, UPSTREAM_TIMEOUT mapping, no blind retries, and sanitized logs", async () => {
  assert.deepEqual(CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS, {
    bucketCheck: 15_000,
    put: 120_000,
    read: 30_000,
    remove: 15_000,
    sign: 15_000,
  });

  const secretApiKey = "super-secret-cloudbase-key-do-not-log";
  const bucketId = "colorsense-private";
  const assetId = randomUUID();
  const key = `d-resources/${assetId}/v1.png`;

  const capturedLogs: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  console.info = (...args: unknown[]) => capturedLogs.push(args.map(String).join(" "));
  console.warn = (...args: unknown[]) => capturedLogs.push(args.map(String).join(" "));

  try {
    // 1. Put timeout -> UPSTREAM_TIMEOUT, single attempt (no retry), x-upsert: false, redirect: error, cache: no-store
    const putCalls: Array<{ url: string; method: string; init: RequestInit | undefined }> = [];
    const putTimeoutStore = new CloudBaseObjectStore(
      { envId: "test-env", apiKey: secretApiKey, bucketId },
      (async (url: string | URL | Request, init?: RequestInit) => {
        const urlStr = String(url);
        const method = init?.method ?? "GET";
        putCalls.push({ url: urlStr, method, init });
        if (urlStr.includes("/bucket/")) {
          return new Response(JSON.stringify({ id: bucketId, public: false }), { status: 200 });
        }
        assert.equal(init?.redirect, "error");
        assert.equal(init?.cache, "no-store");
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("x-upsert"), "false");
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "TimeoutError";
            reject(err);
          });
        });
      }) as typeof fetch,
      { bucketCheck: 200, put: 25, read: 25, remove: 25, sign: 25 },
    );

    assert.deepEqual(putTimeoutStore.timeouts, {
      bucketCheck: 200,
      put: 25,
      read: 25,
      remove: 25,
      sign: 25,
    });

    await assert.rejects(
      () => putTimeoutStore.put(key, new Uint8Array([1, 2, 3]), "image/png"),
      (err: unknown) => err instanceof ApiError && err.code === "UPSTREAM_TIMEOUT",
    );
    assert.equal(putCalls.length, 2, "put must perform 1 bucket check + 1 upload attempt with zero retries");

    // 2. Read stream hang -> UPSTREAM_TIMEOUT covering stream read completion, zero retries
    let readAttempts = 0;
    const readTimeoutStore = new CloudBaseObjectStore(
      { envId: "test-env", apiKey: secretApiKey, bucketId },
      (async (url: string | URL | Request) => {
        const urlStr = String(url);
        if (urlStr.includes("/bucket/")) {
          return new Response(JSON.stringify({ id: bucketId, public: false }), { status: 200 });
        }
        readAttempts += 1;
        const hangingStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([137, 80, 78, 71]));
            // Intentionally never close or enqueue again to trigger read timeout during stream reading
          },
        });
        return new Response(hangingStream, { status: 200 });
      }) as typeof fetch,
      { bucketCheck: 200, put: 25, read: 30, remove: 25, sign: 25 },
    );

    await assert.rejects(
      () => readTimeoutStore.read(key),
      (err: unknown) => err instanceof ApiError && err.code === "UPSTREAM_TIMEOUT",
    );
    assert.equal(readAttempts, 1, "read must not blindly retry on stream timeout");

    // 3. Remove & sign timeouts -> UPSTREAM_TIMEOUT, zero retries; sign logs must not leak signed token
    let removeAttempts = 0;
    let signAttempts = 0;
    const opsStore = new CloudBaseObjectStore(
      { envId: "test-env", apiKey: secretApiKey, bucketId },
      (async (url: string | URL | Request, init?: RequestInit) => {
        const urlStr = String(url);
        if (urlStr.includes("/bucket/")) {
          return new Response(JSON.stringify({ id: bucketId, public: false }), { status: 200 });
        }
        if (init?.method === "DELETE") {
          removeAttempts += 1;
        } else if (urlStr.includes("/object/sign/")) {
          signAttempts += 1;
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "TimeoutError";
            reject(err);
          });
        });
      }) as typeof fetch,
      { bucketCheck: 200, put: 25, read: 25, remove: 20, sign: 20 },
    );

    await assert.rejects(
      () => opsStore.remove(key),
      (err: unknown) => err instanceof ApiError && err.code === "UPSTREAM_TIMEOUT",
    );
    assert.equal(removeAttempts, 1);

    await assert.rejects(
      () => opsStore.sign(key, 60),
      (err: unknown) => err instanceof ApiError && err.code === "UPSTREAM_TIMEOUT",
    );
    assert.equal(signAttempts, 1);

    // 4. Verify all emitted logs are valid JSON and never contain secrets
    const storageLogs = capturedLogs.filter((line) => line.includes("cloudbase.storage"));
    assert.ok(storageLogs.length >= 4);
    for (const line of storageLogs) {
      assert.equal(line.includes(secretApiKey), false, "logs must never contain API key");
      assert.equal(line.includes("Bearer"), false, "logs must never contain Authorization header");
      const parsed = JSON.parse(line) as Record<string, unknown>;
      assert.equal(parsed.assetId, assetId);
      assert.equal(parsed.errorCode, "UPSTREAM_TIMEOUT");
    }
  } finally {
    console.info = origInfo;
    console.warn = origWarn;
  }
});

test("Multi-bucket isolation routes new community_image to colorsense-community (posts/{id}/v1.{ext}) while preserving legacy colorsense-private reads, signs, deletes, and A/B/D isolation", async () => {
  const repo = new InMemoryResourceRepository();
  const objects = new InMemoryPrivateObjectStore("colorsense-private");
  const persistent = new PersistentStorageAdapter(repo, objects, {
    communityBucketId: "colorsense-community",
    allowedReadBucketIds: ["colorsense-community", "colorsense-private"],
  });
  const communityService = createCommunityResourceService(persistent);
  const k03Adapter = new K03CommunityMediaStorageAdapter({ service: communityService });

  const pngBuf = await createSamplePng(40, 120, 210);
  const sanitized = await validateAndSanitizeImageBuffer(pngBuf, "image/png");

  // 1. New community_image upload -> colorsense-community + posts/{assetId}/v1.png
  const newCommunityId = randomUUID();
  const putMeta = await k03Adapter.putObject({
    assetId: newCommunityId,
    ownerUid: "user-a",
    payload: sanitized,
  });
  assert.equal(putMeta.id, newCommunityId);
  const newRow = await repo.find(newCommunityId);
  assert.ok(newRow);
  assert.equal(newRow.bucketId, "colorsense-community");
  assert.equal(newRow.storageKey, `posts/${newCommunityId}/v1.png`);
  assert.equal(objects.bucket("colorsense-community").has(`posts/${newCommunityId}/v1.png`), true);
  assert.equal(objects.bucket("colorsense-private").has(`posts/${newCommunityId}/v1.png`), false);

  // 2. Non-community resource (outfit_cover) stays on colorsense-private + d-resources/{id}/v1.png
  const dPut = await persistent.put(
    { kind: "outfit_cover", mediaType: "image/png", bytes: new Uint8Array(sanitized.buffer) },
    { user: { uid: "user-a" }, purpose: "view" },
  );
  const dRow = await repo.find(dPut.resource.resourceId);
  assert.ok(dRow);
  assert.equal(dRow.bucketId, "colorsense-private");
  assert.equal(dRow.storageKey, `d-resources/${dPut.resource.resourceId}/v1.png`);
  assert.equal(objects.bucket("colorsense-private").has(dRow.storageKey), true);
  assert.equal(objects.bucket("colorsense-community").has(dRow.storageKey), false);

  // 3. Historical community_image in colorsense-private (d-resources/{id}/v1.png) can still be read, signed, and deleted
  const legacyId = randomUUID();
  const legacyBytes = new Uint8Array(sanitized.buffer);
  const { createHash } = await import("node:crypto");
  const legacyChecksum = createHash("sha256").update(legacyBytes).digest("hex");
  const legacyKey = `d-resources/${legacyId}/v1.png`;
  const now = new Date().toISOString();
  await repo.insert({
    resourceId: legacyId,
    ownerUserId: "user-a",
    ownerUid: "user-a",
    kind: "community_image",
    storageKey: legacyKey,
    bucketId: "colorsense-private",
    mediaType: "image/png",
    mimeType: "image/png",
    sizeBytes: legacyBytes.length,
    width: sanitized.width,
    height: sanitized.height,
    checksum: legacyChecksum,
    access: "private",
    version: 1,
    status: "active",
    state: "ready",
    createdAt: now,
    updatedAt: now,
  });
  await objects.put(legacyKey, legacyBytes, "image/png", "colorsense-private");

  const legacyMeta = await k03Adapter.getMetadata(legacyId);
  assert.ok(legacyMeta);
  const legacyLoaded = await k03Adapter.getObject(legacyId);
  assert.ok(legacyLoaded);
  assert.equal(legacyLoaded.buffer.length, legacyBytes.length);
  const legacySigned = await persistent.createSignedUrl(
    { resourceId: legacyId, version: 1 },
    { user: { uid: "user-a" }, purpose: "view" },
    60,
  );
  assert.ok(legacySigned.url.includes(`/colorsense-private/${legacyKey}`));

  const newSigned = await persistent.createSignedUrl(
    { resourceId: newCommunityId, version: 1 },
    { user: { uid: "user-a" }, purpose: "view" },
    60,
  );
  assert.ok(newSigned.url.includes(`/colorsense-community/posts/${newCommunityId}/v1.png`));

  // Delete both and verify objects removed from respective buckets while tombstones remain
  assert.equal(await k03Adapter.deleteObject(legacyId), true);
  assert.equal(objects.bucket("colorsense-private").has(legacyKey), false);
  assert.equal((await k03Adapter.getMetadata(legacyId, { includeInactive: true }))?.resourceStatus, "deleted");

  assert.equal(await k03Adapter.deleteObject(newCommunityId), true);
  assert.equal(objects.bucket("colorsense-community").has(`posts/${newCommunityId}/v1.png`), false);
  assert.equal((await k03Adapter.getMetadata(newCommunityId, { includeInactive: true }))?.resourceStatus, "deleted");
});

test("CloudBaseObjectStore routes optional bucketId overrides, supports posts/{id}/v{ver}.{ext}, and rejects inaccessible or public target buckets", async () => {
  const communityId = randomUUID();
  const communityKey = `posts/${communityId}/v1.png`;
  const calls: string[] = [];

  const store = new CloudBaseObjectStore(
    { envId: "test-env", apiKey: "test-key", bucketId: "colorsense-private" },
    (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      calls.push(`${init?.method ?? "GET"} ${urlStr}`);
      if (urlStr.endsWith("/bucket/colorsense-community")) {
        return new Response(JSON.stringify({ id: "colorsense-community", public: false }), { status: 200 });
      }
      if (urlStr.endsWith("/bucket/missing-bucket")) {
        return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
      }
      if (urlStr.endsWith("/bucket/public-bucket")) {
        return new Response(JSON.stringify({ id: "public-bucket", public: true }), { status: 200 });
      }
      if (init?.method === "POST" && urlStr.includes("/object/colorsense-community/")) {
        return new Response(
          JSON.stringify({ Id: "obj-1", Key: `colorsense-community/${communityKey}` }),
          { status: 200 },
        );
      }
      if (init?.method === "POST" && urlStr.includes("/object/sign/colorsense-community/")) {
        return new Response(
          JSON.stringify({ signedURL: `/object/sign/colorsense-community/${communityKey}?token=abc` }),
          { status: 200 },
        );
      }
      if (init?.method === "DELETE") {
        return new Response(null, { status: 200 });
      }
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as typeof fetch,
  );

  await store.put(communityKey, new Uint8Array([1, 2, 3]), "image/png", "colorsense-community");
  const readBack = await store.read(communityKey, "colorsense-community");
  assert.deepEqual(Array.from(readBack), [1, 2, 3]);
  const signed = await store.sign(communityKey, 60, "colorsense-community");
  assert.ok(signed.includes(`/v1/storages/object/sign/colorsense-community/${communityKey}?token=abc`));
  await store.remove(communityKey, "colorsense-community");

  assert.ok(calls.some((c) => c.includes("/bucket/colorsense-community")));
  assert.ok(calls.some((c) => c.includes(`/object/colorsense-community/${communityKey}`)));

  await assert.rejects(
    () => store.put(communityKey, new Uint8Array([1, 2, 3]), "image/png", "missing-bucket"),
    (err: unknown) => err instanceof ApiError && err.code === "RESOURCE_UNAVAILABLE",
  );
  await assert.rejects(
    () => store.put(communityKey, new Uint8Array([1, 2, 3]), "image/png", "public-bucket"),
    (err: unknown) => err instanceof ApiError && err.code === "RESOURCE_UNAVAILABLE",
  );
});

test("PersistentStorageAdapter enforces DB-aligned bucket_id and storage_key rules at application layer", async () => {
  const pngBuf = await createSamplePng(90, 140, 220);
  const sanitized = await validateAndSanitizeImageBuffer(pngBuf, "image/png");
  const bytes = new Uint8Array(sanitized.buffer);
  const { createHash } = await import("node:crypto");
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const now = new Date().toISOString();

  // 1. Non-community_image (outfit_cover) rejected on colorsense-community with zero DB/object writes
  const repoA = new InMemoryResourceRepository();
  const communityObjects = new InMemoryPrivateObjectStore("colorsense-community");
  const communityOnlyAdapter = new PersistentStorageAdapter(repoA, communityObjects, {
    communityBucketId: "colorsense-community",
    allowedReadBucketIds: ["colorsense-community", "colorsense-private"],
  });
  await assert.rejects(
    () =>
      communityOnlyAdapter.put(
        { kind: "outfit_cover", mediaType: "image/png", bytes },
        { user: { uid: "user-a" }, purpose: "view" },
      ),
    (err: unknown) => err instanceof ApiError && err.code === "FORBIDDEN",
  );
  assert.equal(repoA.rows.size, 0);
  assert.equal(communityObjects.bucket("colorsense-community").size, 0);

  // 2. New community_image rejected on colorsense-private-only adapter (without communityBucketId)
  const repoB = new InMemoryResourceRepository();
  const privateObjects = new InMemoryPrivateObjectStore("colorsense-private");
  const privateOnlyAdapter = new PersistentStorageAdapter(repoB, privateObjects);
  await assert.rejects(
    () =>
      privateOnlyAdapter.put(
        { kind: "community_image", mediaType: "image/png", bytes },
        { user: { uid: "user-a" }, purpose: "view" },
      ),
    (err: unknown) => err instanceof ApiError && err.code === "FORBIDDEN",
  );
  assert.equal(repoB.rows.size, 0);
  assert.equal(privateObjects.bucket("colorsense-private").size, 0);

  // 3. Corrupted cross-paired DB rows (community + d-resources/... or private + posts/...) fail find() with RESOURCE_UNAVAILABLE
  const badCommunityRowId = randomUUID();
  await repoA.insert({
    resourceId: badCommunityRowId,
    ownerUserId: "user-a",
    ownerUid: "user-a",
    kind: "community_image",
    bucketId: "colorsense-community",
    storageKey: `d-resources/${badCommunityRowId}/v1.png`,
    mediaType: "image/png",
    mimeType: "image/png",
    sizeBytes: bytes.length,
    width: sanitized.width,
    height: sanitized.height,
    checksum,
    access: "private",
    version: 1,
    status: "active",
    state: "ready",
    createdAt: now,
    updatedAt: now,
  });
  await assert.rejects(
    () => communityOnlyAdapter.inspectCommunity(badCommunityRowId),
    (err: unknown) => err instanceof ApiError && err.code === "RESOURCE_UNAVAILABLE",
  );

  const badPrivateRowId = randomUUID();
  await repoA.insert({
    resourceId: badPrivateRowId,
    ownerUserId: "user-a",
    ownerUid: "user-a",
    kind: "community_image",
    bucketId: "colorsense-private",
    storageKey: `posts/${badPrivateRowId}/v1.png`,
    mediaType: "image/png",
    mimeType: "image/png",
    sizeBytes: bytes.length,
    width: sanitized.width,
    height: sanitized.height,
    checksum,
    access: "private",
    version: 1,
    status: "active",
    state: "ready",
    createdAt: now,
    updatedAt: now,
  });
  await assert.rejects(
    () => communityOnlyAdapter.inspectCommunity(badPrivateRowId),
    (err: unknown) => err instanceof ApiError && err.code === "RESOURCE_UNAVAILABLE",
  );
});
