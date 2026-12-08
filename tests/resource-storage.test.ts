import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { ApiError } from "../src/lib/shared/api-types.ts";
import { ResourceMetadataSchema, type StorageAdapter, type StorageWriteInput } from "../src/lib/shared/resources.ts";
import { MockStorageAdapter } from "../src/lib/shared/mock-storage.ts";
import { PersistentStorageAdapter } from "../src/lib/server/resources/storage.ts";
import { CloudBaseObjectStore } from "../src/lib/server/resources/cloudbase.ts";
import { createResourceService, createCommunityResourceService } from "../src/lib/server/resources/index.ts";
import { resourceRepository } from "../src/lib/server/resources/repository.ts";
import { communityStorageKey, storageKey, type StoredResource, type ResourceRepository, type PrivateObjectStore } from "../src/lib/server/resources/types.ts";
import { exampleMemberCAdapter } from "../examples/resources/member-c.ts";
import { checkCompositionReadiness, COMPOSITION_COLUMNS } from "../src/lib/server/compositions/readiness.ts";

// 所有云端/PG响应均为可控替身。真实驱动协议通过fake fetch验证，不连接CloudBase。
const png = await sharp({ create: { width: 8, height: 10, channels: 4, background: "#aaccee" } }).png().toBuffer();
const owner = { uid: "offline-owner" }, other = { uid: "offline-other" };
const context = { user: owner, purpose: "view" as const };
const input = (): StorageWriteInput => ({ kind: "outfit_cover", mediaType: "image/png", bytes: new Uint8Array(png) });
const isCode = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
function fixture(bucketId = "offline-private") {
    const rows = new Map<string, StoredResource>(), objects = new Map<string, Uint8Array>();
    const calls = { put: 0, read: 0, remove: 0, sign: 0 };
    const repo: ResourceRepository = {
        find: async id => rows.has(id) ? structuredClone(rows.get(id)!) : null,
        insert: async row => { if (rows.has(row.resourceId)) throw new ApiError("CONFLICT"); rows.set(row.resourceId, structuredClone(row)); },
        transition: async (id, version, state, patch) => {
            const row = rows.get(id);
            if (!row || row.version !== version || row.state !== state) return null;
            const next = { ...row, ...patch, updatedAt: new Date().toISOString() }; rows.set(id, next); return structuredClone(next);
        },
    };
    const objectKey = (key: string, bucket?: string) => (bucket ?? cloud.bucketId) + "/" + key;
    const cloud: PrivateObjectStore = {
        bucketId,
        put: async (key, bytes, _mediaType, bucket) => { calls.put++; const k = objectKey(key, bucket); if (objects.has(k)) throw new ApiError("CONFLICT"); objects.set(k, bytes.slice()); },
        read: async (key, bucket) => { calls.read++; const bytes = objects.get(objectKey(key, bucket)); if (!bytes) throw new ApiError("NOT_FOUND"); return bytes.slice(); },
        remove: async (key, bucket) => { calls.remove++; objects.delete(objectKey(key, bucket)); },
        sign: async (key, _expiresIn, bucket) => { calls.sign++; return "https://offline.invalid/temporary/" + objectKey(key, bucket) + "?token=offline-fixture"; },
    };
    const service = new PersistentStorageAdapter(repo, cloud);
    return { rows, objects, calls, repo, cloud, service };
}

test("K02 put persists bytes and exact D01 metadata, owner aliases and stable storage key across instances", async () => {
    const f = fixture(), write = await f.service.put(input(), context);
    assert.equal(write.mode, "real"); assert.equal(write.persisted, true);
    ResourceMetadataSchema.parse(write.resource);
    assert.equal("storageKey" in write.resource, false);
    const service = new PersistentStorageAdapter(f.repo, f.cloud);
    const metadata = await service.getMetadata(write.resource.resourceId, owner);
    assert.equal(metadata.ownerUid, owner.uid); assert.equal(metadata.ownerUserId, owner.uid);
    assert.equal(metadata.mimeType, "image/png"); assert.equal(metadata.sizeBytes, png.length);
    assert.equal(metadata.width, 8); assert.equal(metadata.height, 10);
    assert.equal(metadata.state, "ready"); assert.equal(metadata.access, "private");
    assert.equal(metadata.storageKey, storageKey(write.resource.resourceId, "image/png"));
    assert.deepEqual((await service.read(write.resource, context)).bytes, new Uint8Array(png));
    assert.equal(f.objects.size, 1); assert.equal(f.rows.size, 1);
});

test("K02 nonexistent, malformed id/version and cross-user metadata/read/delete are refused", async () => {
    const f = fixture(), write = await f.service.put(input(), context);
    await assert.rejects(() => f.service.getMetadata(randomUUID(), owner), isCode("NOT_FOUND"));
    await assert.rejects(() => f.service.read({ resourceId: "../private", version: 1 }, context), isCode("VALIDATION_ERROR"));
    await assert.rejects(() => f.service.read({ ...write.resource, version: 2 }, context), isCode("CONFLICT"));
    await assert.rejects(() => f.service.getMetadata(write.resource.resourceId, other), isCode("FORBIDDEN"));
    await assert.rejects(() => f.service.read(write.resource, { ...context, user: other, policy: () => true }), isCode("FORBIDDEN"));
    await assert.rejects(() => f.service.remove(write.resource, other), isCode("FORBIDDEN"));
    assert.equal(f.calls.read, 0); assert.equal(f.calls.remove, 0);
});

test("K02 authenticated context is canonical, invalid files cannot reach metadata or object writes", async () => {
    const f = fixture();
    await assert.rejects(() => f.service.put(input(), { ...context, user: null }), isCode("AUTH_REQUIRED"));
    for (const invalid of [{ ...input(), bytes: new Uint8Array() }, { ...input(), bytes: new Uint8Array([1, 2, 3]) },
        { ...input(), mediaType: "image/jpeg" as const }, { ...input(), bytes: new Uint8Array(8 * 1024 * 1024 + 1) }])
        await assert.rejects(() => f.service.put(invalid, context), isCode("VALIDATION_ERROR"));
    assert.equal(f.rows.size, 0); assert.equal(f.calls.put, 0);
    const result = await f.service.put({ ...input(), ownerUid: "forged" } as StorageWriteInput, context);
    assert.equal(result.resource.ownerUserId, owner.uid);
});

test("K02 public/authorized creation and publication purposes require explicit D01 domain policy", async () => {
    const f = fixture();
    await assert.rejects(() => f.service.put({ ...input(), access: "public" }, context), isCode("FORBIDDEN"));
    const asset = await f.service.put({ ...input(), access: "authorized" }, { ...context, policy: () => true });
    await assert.rejects(() => f.service.read(asset.resource, { ...context, user: other }), isCode("FORBIDDEN"));
    await f.service.read(asset.resource, { ...context, user: other, policy: () => true });
    await assert.rejects(() => f.service.read(asset.resource, { ...context, purpose: "community_publish" }), isCode("FORBIDDEN"));
});

test("K02 caller-supplied resource id replay is immutable and never overwrites another owner/content", async () => {
    const f = fixture(), id = randomUUID();
    const first = await f.service.putWithId(id, input(), context);
    const replay = await f.service.putWithId(id, input(), context);
    assert.equal(replay.resource.resourceId, first.resource.resourceId); assert.equal(f.calls.put, 1);
    await assert.rejects(() => f.service.putWithId(id, input(), { ...context, user: other }), isCode("FORBIDDEN"));
    await assert.rejects(() => f.service.putWithId(id, { ...input(), kind: "outfit_canvas" }, context), isCode("CONFLICT"));
    f.objects.clear();
    await assert.rejects(() => f.service.putWithId(id, input(), context), isCode("NOT_FOUND"));
});

test("K02 failed upload and unknown remote result stay non-readable and cleanup can remove the late object", async () => {
    const f = fixture();
    f.cloud.put = async (key, bytes, _mediaType, bucket) => { f.objects.set((bucket ?? f.cloud.bucketId) + "/" + key, bytes); throw new ApiError("UPSTREAM_TIMEOUT"); };
    await assert.rejects(() => f.service.put(input(), context), isCode("UPSTREAM_TIMEOUT"));
    const row = [...f.rows.values()][0]; assert.equal(row.state, "failed");
    await assert.rejects(() => f.service.read(row, context), isCode("RESOURCE_UNAVAILABLE"));
    await f.service.remove(row, owner);
    assert.equal(f.objects.size, 0); assert.equal(f.rows.get(row.resourceId)?.state, "deleted");
    // 迟到对象仍有tombstone键可追踪，重复清理不会假装资源重生。
    f.objects.set(row.bucketId + "/" + row.storageKey, new Uint8Array(png)); await f.service.remove(row, owner);
    assert.equal(f.objects.size, 0);
});

test("K02 metadata failures never report upload success; no object write before reservation", async () => {
    const first = fixture(); first.repo.insert = async () => { throw new ApiError("UPSTREAM_ERROR"); };
    await assert.rejects(() => first.service.put(input(), context), isCode("UPSTREAM_ERROR")); assert.equal(first.calls.put, 0);
    const second = fixture(), transition = second.repo.transition;
    second.repo.transition = async (...args) => { if (args[3].state === "ready") throw new ApiError("UPSTREAM_ERROR"); return transition(...args); };
    await assert.rejects(() => second.service.put(input(), context), isCode("UPSTREAM_ERROR"));
    const row = [...second.rows.values()][0]; assert.equal(row.state, "failed"); assert.equal(second.objects.size, 1);
    await second.service.remove(row, owner); assert.equal(second.objects.size, 0);
});

test("K02 deletion hides data first, failed physical cleanup retries, pending uploads cannot be deleted concurrently", async () => {
    const f = fixture(), write = await f.service.put(input(), context), remove = f.cloud.remove;
    f.cloud.remove = async () => { throw new ApiError("UPSTREAM_ERROR"); };
    await assert.rejects(() => f.service.remove(write.resource, owner), isCode("UPSTREAM_ERROR"));
    assert.equal(f.rows.get(write.resource.resourceId)?.state, "deleting");
    await assert.rejects(() => f.service.read(write.resource, context), isCode("RESOURCE_UNAVAILABLE"));
    f.cloud.remove = remove; await f.service.remove(write.resource, owner);
    assert.equal(f.rows.get(write.resource.resourceId)?.version, 2); assert.equal(f.objects.size, 0);
    const pending = fixture(), id = randomUUID();
    pending.repo.insert = async row => { pending.rows.set(row.resourceId, row); await assert.rejects(() => pending.service.remove(row, owner), isCode("CONFLICT")); };
    await pending.service.putWithId(id, input(), context);
});

test("K02 async policy/deletion race, corrupt metadata and corrupt object bytes cannot bypass permissions", async () => {
    const f = fixture(), write = await f.service.put({ ...input(), access: "authorized" }, { ...context, policy: () => true });
    await assert.rejects(() => f.service.read(write.resource, { ...context, user: other, policy: async () => { await f.service.remove(write.resource, owner); return true; } }), isCode("RESOURCE_UNAVAILABLE"));
    const g = fixture(), second = await g.service.put(input(), context), row = g.rows.get(second.resource.resourceId)!;
    row.storageKey = "other-private/key";
    await assert.rejects(() => g.service.read(second.resource, context), isCode("RESOURCE_UNAVAILABLE")); assert.equal(g.calls.read, 0);
    row.storageKey = storageKey(row.resourceId, row.mediaType); g.objects.set(row.bucketId + "/" + row.storageKey, new Uint8Array([9]));
    await assert.rejects(() => g.service.read(second.resource, context), isCode("RESOURCE_UNAVAILABLE"));
});

test("K02 stale reserved uploads can be cleaned without enabling reads or losing the tombstone", async () => {
    const f = fixture(), write = await f.service.put(input(), context), row = f.rows.get(write.resource.resourceId)!;
    row.state = "uploading"; row.updatedAt = new Date(Date.now() - 600000).toISOString();
    await assert.rejects(() => f.service.read(write.resource, context), isCode("RESOURCE_UNAVAILABLE"));
    await f.service.remove(write.resource, owner);
    assert.equal(f.objects.size, 0); assert.equal(f.rows.get(row.resourceId)?.state, "deleted");
});

test("K03 signed URL is authorized, short-lived and never stored in metadata", async () => {
    const f = fixture(), write = await f.service.put(input(), context), before = JSON.stringify([...f.rows.values()]);
    await assert.rejects(() => f.service.createSignedUrl(write.resource, { ...context, user: other }), isCode("FORBIDDEN"));
    await assert.rejects(() => f.service.createSignedUrl(write.resource, context, 301), isCode("VALIDATION_ERROR"));
    const result = await f.service.createSignedUrl(write.resource, context, 60);
    assert.ok(result.url.includes("?token=")); assert.ok(Date.parse(result.expiresAt) > Date.now());
    assert.equal(JSON.stringify([...f.rows.values()]), before); assert.doesNotMatch(before, /https?:|token=|signature/);
});

test("K02 existing Mock and real adapter preserve the same D01 consumer contract", async () => {
    const adapters: StorageAdapter[] = [new MockStorageAdapter(), fixture().service];
    for (const adapter of adapters) {
        const result = await adapter.put(input(), context); ResourceMetadataSchema.parse(result.resource);
        assert.equal(result.persisted, adapter.mode === "real");
        assert.deepEqual((await adapter.read(result.resource, context)).bytes, new Uint8Array(png));
        await adapter.remove(result.resource, owner);
        await assert.rejects(() => adapter.read(result.resource, context), isCode("RESOURCE_UNAVAILABLE"));
    }
});

test("K03 C server service preserves C asset id/owner and sample adapter type, never reads another resource domain", async () => {
    const f = fixture("colorsense-private");
    const communityStorage = new PersistentStorageAdapter(f.repo, f.cloud, {
        communityBucketId: "colorsense-community",
        allowedReadBucketIds: ["colorsense-community", "colorsense-private"],
    });
    const c = createCommunityResourceService(communityStorage), adapter = exampleMemberCAdapter(c), id = randomUUID();
    const meta = await adapter.putObject({ assetId: id, ownerUid: owner.uid, payload: { buffer: png, mimeType: "image/png", extension: ".png", width: 8, height: 10, sizeBytes: png.length } });
    assert.equal(meta.id, id); assert.equal(meta.ownerUid, owner.uid); assert.equal(meta.storageMode, "external");
    assert.equal(meta.lifecycleState, "ready"); assert.equal(meta.resourceStatus, "active");
    const expectedCommunityKey = communityStorageKey(id, "image/png", 1);
    assert.equal(expectedCommunityKey, `posts/${id}/v1.png`);
    assert.equal(f.rows.get(id)?.bucketId, "colorsense-community");
    assert.equal(f.rows.get(id)?.storageKey, expectedCommunityKey);
    assert.equal(f.objects.has("colorsense-community/" + expectedCommunityKey), true);
    const fetchedMeta = await adapter.getMetadata(id);
    assert.equal(fetchedMeta?.id, id);
    assert.equal(fetchedMeta?.ownerUid, owner.uid);
    assert.equal(fetchedMeta?.mimeType, "image/png");
    assert.equal(fetchedMeta?.extension, ".png");
    assert.equal(fetchedMeta?.lifecycleState, "ready");
    assert.equal(fetchedMeta?.resourceStatus, "active");
    assert.deepEqual((await adapter.getObject(id))?.buffer, png);
    assert.equal((await c.getMetadata(id)).ownerUid, owner.uid);
    const privateAsset = await f.service.put({ ...input(), kind: "outfit_cover" }, context);
    const expectedPrivateKey = storageKey(privateAsset.resource.resourceId, "image/png");
    assert.equal(expectedPrivateKey, `d-resources/${privateAsset.resource.resourceId}/v1.png`);
    assert.equal(f.rows.get(privateAsset.resource.resourceId)?.bucketId, "colorsense-private");
    assert.equal(f.rows.get(privateAsset.resource.resourceId)?.storageKey, expectedPrivateKey);
    assert.equal(f.objects.has("colorsense-private/" + expectedPrivateKey), true);
    await assert.rejects(() => c.read(privateAsset.resource.resourceId), isCode("FORBIDDEN"));
    assert.equal(await adapter.getMetadata(privateAsset.resource.resourceId), null);
    assert.equal(await adapter.getObject(privateAsset.resource.resourceId), null);
    assert.equal(await adapter.deleteObject(id), true);
    assert.equal(await adapter.getMetadata(id), null);
    const tombstoneMeta = await adapter.getMetadata(id, { includeInactive: true });
    assert.equal(tombstoneMeta?.id, id);
    assert.equal(tombstoneMeta?.lifecycleState, "deleted");
    assert.equal(tombstoneMeta?.resourceStatus, "deleted");
    assert.equal(await adapter.getObject(id), null);
});

test("K02 official HTTP driver uses private bucket and authenticated binary API, no upsert/secret exposure", async () => {
    const id = randomUUID(), key = storageKey(id, "image/png"), calls: { url: string; init: RequestInit | undefined }[] = [];
    const request: typeof fetch = async (url, init) => {
        calls.push({ url: String(url), init }); assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer offline-secret");
        assert.equal(init?.redirect, "error");
        const path = new URL(String(url)).pathname;
        if (path.includes("/bucket/")) return Response.json({ id: "offline-private", public: false });
        if (path.includes("/object/sign/")) return Response.json({ signedURL: "/object/sign/offline-private/" + key + "?token=offline-fixture" });
        if (init?.method === "POST") { assert.equal(new Headers(init.headers).get("x-upsert"), "false"); return Response.json({ Id: randomUUID(), Key: "offline-private/" + key }); }
        if (init?.method === "DELETE") return new Response(null, { status: 404 });
        return new Response(png);
    };
    const cloud = new CloudBaseObjectStore({ envId: "offline-env", apiKey: "offline-secret", bucketId: "offline-private" }, request);
    await cloud.put(key, new Uint8Array(png), "image/png"); assert.deepEqual(await cloud.read(key), new Uint8Array(png));
    await cloud.remove(key);
    const signed = await cloud.sign(key, 60);
    assert.equal(signed, "https://offline-env.api.tcloudbasegateway.com/v1/storages/object/sign/offline-private/" + key + "?token=offline-fixture");
    assert.doesNotMatch(JSON.stringify(cloud), /offline-secret/);
    assert.equal(calls.filter(c => c.url.includes("/bucket/")).length, 4);
});

test("K02 driver refuses public/missing buckets, redirects, invalid upload receipts and unsafe signed URLs", async () => {
    const key = storageKey(randomUUID(), "image/png"), config = { envId: "offline-env", apiKey: "offline-secret", bucketId: "offline-private" };
    let calls = 0;
    const publicBucket = new CloudBaseObjectStore(config, async () => { calls++; return Response.json({ id: config.bucketId, public: true }); });
    await assert.rejects(() => publicBucket.put(key, png, "image/png"), isCode("RESOURCE_UNAVAILABLE")); assert.equal(calls, 1);
    const missingBucket = new CloudBaseObjectStore(config, async () => new Response(null, { status: 404 }));
    await assert.rejects(() => missingBucket.read(key), isCode("RESOURCE_UNAVAILABLE"));
    const missingObject = new CloudBaseObjectStore(config, async url => String(url).includes("/bucket/")
        ? Response.json({ id: config.bucketId, public: false })
        : new Response(null, { status: 404 }));
    await assert.rejects(() => missingObject.read(key), isCode("NOT_FOUND"));
    const bucketRedirect = new CloudBaseObjectStore(config, async () => new Response(null, { status: 302 }));
    await assert.rejects(() => bucketRedirect.read(key), isCode("UPSTREAM_ERROR"));
    const objectRedirect = new CloudBaseObjectStore(config, async url => String(url).includes("/bucket/")
        ? Response.json({ id: config.bucketId, public: false })
        : new Response(null, { status: 302 }));
    await assert.rejects(() => objectRedirect.read(key), isCode("UPSTREAM_ERROR"));
    const wrongReceipt = new CloudBaseObjectStore(config, async url => String(url).includes("/bucket/") ? Response.json({ id: config.bucketId, public: false }) : Response.json({ Id: "id", Key: "wrong" }));
    await assert.rejects(() => wrongReceipt.put(key, png, "image/png"), isCode("UPSTREAM_ERROR"));
    const unsafe = new CloudBaseObjectStore(config, async url => String(url).includes("/bucket/") ? Response.json({ id: config.bucketId, public: false }) : Response.json({ fullSignedURL: "https://other.invalid/file?token=private" }));
    await assert.rejects(() => unsafe.sign(key, 60), isCode("UPSTREAM_ERROR"));
    const timeout = new CloudBaseObjectStore(config, async () => { throw new DOMException("secret not exposed", "TimeoutError"); });
    await assert.rejects(() => timeout.read(key), isCode("UPSTREAM_TIMEOUT"));
});

test("K02 metadata repository uses shared PostgREST, reserved schema matches SQL and does not persist URLs", async () => {
    const f = fixture(), write = await f.service.put(input(), context), row = await f.service.getMetadata(write.resource.resourceId, owner);
    const names = ["NEXT_PUBLIC_CLOUDBASE_ENV_ID", "CLOUDBASE_APIKEY"] as const, before = names.map(n => process.env[n]), originalFetch = globalThis.fetch;
    const wire = { id: row.resourceId, owner_uid: row.ownerUid, kind: row.kind, bucket_id: row.bucketId, storage_key: row.storageKey,
        mime_type: row.mimeType, size_bytes: String(row.sizeBytes), width: row.width, height: row.height, checksum_sha256: row.checksum,
        access: row.access, version: row.version, status: row.status, state: row.state, created_at: row.createdAt.replace("Z", "+00:00"), updated_at: row.updatedAt };
    process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = "offline-env"; process.env.CLOUDBASE_APIKEY = "offline-secret";
    const calls: URL[] = [];
    globalThis.fetch = async (url, init) => {
        calls.push(new URL(String(url))); const body = init?.body ? JSON.parse(init.body as string) : undefined;
        if (init?.method === "POST") { assert.equal(body[0].owner_uid, owner.uid); assert.equal(body[0].storage_key, row.storageKey); assert.doesNotMatch(init.body as string, /signedURL|token=|https?:/); }
        return Response.json([{ ...wire, ...(init?.method === "PATCH" ? body : {}) }]);
    };
    try {
        await resourceRepository.insert(row);
        assert.equal((await resourceRepository.find(row.resourceId))?.createdAt, row.createdAt);
        await resourceRepository.transition(row.resourceId, 1, "ready", { state: "deleting", status: "deleted", version: 2 });
        assert.equal(calls[1].searchParams.get("id"), "eq." + row.resourceId);
        assert.equal(calls[2].searchParams.get("state"), "eq.ready"); assert.equal(calls[2].searchParams.get("version"), "eq.1");
        assert.ok(calls.every(url => url.pathname.endsWith("/cs_resources")));
    } finally { globalThis.fetch = originalFetch; names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; }); }
});

test("K02 production factory fails closed without confirmed config and never falls back to disk/Mock", () => {
    const before = process.env.RESOURCES_DB_READY; delete process.env.RESOURCES_DB_READY;
    try { assert.throws(createResourceService, isCode("RESOURCE_UNAVAILABLE")); }
    finally { if (before !== undefined) process.env.RESOURCES_DB_READY = before; }
});

test("D04 readiness has no DB call while disabled/missing config, probes only authenticated owner's fields", async () => {
    let calls = 0;
    const probe = async (uid: string) => { calls++; assert.equal(uid, owner.uid); };
    assert.equal((await checkCompositionReadiness(owner.uid, { enabled: false, configured: true, probe })).databaseState, "disabled");
    assert.equal((await checkCompositionReadiness(owner.uid, { enabled: true, configured: false, probe })).databaseState, "missing_config");
    assert.equal(calls, 0);
    assert.equal((await checkCompositionReadiness(owner.uid, { enabled: true, configured: true, probe })).databaseReady, true);
    assert.equal(calls, 1);
    const unavailable = await checkCompositionReadiness(owner.uid, { enabled: true, configured: true, probe: async () => { throw Error("private error"); } });
    assert.equal(unavailable.databaseReady, false); assert.doesNotMatch(JSON.stringify(unavailable), /private error/);
    for (const field of COMPOSITION_COLUMNS.split(",")) assert.ok(readFileSync(new URL("../db/migrations/20261206_d04_create_cs_compositions.sql", import.meta.url), "utf8").includes(field));
});

test("K02 migration confines table ACL/RLS and rollback to D resources, with no URL/sequence/global privilege changes", () => {
    const sql = (name: string) => readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
    const up = sql("20261207_k02_create_cs_resources.sql"), down = sql("20261207_k02_create_cs_resources.rollback.sql");
    assert.match(up, /CREATE TABLE public\.cs_resources/); assert.match(up, /ENABLE ROW LEVEL SECURITY/);
    assert.match(up, /FROM PUBLIC,anon,authenticated,service_role/);
    assert.deepEqual(up.match(/\bGRANT\s+[^;]+;/gi), ["GRANT SELECT,INSERT,UPDATE ON public.cs_resources TO service_role;"]);
    assert.doesNotMatch(up, /ALTER DEFAULT PRIVILEGES|ALL SEQUENCES|CREATE ROLE|ALTER ROLE|CREATE POLICY|signed_url|public_url/i);
    assert.deepEqual(down.match(/DROP TABLE\s+[\w.]+/gi), ["DROP TABLE public.cs_resources"]); assert.doesNotMatch(down, /CASCADE|storage\.objects|cs_compositions/i);
});

test("D04 production readiness probe uses shared REST with exact owner filter and never writes", async () => {
    const names = ["NEXT_PUBLIC_CLOUDBASE_ENV_ID", "CLOUDBASE_APIKEY", "COMPOSITIONS_DB_READY"] as const;
    const before = names.map(n => process.env[n]), original = globalThis.fetch;
    process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = "offline-env"; process.env.CLOUDBASE_APIKEY = "offline-secret"; process.env.COMPOSITIONS_DB_READY = "true";
    let calls = 0;
    globalThis.fetch = async (url, init) => {
        calls++; const parsed = new URL(String(url));
        assert.equal(init?.method, "GET"); assert.equal(parsed.searchParams.get("select"), COMPOSITION_COLUMNS);
        assert.equal(parsed.searchParams.get("user_id"), "eq." + owner.uid); assert.equal(parsed.searchParams.get("limit"), "1");
        return Response.json([]);
    };
    try {
        assert.equal((await checkCompositionReadiness(owner.uid)).databaseState, "readable");
        process.env.COMPOSITIONS_DB_READY = "false";
        assert.equal((await checkCompositionReadiness(owner.uid)).databaseReady, false); assert.equal(calls, 1);
    } finally { globalThis.fetch = original; names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; }); }
});

test("K03 dual-bucket isolation refuses cross-bucket writes between community_image and private D kinds", async () => {
    const f = fixture("colorsense-private");
    await assert.rejects(
        () => f.service.putWithId(randomUUID(), { kind: "community_image", mediaType: "image/png", bytes: new Uint8Array(png) }, context),
        isCode("FORBIDDEN"),
    );

    const communityBucketFixture = fixture("colorsense-community");
    const communityBoundStorage = new PersistentStorageAdapter(communityBucketFixture.repo, communityBucketFixture.cloud, {
        communityBucketId: "colorsense-community",
    });
    for (const privateKind of ["outfit_cover", "outfit_canvas"] as const) {
        await assert.rejects(
            () => communityBoundStorage.put({ kind: privateKind, mediaType: "image/png", bytes: new Uint8Array(png) }, context),
            isCode("FORBIDDEN"),
        );
    }
    assert.equal(f.rows.size, 0);
    assert.equal(communityBucketFixture.rows.size, 0);
});

test("K03 read, sign and remove route strictly by stored row.bucketId", async () => {
    const f = fixture("colorsense-private");
    const routed: { op: string; key: string; bucket?: string }[] = [];
    const trackedCloud: PrivateObjectStore = {
        bucketId: f.cloud.bucketId,
        put: async (key, bytes, mediaType, bucket) => { routed.push({ op: "put", key, bucket }); return f.cloud.put(key, bytes, mediaType, bucket); },
        read: async (key, bucket) => { routed.push({ op: "read", key, bucket }); return f.cloud.read(key, bucket); },
        remove: async (key, bucket) => { routed.push({ op: "remove", key, bucket }); return f.cloud.remove(key, bucket); },
        sign: async (key, expiresIn, bucket) => { routed.push({ op: "sign", key, bucket }); return f.cloud.sign(key, expiresIn, bucket); },
    };
    const privateStorage = new PersistentStorageAdapter(f.repo, trackedCloud);
    const communityStorage = new PersistentStorageAdapter(f.repo, trackedCloud, {
        communityBucketId: "colorsense-community",
        allowedReadBucketIds: ["colorsense-community", "colorsense-private"],
    });

    const communityAsset = await communityStorage.putWithId(
        randomUUID(),
        { kind: "community_image", mediaType: "image/png", bytes: new Uint8Array(png) },
        context,
    );
    const privateAsset = await privateStorage.put(
        { kind: "outfit_cover", mediaType: "image/png", bytes: new Uint8Array(png) },
        context,
    );

    await communityStorage.read(communityAsset.resource, context);
    const signedCommunity = await communityStorage.createSignedUrl(communityAsset.resource, context, 60);
    assert.match(signedCommunity.url, /\/colorsense-community\/posts\//);
    await communityStorage.remove(communityAsset.resource, owner);

    await privateStorage.read(privateAsset.resource, context);
    const signedPrivate = await privateStorage.createSignedUrl(privateAsset.resource, context, 60);
    assert.match(signedPrivate.url, /\/colorsense-private\/d-resources\//);
    await privateStorage.remove(privateAsset.resource, owner);

    const communityOps = routed.filter(entry => entry.key.startsWith("posts/"));
    const privateOps = routed.filter(entry => entry.key.startsWith("d-resources/"));
    assert.deepEqual(communityOps.map(entry => entry.op), ["put", "read", "sign", "remove"]);
    assert.ok(communityOps.every(entry => entry.bucket === "colorsense-community"));
    assert.deepEqual(privateOps.map(entry => entry.op), ["put", "read", "sign", "remove"]);
    assert.ok(privateOps.every(entry => entry.bucket === "colorsense-private"));
    assert.equal(f.objects.size, 0);
});

test("K03 legacy community_image in colorsense-private remains readable and removable while new uploads target colorsense-community", async () => {
    const f = fixture("colorsense-private");
    const communityStorage = new PersistentStorageAdapter(f.repo, f.cloud, {
        communityBucketId: "colorsense-community",
        allowedReadBucketIds: ["colorsense-community", "colorsense-private"],
    });
    const c = createCommunityResourceService(communityStorage);
    const adapter = exampleMemberCAdapter(c);

    const legacyId = randomUUID();
    const legacyKey = storageKey(legacyId, "image/png");
    const now = new Date().toISOString();
    const { createHash } = await import("node:crypto");
    await f.repo.insert({
        resourceId: legacyId,
        ownerUserId: owner.uid,
        ownerUid: owner.uid,
        kind: "community_image",
        mediaType: "image/png",
        mimeType: "image/png",
        access: "private",
        version: 1,
        status: "active",
        state: "ready",
        createdAt: now,
        updatedAt: now,
        bucketId: "colorsense-private",
        storageKey: legacyKey,
        sizeBytes: png.length,
        checksum: createHash("sha256").update(png).digest("hex"),
        width: 8,
        height: 10,
    });
    f.objects.set("colorsense-private/" + legacyKey, new Uint8Array(png));

    const loadedLegacy = await adapter.getObject(legacyId);
    assert.ok(loadedLegacy);
    assert.deepEqual(loadedLegacy.buffer, png);

    const newId = randomUUID();
    await adapter.putObject({
        assetId: newId,
        ownerUid: owner.uid,
        payload: { buffer: png, mimeType: "image/png", extension: ".png", width: 8, height: 10, sizeBytes: png.length },
    });
    assert.equal(f.rows.get(newId)?.bucketId, "colorsense-community");
    assert.equal(f.rows.get(newId)?.storageKey, communityStorageKey(newId, "image/png", 1));
    assert.equal(f.objects.has("colorsense-community/" + communityStorageKey(newId, "image/png", 1)), true);

    assert.equal(await adapter.deleteObject(legacyId), true);
    assert.equal(f.objects.has("colorsense-private/" + legacyKey), false);
    assert.equal(f.rows.get(legacyId)?.state, "deleted");
    assert.equal(f.rows.get(legacyId)?.status, "deleted");
    assert.equal(await adapter.getObject(legacyId), null);
});
