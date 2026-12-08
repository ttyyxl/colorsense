import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { compositionMediaService } from "../src/lib/server/compositions/media.ts";
import { mediaHandlers, parseMediaBody } from "../src/lib/server/compositions/media-http.ts";
import { PersistentStorageAdapter } from "../src/lib/server/resources/storage.ts";
import type { StoredResource, ResourceRepository, PrivateObjectStore } from "../src/lib/server/resources/types.ts";
import { compositionService, type Row, type CompositionRepository } from "../src/lib/server/compositions/repository.ts";
import { SnapshotSchema } from "../src/lib/composition/persistence/contracts.ts";
import { snapshotForSave, hydrateComposition } from "../src/lib/composition/persistence/mapping.ts";
import { MediaSaveSchema, type MediaSaveInput } from "../src/lib/composition/persistence/media-contracts.ts";
import { createEditorState, editorReducer } from "../src/lib/composition/editor.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
import { artworkPlan } from "../src/lib/composition/persistence/render-image.ts";
import { validateAssets } from "../src/lib/server/compositions/http.ts";
import { ApiError } from "../src/lib/shared/api-types.ts";
import { PostgrestError } from "../src/lib/server/pg.ts";
import { exportComposition } from "../src/lib/composition/persistence/export.ts";
import { saveCompositionImages, checkMediaSave, MediaSaveUncertain } from "../src/lib/composition/persistence/media-client.ts";

// No env loading, external network, file writes, SQL, or real objects in this suite.
globalThis.fetch = async () => { throw Error("External network forbidden in D04-01 tests"); };
const wardrobe = await demoWardrobeProvider.load(new AbortController().signal);
let editor = createEditorState(wardrobe.ownerUserId, wardrobe.assets);
for (const category of ["top", "bottom", "shoes"] as const)
    editor = editorReducer(editor, { type: "select", asset: wardrobe.assets.find(a => a.category === category)! });
const snapshot = snapshotForSave(editor.document, wardrobe);
const png = async (width: number, height: number) => new Uint8Array(await sharp({ create: { width, height, channels: 4, background: "#8fc8ef" } }).png().toBuffer());
const images = { cover: await png(540, 675), preview: await png(1080, 1350) };
function input(): MediaSaveInput { return { operationId: randomUUID(), clientRequestId: randomUUID(), compositionId: null, revision: null, name: "私人图片测试", snapshot }; }
const code = (name: string) => (error: unknown) => error instanceof ApiError && error.code === name;
function fixture() {
    const rows: Row[] = [], assets = new Map<string, StoredResource>(), objects = new Map<string, Uint8Array>();
    const counts = { put: 0, read: 0, remove: 0, factories: 0 };
    const copy = <T>(value: T) => structuredClone(value);
    const repo: CompositionRepository = {
        list: async uid => copy(rows.filter(r => r.user_id === uid && r.status === "active")),
        get: async (uid, id) => copy(rows.find(r => r.user_id === uid && r.id === id && r.status === "active") ?? null),
        byRequest: async (uid, key) => copy(rows.find(r => r.user_id === uid && r.client_request_id === key) ?? null),
        insert: async row => {
            if (rows.some(r => r.user_id === row.user_id && r.client_request_id === row.client_request_id)) throw new PostgrestError("unique", 409, { code: "23505" });
            rows.push(copy(row)); return copy(row);
        },
        update: async (uid, id, rev, patch) => {
            const row = rows.find(r => r.id === id && r.user_id === uid && r.revision === rev && r.status === "active");
            if (!row) return null; Object.assign(row, copy(patch)); return copy(row);
        },
    };
    const resourceRepo: ResourceRepository = {
        find: async id => copy(assets.get(id) ?? null),
        insert: async row => { if (assets.has(row.resourceId)) throw new ApiError("CONFLICT"); assets.set(row.resourceId, copy(row)); },
        transition: async (id, version, state, patch) => {
            const row = assets.get(id); if (!row || row.version !== version || row.state !== state) return null;
            const next = { ...row, ...patch, updatedAt: new Date().toISOString() }; assets.set(id, next); return copy(next);
        },
    };
    const cloud: PrivateObjectStore = {
        bucketId: "colorsense-private",
        put: async (key, bytes) => { counts.put++; objects.set(key, bytes.slice()); },
        read: async key => { counts.read++; const bytes = objects.get(key); if (!bytes) throw new ApiError("NOT_FOUND"); return bytes.slice(); },
        remove: async key => { counts.remove++; objects.delete(key); },
        sign: async () => { throw Error("Signing forbidden in this suite"); },
    };
    const storage = new PersistentStorageAdapter(resourceRepo, cloud);
    const service = compositionMediaService({ repo, validateAssets, storage: () => { counts.factories++; return storage; } });
    return { service, repo, rows, assets, objects, cloud, counts, storage };
}
function target(data: MediaSaveInput) { return { operationId: data.operationId, clientRequestId: data.clientRequestId, compositionId: data.compositionId }; }
function multipart(data: unknown, extra = false) {
    const form = new FormData(); form.append("metadata", JSON.stringify(data));
    form.append("cover", new Blob([new Uint8Array(images.cover)], { type: "image/png" }), "cover.png");
    form.append("preview", new Blob([new Uint8Array(images.preview)], { type: "image/png" }), "preview.png");
    if (extra) form.append("ownerUid", "forged");
    return new Request("http://local/api/compositions/save-with-media", { method: "POST", body: form });
}

test("D04-01 legacy null snapshots still parse/hydrate; fake resource bindings are rejected", () => {
    assert.equal(SnapshotSchema.parse(snapshot).cover.resourceId, null);
    assert.equal(MediaSaveSchema.safeParse({ ...input(), ownerUid: "victim" }).success, false);
    assert.equal(MediaSaveSchema.safeParse({ ...input(), snapshot: { ...snapshot, media: {} } }).success, false);
    assert.equal(SnapshotSchema.safeParse({ ...snapshot, cover: { resourceId: randomUUID(), version: 1, mediaType: "image/png", width: 540, height: 675, status: "ready" } }).success, false);
});
test("D04-01 private save binds two typed/versioned resources and cover projection; readback and old layout agree", async () => {
    const f = fixture(), saved = await f.service.save("A", input(), images);
    assert.equal(f.rows.length, 1); assert.equal(f.rows[0].cover_resource_id, saved.snapshot.media!.cover.resourceId);
    assert.notEqual(saved.snapshot.media!.cover.resourceId, saved.snapshot.media!.preview.resourceId);
    assert.equal(saved.snapshot.media!.cover.version, 1);
    assert.deepEqual(await f.service.read("A", saved.compositionId, "cover", 1), images.cover);
    assert.deepEqual(await f.service.read("A", saved.compositionId, "preview", 1), images.preview);
    assert.deepEqual(hydrateComposition(saved, wardrobe).document.canvases["canvas-1"].items, editor.document.canvases["canvas-1"].items);
    assert.equal(f.counts.remove, 0);
    assert.doesNotMatch(JSON.stringify(saved), /storageKey|bucketId|https?:|blob:|service_role/);
});
test("D04-01 persisted private covers do not silently enable B AI or C publication export", async () => {
    const f = fixture(), saved = await f.service.save("A", input(), images);
    const b = exportComposition(saved, "B"), c = exportComposition(saved, "C");
    assert.equal(b.readiness, "pending_integration");
    assert.equal(b.composition?.coverResourceId, null); assert.equal(b.composition?.previewResourceId, null);
    assert.match(b.reason, /用途授权尚未接通/);
    assert.equal(c.publicationDraft?.coverResourceId, null);
    assert.doesNotMatch(JSON.stringify([b, c]), new RegExp(saved.snapshot.media!.cover.resourceId));
});
test("D04-01 create/update replays reuse resources and return committed revision; changed retry conflicts", async () => {
    const f = fixture(), data = input(), first = await f.service.save("A", data, images);
    assert.equal((await f.service.save("A", JSON.parse(JSON.stringify(data)), images)).compositionId, first.compositionId);
    assert.equal(f.counts.put, 2);
    await assert.rejects(() => f.service.save("A", { ...data, name: "changed" }, images), code("CONFLICT"));
    const update = { ...input(), compositionId: first.compositionId, revision: 1, name: "新版" };
    const second = await f.service.save("A", update, images);
    assert.equal(second.revision, 2);
    assert.equal((await f.service.save("A", update, images)).revision, 2);
    assert.equal(f.assets.size, 4); assert.equal(f.counts.remove, 0);
    assert.notEqual(second.snapshot.media!.cover.resourceId, first.snapshot.media!.cover.resourceId);
    await assert.rejects(() => f.service.read("A", first.compositionId, "cover", 1), code("CONFLICT"));
});
test("D04-01 unauthenticated/cross-user/forged fields never reach Storage", async () => {
    const f = fixture(); await assert.rejects(() => f.service.save("", input(), images), code("AUTH_REQUIRED"));
    await assert.rejects(() => f.service.save("A", { ...input(), resourceId: randomUUID() }, images), code("VALIDATION_ERROR"));
    const first = await f.service.save("A", input(), images), count = f.counts.factories;
    await assert.rejects(() => f.service.save("B", { ...input(), compositionId: first.compositionId, revision: 1 }, images), code("NOT_FOUND"));
    await assert.rejects(() => f.service.read("B", first.compositionId, "cover", 1), code("NOT_FOUND"));
    assert.equal(f.counts.factories, count);
});
test("D04-01 wrong dimensions, invalid PNG, unsupported real wardrobe and oversized multipart fail closed", async () => {
    const f = fixture();
    for (const cover of [new Uint8Array(), images.preview, new Uint8Array([1, 2, 3])])
        await assert.rejects(() => f.service.save("A", input(), { ...images, cover }), code("VALIDATION_ERROR"));
    assert.equal(f.assets.size, 0); assert.equal(f.counts.factories, 0);
    await assert.rejects(() => parseMediaBody(multipart(input(), true)), code("VALIDATION_ERROR"));
    await assert.rejects(() => parseMediaBody(new Request("http://local", { method: "POST", body: "x", headers: { "content-type": "multipart/form-data; boundary=test", "content-length": String(18 * 1024 * 1024) } })), code("VALIDATION_ERROR"));
    await assert.rejects(() => parseMediaBody(multipart({ ...input(), name: "x".repeat(131073) })), code("VALIDATION_ERROR"));
});
test("D04-01 DB failure retains uploaded candidates; retry uses the same IDs rather than deleting", async () => {
    const f = fixture(), data = input(), insert = f.repo.insert;
    f.repo.insert = async () => { throw new ApiError("UPSTREAM_TIMEOUT"); };
    await assert.rejects(() => f.service.save("A", data, images), code("UPSTREAM_TIMEOUT"));
    assert.equal(f.objects.size, 2); assert.equal(f.rows.length, 0); assert.equal(f.counts.remove, 0);
    assert.equal((await f.service.status("A", target(data))).state, "unconfirmed");
    f.repo.insert = insert;
    await f.service.save("A", data, images);
    assert.equal(f.assets.size, 2); assert.equal(f.counts.put, 2);
});
test("D04-01 lost commit acknowledgment is recovered as committed, not a fresh create", async () => {
    const f = fixture(), data = input(), insert = f.repo.insert;
    f.repo.insert = async row => { await insert(row); throw new ApiError("UPSTREAM_TIMEOUT"); };
    const saved = await f.service.save("A", data, images);
    assert.equal(f.rows.length, 1); assert.equal((await f.service.status("A", target(data))).state, "committed");
    assert.equal(saved.ownerUserId, "A"); assert.equal(f.counts.remove, 0);
});
test("D04-01 partial upload failure leaves the first ready candidate and second failed record, never false success", async () => {
    const f = fixture(), put = f.cloud.put, data = input(); let calls = 0;
    f.cloud.put = async (...args) => { if (++calls === 2) throw new ApiError("UPSTREAM_TIMEOUT"); await put(...args); };
    await assert.rejects(() => f.service.save("A", data, images), code("UPSTREAM_TIMEOUT"));
    assert.deepEqual([...f.assets.values()].map(a => a.state).sort(), ["failed", "ready"]);
    assert.equal(f.rows.length, 0); assert.equal(f.counts.remove, 0);
});
test("D04-01 concurrent revisions commit one winner without deleting either attempt's resources", async () => {
    const f = fixture(), saved = await f.service.save("A", input(), images);
    const outcomes = await Promise.allSettled([1, 2].map(n => f.service.save("A", { ...input(), name: "edit" + n, compositionId: saved.compositionId, revision: 1 }, images)));
    assert.equal(outcomes.filter(x => x.status === "fulfilled").length, 1);
    assert.equal(f.rows[0].revision, 2); assert.equal(f.counts.remove, 0); assert.equal(f.assets.size, 6);
});
test("D04-01 in-flight status remains unconfirmed until delayed database commit finishes", async () => {
    const f = fixture(), data = input(), insert = f.repo.insert;
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>(r => { release = r; }), entered = new Promise<void>(r => { started = r; });
    f.repo.insert = async row => { started(); await gate; return insert(row); };
    const pending = f.service.save("A", data, images); await entered;
    assert.equal((await f.service.status("A", target(data))).state, "unconfirmed");
    release(); await pending;
    assert.equal((await f.service.status("A", target(data))).state, "committed");
});
test("D04-01 missing/deleted/wrong kind/version/owner/access resources are rejected without discarding layout", async () => {
    const f = fixture(), saved = await f.service.save("A", input(), images), id = saved.snapshot.media!.cover.resourceId;
    const original = structuredClone(f.assets.get(id)!);
    for (const patch of [{ status: "deleted", state: "deleted" }, { kind: "ai_generated_image" }, { version: 2 }, { ownerUid: "B", ownerUserId: "B" }, { access: "public" }]) {
        f.assets.set(id, { ...original, ...patch } as StoredResource);
        await assert.rejects(() => f.service.read("A", saved.compositionId, "cover", 1));
    }
    f.assets.delete(id); await assert.rejects(() => f.service.read("A", saved.compositionId, "cover", 1));
    assert.deepEqual((await compositionService(f.repo).get("A", saved.compositionId)).snapshot.items, saved.snapshot.items);
});
test("D04-01 HTTP handlers authenticate before parsing, preserve private binary response and reject role/ID injection", async () => {
    const f = fixture();
    const denied = mediaHandlers({ user: async () => null, ready: () => { throw Error("must not reach"); }, service: f.service });
    assert.equal((await denied.save(multipart(input()))).status, 401); assert.equal(f.assets.size, 0);
    const handlers = mediaHandlers({ user: async () => ({ uid: "A" }), ready() {}, service: f.service });
    const response = await handlers.save(multipart(input())); assert.equal(response.status, 200);
    const saved = (await response.json()).data;
    const binary = await handlers.read(new Request("http://local?revision=1"), saved.compositionId, "cover");
    assert.equal(binary.headers.get("cache-control"), "private, no-store");
    assert.equal(binary.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await binary.arrayBuffer()), images.cover);
    assert.equal((await handlers.read(new Request("http://local?revision=1"), saved.compositionId, "other")).status, 400);
    const other = mediaHandlers({ user: async () => ({ uid: "B" }), ready() {}, service: f.service });
    assert.equal((await other.read(new Request("http://local?revision=1"), saved.compositionId, "preview")).status, 404);
    assert.equal((await handlers.save(multipart({ ...input(), ownerUid: "B" }))).status, 400);
});
test("D04-01 a composition changed during image read is rejected before returning bytes", async () => {
    const f = fixture(), saved = await f.service.save("A", input(), images), read = f.cloud.read;
    f.cloud.read = async key => { const bytes = await read(key); f.rows[0].revision++; return bytes; };
    await assert.rejects(() => f.service.read("A", saved.compositionId, "cover", 1), code("CONFLICT"));
});
test("D04-01 logical export plan preserves rotation/scale/layer ordering and refuses missing/CORS sources", () => {
    const changed = SnapshotSchema.parse({ ...snapshot, items: snapshot.items.map((i, n) => ({ ...i, rotation: 45, scale: 1.5, zIndex: 3 - n })) });
    const plan = artworkPlan(changed, wardrobe);
    assert.deepEqual(plan.map(i => i.zIndex), [1, 2, 3]);
    assert.equal(plan[0].drawWidth, changed.items[2].width * 1.5); assert.equal(plan[0].rotation, 45);
    assert.throws(() => artworkPlan(snapshot, { ...wardrobe, visuals: {} }));
    assert.throws(() => artworkPlan(snapshot, { ...wardrobe, visuals: Object.fromEntries(Object.keys(wardrobe.visuals).map(id => [id, { src: "https://unapproved.invalid/p.png", transparent: true }])) }));
});
test("D04-01 client lost/aborted POST only recovers with GET; no automatic upload retry or false success", async () => {
    const f = fixture(), data = input(), saved = await f.service.save("A", data, images);
    const blobs = { cover: new Blob([new Uint8Array(images.cover)]), preview: new Blob([new Uint8Array(images.preview)]) };
    const methods: string[] = [];
    const lost = async (_url: string, init?: RequestInit) => {
        methods.push(init?.method ?? "GET");
        if (init?.method === "POST") throw new TypeError("simulated network loss");
        return Response.json({ success: true, data: { state: "committed", saved } });
    };
    assert.equal((await saveCompositionImages(data, blobs, undefined, lost)).compositionId, saved.compositionId);
    assert.deepEqual(methods, ["POST", "GET"]);
    const ctrl = new AbortController(); ctrl.abort(); methods.length = 0;
    await assert.rejects(() => saveCompositionImages(data, blobs, ctrl.signal, async (_url, init) => {
        methods.push(init?.method ?? "GET");
        if (init?.method === "POST") throw new DOMException("cancelled", "AbortError");
        return Response.json({ success: true, data: { state: "unconfirmed" } });
    }), e => e instanceof MediaSaveUncertain);
    assert.deepEqual(methods, ["POST", "GET"]);
});
test("D04-01 client rejects mixed operation receipts and reports revision conflict without a second POST", async () => {
    const f = fixture(), data = input(), saved = await f.service.save("A", data, images);
    await assert.rejects(() => checkMediaSave({ ...target(data), operationId: randomUUID() }, undefined,
        async () => Response.json({ success: true, data: { state: "committed", saved } })), e => e instanceof MediaSaveUncertain);
    let uploads = 0;
    await assert.rejects(() => saveCompositionImages(data, { cover: new Blob(), preview: new Blob() }, undefined, async (_url, init) => {
        if (init?.method === "POST") { uploads++; return Response.json({ success: false, error: { code: "CONFLICT" } }, { status: 409 }); }
        return Response.json({ success: true, data: { state: "unconfirmed" } });
    }), /版本或并发保存冲突/);
    assert.equal(uploads, 1);
});
