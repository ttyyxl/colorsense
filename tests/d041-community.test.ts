import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareCommunityPayload } from "../src/lib/server/compositions/community.ts";
import { submitCommunityAfterConfirmation, refreshCommunityPublication, compositionPublicationKey, type CommunityPayload, type PublicationAttempt } from "../src/lib/composition/persistence/community.ts";
import { uploadCommunityImage, validatePublicationImage, postCommunityComposition } from "../src/lib/composition/persistence/community-upload.ts";
import { SavedCompositionSchema } from "../src/lib/composition/persistence/contracts.ts";
import { createPostSchema } from "../src/lib/member-c/validation.ts";
import { ApiError } from "../src/lib/shared/api-types.ts";
import { compositionService, repository, type CompositionRepository, type Row } from "../src/lib/server/compositions/repository.ts";

// 全部身份、图片、HTTP和数据库响应均为离线替身；无真实上传/投稿/SQL执行。
const fixture = JSON.parse(readFileSync(new URL("../mocks/d04/saved-composition.json", import.meta.url), "utf8"));
const saved = () => SavedCompositionSchema.parse(structuredClone(fixture.data));
const user = { uid: saved().ownerUserId };
const input = () => ({ compositionVersion: saved().revision, caption: "分享今天的搭配", tags: ["日常"], userConfirmed: true, idempotencyKey: compositionPublicationKey(saved()) });
const image = () => new File(["test-image-bytes"], "composition.png", { type: "image/png" });
const asset = { id: "11111111-1111-4111-8111-111111111111", url: "/api/community/media/11111111-1111-4111-8111-111111111111",
    mimeType: "image/png" as const, sizeBytes: 16, width: 1080, height: 1350, storageMode: "local_dev_only" as const };
const isCode = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
const prepare = (value: unknown) => prepareCommunityPayload(saved(), user, value);
function receipt(payload: CommunityPayload, status = "pending_review", deduplicated = false) {
    const id = "22222222-2222-4222-8222-222222222222";
    return { success: true, id, deduplicated, post: { id, author: { uid: user.uid },
        sourceType: payload.sourceType, sourceId: payload.sourceId, sourceVersion: payload.sourceVersion, status } };
}
const port = () => ({ prepare, upload: async () => asset, send: async (payload: CommunityPayload): Promise<unknown> => receipt(payload) });

test("D04.1 server maps C actual fields from verified saved composition without modifying snapshot", async () => {
    const record = saved(), before = JSON.stringify(record);
    const prepared = await prepareCommunityPayload(record, user, input());
    assert.equal(prepared.readiness, "upload_required");
    assert.equal(JSON.stringify(record), before);
    if (prepared.readiness !== "upload_required") return;
    const payload = prepared.payload;
    createPostSchema.parse(payload);
    assert.equal(payload.sourceType, "canvas_snapshot");
    assert.equal(payload.sourceId, record.compositionId);
    assert.equal(payload.sourceVersion, String(record.revision));
    assert.deepEqual(payload.media, []);
    for (const field of ["adaptedSeasons", "colorPalette", "tags", "scenes", "styles", "outfitItems"]) assert.ok(field in payload);
    for (const field of ["source", "sourceMark", "ownerUserId", "status", "requestedVisibility", "coverResourceId", "mediaResourceIds"])
        assert.equal(field in payload, false);
    assert.ok(payload.outfitItems?.every(item => !item.owned && !item.wardrobeItemId)); // Demo不申报为真实资产
    record.snapshot.items.forEach(item => { item.source = "wardrobe"; });
    const real = await prepareCommunityPayload(record, user, input());
    if (real.readiness === "upload_required") {
        assert.equal(real.payload.outfitItems?.[0].owned, true);
        assert.equal(real.payload.outfitItems?.[1].owned, false);
    } else assert.fail("expected upload template");
});

test("D04.1 input rejects forged author/review/media/URL/source fields and missing confirmation", async () => {
    for (const patch of [{ user_id: "other" }, { ownerUserId: "other" }, { status: "published" }, { sourceType: "manual" },
        { media: [{ url: asset.url }] }, { resourceId: "private-id" }, { caption: "" }, { userConfirmed: false }, { idempotencyKey: undefined }])
        await assert.rejects(() => prepare({ ...input(), ...patch }), isCode("VALIDATION_ERROR"));
    await assert.rejects(() => prepare({}), isCode("VALIDATION_ERROR"));
    await assert.rejects(() => prepareCommunityPayload(saved(), { uid: "other" }, input()), isCode("FORBIDDEN"));
    await assert.rejects(() => prepareCommunityPayload({ ...saved(), status: "deleted" }, user, input()), isCode("RESOURCE_UNAVAILABLE"));
    await assert.rejects(() => prepare({ ...input(), compositionVersion: 2 }), isCode("CONFLICT"));
});

test("D04.1 upload uses only C multipart file endpoint; HTTP200/201 accepted and returned URL preserved", async () => {
    for (const status of [200, 201]) {
        const file = image();
        const uploaded = await uploadCommunityImage(file, async (url, init) => {
            assert.equal(url, "/api/community/media/upload"); assert.equal(init?.method, "POST");
            assert.ok(init?.body instanceof FormData);
            assert.equal((init.body.get("file") as File).name, file.name);
            assert.equal(await (init.body.get("file") as File).text(), await file.text());
            assert.equal(init.headers, undefined); // 浏览器生成multipart boundary；apiFetch负责用户Token
            return Response.json({ success: true, asset }, { status });
        });
        assert.equal(uploaded.url, asset.url); assert.equal(uploaded.storageMode, "local_dev_only");
    }
});

test("D04.1 missing/invalid images are rejected before upload and C still validates actual bytes", async () => {
    for (const file of [new File([], "empty.png", { type: "image/png" }), new File(["x"], "bad.svg", { type: "image/svg+xml" })]) {
        let calls = 0;
        await assert.rejects(() => uploadCommunityImage(file, async () => { calls++; return Response.json({}); }));
        assert.equal(calls, 0);
    }
    assert.ok(validatePublicationImage({ type: "image/png", size: 8 * 1024 * 1024 + 1 }));
    assert.equal(validatePublicationImage({ type: "image/gif", size: 16 }), null);
    let posts = 0;
    const ports = port(); ports.send = async () => { posts++; };
    await assert.rejects(() => uploadCommunityImage(image(), async () => Response.json({ success: false }, { status: 415 })));
    assert.equal((await submitCommunityAfterConfirmation(saved(), input(), null, {}, ports)).state, "failed");
    assert.equal(posts, 0);
});

test("D04.1 invalid/missing/signed/arbitrary upload receipts or non-OK HTTP cannot create posts", async () => {
    for (const body of [{ success: false, asset }, { success: true }, { success: true, asset: { ...asset, url: "https://example.invalid/private" } },
        { success: true, asset: { ...asset, url: "blob:private" } }, { success: true, asset: { ...asset, url: asset.url + "?token=private" } },
        { success: true, asset: { ...asset, id: "33333333-3333-4333-8333-333333333333" } }])
        await assert.rejects(() => uploadCommunityImage(image(), async () => Response.json(body)));
    await assert.rejects(() => uploadCommunityImage(image(), async () => Response.json({ success: true, asset }, { status: 403 })));
});

test("D04.1 no confirmation or invalid version produces zero prepare/upload/post calls", async () => {
    let calls = 0;
    const ports = { prepare: async () => { calls++; return prepare(input()); }, upload: async () => { calls++; return asset; }, send: async () => { calls++; } };
    for (const value of [{ ...input(), userConfirmed: false }, { ...input(), media: [] }, { ...input(), compositionVersion: 2 }])
        assert.equal((await submitCommunityAfterConfirmation(saved(), value, image(), {}, ports)).state, "failed");
    assert.equal(calls, 0);
});

test("D04.1 confirmed workflow validates D owner/version, uploads image, then posts C response URL", async () => {
    const order: string[] = [];
    const result = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, {
        prepare: async value => { order.push("prepare"); return prepare(value); },
        upload: async () => { order.push("upload"); return asset; },
        send: async payload => {
            order.push("post"); createPostSchema.parse(payload);
            assert.equal(payload.media[0].url, asset.url);
            assert.equal(payload.media[0].width, 1080); assert.equal(payload.userConfirmed, true);
            return receipt(payload);
        },
    });
    assert.deepEqual(order, ["prepare", "upload", "post"]);
    assert.equal(result.state, "submitted");
    if (result.state === "submitted") assert.equal(result.label, "待审核");
});

test("D04.1 ownership/prepare/upload failures or pending integration produce zero C post calls", async () => {
    let posts = 0, uploads = 0;
    const ports = port();
    ports.send = async () => { posts++; };
    ports.upload = async () => { uploads++; throw Error("upload failed"); };
    assert.equal((await submitCommunityAfterConfirmation(saved(), input(), image(), {}, ports)).state, "failed");
    assert.equal(posts, 0); assert.equal(uploads, 1);
    const blocked = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...ports, prepare: async () => ({ readiness: "pending_integration", message: "service unavailable" }) });
    assert.equal(blocked.state, "pending_integration"); assert.equal(uploads, 1);
    const forbidden = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...ports, prepare: async () => { throw new ApiError("FORBIDDEN"); } });
    assert.equal(forbidden.state, "failed"); assert.equal(posts, 0);
});

test("D04.1 same attempt reuses uploaded URL and identical idempotent payload; deduplicated is shown", async () => {
    assert.equal(compositionPublicationKey(saved()), compositionPublicationKey(saved()));
    assert.notEqual(compositionPublicationKey(saved()), compositionPublicationKey({ ...saved(), revision: 2 }));
    await assert.rejects(() => prepare({ ...input(), idempotencyKey: "a-new-random-key" }), isCode("VALIDATION_ERROR"));
    const attempt: PublicationAttempt = {}, file = image(), payloads: CommunityPayload[] = [];
    let uploads = 0;
    const ports = { prepare, upload: async () => { uploads++; return asset; }, send: async (payload: CommunityPayload) => { payloads.push(payload); return receipt(payload, "pending_review", payloads.length > 1); } };
    const first = await submitCommunityAfterConfirmation(saved(), input(), file, attempt, ports);
    const second = await submitCommunityAfterConfirmation(saved(), input(), file, attempt, ports);
    assert.equal(first.state, "submitted"); assert.equal(second.state, "submitted");
    if (second.state === "submitted") assert.equal(second.deduplicated, true);
    assert.equal(uploads, 1); assert.strictEqual(payloads[0], payloads[1]);
    const changed = await submitCommunityAfterConfirmation(saved(), { ...input(), caption: "changed" }, file, attempt, ports);
    assert.equal(changed.state, "failed"); assert.equal(payloads.length, 2);
});

test("D04.1 C post HTTP adapter accepts HTTP200/201 and rejects non-OK/success=false/empty id", async () => {
    const fetchBefore = globalThis.fetch;
    try {
        for (const status of [200, 201, 400]) {
            globalThis.fetch = async (url, init) => {
                assert.equal(url, "/api/community/posts"); assert.equal(init?.method, "POST");
                const payload = JSON.parse(init?.body as string);
                return Response.json(receipt(payload), { status });
            };
            const result = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...port(), send: payload => postCommunityComposition(payload, globalThis.fetch) });
            assert.equal(result.state, status === 400 ? "failed" : "submitted");
        }
        for (const patch of [{ success: false }, { id: "" }]) {
            globalThis.fetch = async (_url, init) => Response.json({ ...receipt(JSON.parse(init?.body as string)), ...patch });
            assert.equal((await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...port(), send: payload => postCommunityComposition(payload, globalThis.fetch) })).state, "failed");
        }
    } finally { globalThis.fetch = fetchBefore; }
});

test("D04.1 state queries use C detail or own posts and display all six actual states", async () => {
    const prepared = await prepare(input());
    if (prepared.readiness !== "upload_required") return assert.fail("no template");
    for (const [status, label] of [["pending_review", "待审核"], ["published", "已公开"], ["rejected", "审核未通过"], ["hidden", "已隐藏"], ["removed", "已下架"], ["deleted", "已删除"]]) {
        const post = receipt(prepared.payload, status).post;
        const detail = await refreshCommunityPublication(saved(), post.id, { get: async id => { assert.equal(id, post.id); return post; }, list: async () => { throw Error("unused"); } });
        assert.equal(detail.state, "submitted");
        if (detail.state === "submitted") assert.equal(detail.label, label);
        const list = await refreshCommunityPublication(saved(), undefined, { get: async () => { throw Error("unused"); }, list: async () => [post] });
        assert.equal(list.state, "submitted");
    }
});

test("D04.1 missing/forbidden/ambiguous/deleted-invisible posts remain unknown, not inferred published/deleted", async () => {
    const result = await refreshCommunityPublication(saved(), "id", { get: async () => { throw Object.assign(Error("404"), { status: 404 }); }, list: async () => [] });
    assert.equal(result.state, "failed");
    const prepared = await prepare(input()); if (prepared.readiness !== "upload_required") return assert.fail();
    const post = receipt(prepared.payload).post;
    for (const posts of [[], [post, post], [{ ...post, author: { uid: "other" } }], [{ ...post, sourceVersion: "9" }], [{ ...post, status: "draft" }]])
        assert.equal((await refreshCommunityPublication(saved(), undefined, { get: async () => post, list: async () => posts })).state, "failed");
});

test("D04.1 C failures, unavailable and malformed receipts never retry or expose exception details", async () => {
    for (const status of [503, 400, undefined]) {
        let calls = 0;
        const result = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...port(), send: async () => { calls++; throw Object.assign(Error("private detail"), { status }); } });
        assert.equal(calls, 1); assert.equal(result.state, status === 503 ? "pending_integration" : "failed");
        assert.doesNotMatch(JSON.stringify(result), /private detail/);
    }
    const result = await submitCommunityAfterConfirmation(saved(), input(), image(), {}, { ...port(), send: async payload => ({ ...receipt(payload), post: { ...receipt(payload).post, author: { uid: "other" } } }) });
    assert.equal(result.state, "failed");
    if (result.state === "failed") assert.equal(result.outcomeUnknown, true);
});

test("D04.1 actual PostgREST repository filters uid on every read/update and creates server-owned row", async () => {
    const envNames = ["NEXT_PUBLIC_CLOUDBASE_ENV_ID", "CLOUDBASE_APIKEY"] as const;
    const before = envNames.map(name => process.env[name]), fetchBefore = globalThis.fetch;
    const calls: { url: URL; method: string; body: Record<string, unknown> | undefined }[] = [];
    const record = saved();
    const row: Row = { id: record.compositionId, user_id: user.uid, name: record.name, snapshot: record.snapshot, cover_resource_id: null,
        canvas_schema_version: 1, revision: 1, status: "active", created_at: record.createdAt, updated_at: record.updatedAt, client_request_id: crypto.randomUUID() };
    // 仅此测试进程设置虚构配置，fetch全部替换，不读取环境文件或连接云端。
    process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = "offline-test";
    process.env.CLOUDBASE_APIKEY = "not-a-real-key";
    globalThis.fetch = async (url, init) => {
        const wire = init?.body ? JSON.parse(init.body as string) : undefined;
        if (init?.method === "POST") { assert.ok(Array.isArray(wire)); assert.equal(wire.length, 1); }
        const body = Array.isArray(wire) ? wire[0] : wire;
        calls.push({ url: new URL(String(url)), method: init?.method ?? "GET", body });
        assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer not-a-real-key");
        return Response.json([{ ...row, ...(body ?? {}) }]);
    };
    try {
        await repository.list(user.uid); await repository.get(user.uid, row.id); await repository.byRequest(user.uid, row.client_request_id);
        await repository.insert(row); await repository.update(user.uid, row.id, 1, { revision: 2 });
        assert.equal(calls.length, 5);
        for (const call of calls) {
            assert.equal(call.url.pathname, "/v1/rdb/rest/cs_compositions");
            if (call.method === "POST") assert.equal(call.body?.user_id, user.uid);
            else assert.equal(call.url.searchParams.get("user_id"), "eq." + user.uid);
        }
        const patch = calls.find(call => call.method === "PATCH")!;
        assert.equal(patch.url.searchParams.get("id"), "eq." + row.id);
        assert.equal(patch.url.searchParams.get("revision"), "eq.1");
        assert.equal(patch.url.searchParams.get("status"), "eq.active");
        const service = compositionService({ ...repository, byRequest: async () => null });
        await service.create(user.uid, { name: row.name, snapshot: row.snapshot, clientRequestId: row.client_request_id });
        assert.equal(calls.at(-1)?.body?.user_id, user.uid);
        for (const operation of [() => service.list(""), () => service.get(" ", row.id), () => service.create("", { name: row.name, snapshot: row.snapshot, clientRequestId: row.client_request_id })])
            await assert.rejects(operation, isCode("AUTH_REQUIRED"));
    } finally {
        globalThis.fetch = fetchBefore;
        envNames.forEach((name, index) => { if (before[index] === undefined) delete process.env[name]; else process.env[name] = before[index]; });
    }
});

test("D04.1 service refuses cross-owner rows even if upstream filtering fails", async () => {
    const record = saved();
    const row: Row = { id: record.compositionId, user_id: "other", name: record.name, snapshot: record.snapshot, cover_resource_id: null,
        canvas_schema_version: 1, revision: 1, status: "active", created_at: record.createdAt, updated_at: record.updatedAt, client_request_id: crypto.randomUUID() };
    const repo: CompositionRepository = { list: async () => [row], get: async () => row, byRequest: async () => row, insert: async () => row, update: async () => row };
    const service = compositionService(repo);
    for (const op of [() => service.list(user.uid), () => service.get(user.uid, row.id),
        () => service.create(user.uid, { name: row.name, snapshot: row.snapshot, clientRequestId: row.client_request_id })])
        await assert.rejects(op, isCode("NOT_FOUND"));
});

test("D04.1 migration revokes default broad grants, grants only D CRUD subset and keeps RLS/rollback scope", () => {
    const sql = (path: string) => readFileSync(new URL("../db/" + path, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
    const up = sql("migrations/20261206_d04_create_cs_compositions.sql");
    assert.match(up, /REVOKE ALL ON public\.cs_compositions FROM PUBLIC, anon, authenticated, service_role;/i);
    assert.deepEqual(up.match(/\bGRANT\s+[^;]+;/gi), ["GRANT SELECT,INSERT,UPDATE ON public.cs_compositions TO service_role;"]);
    assert.match(up, /ENABLE ROW LEVEL SECURITY/i);
    assert.match(up, /rolname='service_role' AND rolbypassrls/);
    assert.match(up, /has_table_privilege\('service_role','public\.cs_compositions','DELETE,TRUNCATE,REFERENCES,TRIGGER'\)/);
    assert.match(up, /'MAINTAIN'/);
    assert.doesNotMatch(up, /ALTER DEFAULT PRIVILEGES|CREATE POLICY|DISABLE ROW LEVEL SECURITY|ALTER ROLE|CREATE ROLE|ALL SEQUENCES/i);
    const down = sql("migrations/20261206_d04_create_cs_compositions.rollback.sql");
    assert.deepEqual(down.match(/DROP\s+TABLE\s+[\w.]+/gi), ["DROP TABLE public.cs_compositions"]);
    assert.doesNotMatch(down, /CASCADE|DROP ROLE|DROP SCHEMA/i);
    const checks = sql("checks/20261206_d041_compositions_readonly_preflight.sql").split(";").map(value => value.trim()).filter(Boolean);
    assert.equal(checks.length, 11); assert.ok(checks.every(value => /^SELECT\b/i.test(value)));
});
