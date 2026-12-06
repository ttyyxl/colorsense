import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { compositionService, type Row, type CompositionRepository, requireDatabaseReady } from "../src/lib/server/compositions/repository.ts";
import { CreateSchema, SnapshotSchema, SavedCompositionSchema, } from "../src/lib/composition/persistence/contracts.ts";
import { snapshotForSave, hydrateComposition, savedBaseline } from "../src/lib/composition/persistence/mapping.ts";
import { exportComposition } from "../src/lib/composition/persistence/export.ts";
import { endpoint, body, validateAssets } from "../src/lib/server/compositions/http.ts";
import { createEditorState, currentCanvas, editorReducer as reduce, isEditorDirty } from "../src/lib/composition/editor.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
import { PostgrestError } from "../src/lib/server/pg.ts";
import { OutfitCompositionSchema } from "../src/lib/shared/compositions.ts";
import { ApiError } from "../src/lib/shared/api-types.ts";
const wardrobe = await demoWardrobeProvider.load(new AbortController().signal);
function editor() { let state = createEditorState(wardrobe.ownerUserId, wardrobe.assets); for (const category of ['top', 'bottom', 'shoes'])
    state = reduce(state, { type: 'select', asset: wardrobe.assets.find(i => i.category === category)! }); const id = currentCanvas(state).items[0].itemId; state = reduce(state, { type: 'transform', itemId: id, x: 456, y: 789, scale: 1.5, rotation: 45 }); state = reduce(state, { type: 'lock', itemId: id }); return state; }
function input() { return CreateSchema.parse({ clientRequestId: randomUUID(), name: '测试搭配', snapshot: snapshotForSave(editor().document, wardrobe) }); }
function memoryRepo() {
    const rows: Row[] = [];
    const repo: CompositionRepository = {
        list: async (uid) => rows.filter(r => r.user_id === uid && r.status === 'active'), get: async (uid, id) => rows.find(r => r.id === id && r.user_id === uid && r.status === 'active') ?? null, byRequest: async (uid, key) => rows.find(r => r.user_id === uid && r.client_request_id === key) ?? null,
        insert: async (row) => { if (rows.some(r => r.user_id === row.user_id && r.client_request_id === row.client_request_id))
            throw new PostgrestError('unique', 409, { code: '23505' }); rows.push(structuredClone(row)); return structuredClone(row); },
        update: async (uid, id, revision, patch) => { const i = rows.findIndex(r => r.id === id && r.user_id === uid && r.revision === revision && r.status === 'active'); if (i < 0)
            return null; rows[i] = { ...rows[i], ...patch }; return structuredClone(rows[i]); },
    };
    return { repo, rows, service: compositionService(repo) };
}
test('D04 create is server owned, UUID assigned, sequential/concurrent retry idempotent, JSONB key order safe', async () => {
    const { service, rows } = memoryRepo(), data = input();
    const [a, b] = await Promise.all([service.create('verified-A', data), service.create('verified-A', data)]);
    assert.equal(a.compositionId, b.compositionId);
    assert.equal(rows.length, 1);
    assert.equal(a.ownerUserId, 'verified-A');
    assert.equal(a.revision, 1);
    rows[0].snapshot = JSON.parse(JSON.stringify(rows[0].snapshot, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v));
    assert.equal((await service.create('verified-A', data)).compositionId, a.compositionId);
    await assert.rejects(() => service.create('verified-A', { ...data, name: 'changed' }), e => e instanceof ApiError && e.code === 'CONFLICT');
});
test('D04 CAS updates original, detects concurrent conflict, isolates users and soft deletes', async () => {
    const { service } = memoryRepo(), data = input(), a = await service.create('A', data);
    await assert.rejects(() => service.get('B', a.compositionId), e => e instanceof ApiError && e.code === 'NOT_FOUND');
    await assert.rejects(() => service.update('B', a.compositionId, { ...data, revision: 1 }), e => e instanceof ApiError && e.code === 'NOT_FOUND');
    const changed = { name: '改名', snapshot: data.snapshot, revision: 1 };
    const outcomes = await Promise.allSettled([service.update('A', a.compositionId, changed), service.update('A', a.compositionId, changed)]);
    assert.equal(outcomes.filter(o => o.status === 'fulfilled').length, 1);
    const updated = await service.get('A', a.compositionId);
    assert.equal(updated.compositionId, a.compositionId);
    assert.equal(updated.name, '改名');
    assert.equal(updated.revision, 2);
    await assert.rejects(() => service.remove('B', a.compositionId, 2));
    await service.remove('A', a.compositionId, 2);
    assert.equal((await service.list('A')).length, 0);
    await assert.rejects(() => service.get('A', a.compositionId));
});
test('D04 verified auth runs before storage; errors are uniform and contain no upstream details', async () => {
    let called = false;
    const unauth = await endpoint(async () => { called = true; return {}; }, { user: async () => null, ready: () => { called = true; } });
    assert.equal(unauth.status, 401);
    assert.equal(called, false);
    assert.equal((await unauth.json()).error.code, 'AUTH_REQUIRED');
    const dbFail = await endpoint(async () => { throw Error('private db detail'); }, { user: async () => ({ uid: 'verified' }), ready: () => { } });
    assert.equal(dbFail.status, 502);
    assert.doesNotMatch(JSON.stringify(await dbFail.json()), /private db detail/);
    const timeout = await endpoint(async () => { throw new DOMException('secret', 'TimeoutError'); }, { user: async () => ({ uid: 'verified' }), ready: () => { } });
    assert.equal(timeout.status, 504);
});
test('D04 schema rejects spoofed user IDs, blob/data URLs, incompatible versions and invalid slot layouts', () => {
    const data = input();
    assert.equal(CreateSchema.safeParse({ ...data, userId: 'victim' }).success, false);
    for (const snapshot of [{ ...data.snapshot, backgroundResourceId: 'blob:temporary' }, { ...data.snapshot, canvasSchemaVersion: 2 }, { ...data.snapshot, items: [{ ...data.snapshot.items[0], resourceId: 'data:image/png;base64,secret' }] }, { ...data.snapshot, items: [data.snapshot.items[0], data.snapshot.items[0]] }])
        assert.equal(SnapshotSchema.safeParse(snapshot).success, false);
});
test('D04 bounded body refuses oversized or malformed JSON', async () => {
    await assert.rejects(() => body(new Request('http://local', { method: 'POST', body: 'invalid' }), CreateSchema));
    await assert.rejects(() => body(new Request('http://local', { method: 'POST', body: 'x'.repeat(131073) }), CreateSchema));
});
test('D04 roundtrip preserves full layout and saved baseline, restored canvas can edit and update again', async () => {
    const { service } = memoryRepo(), state = editor(), data = input();
    const saved = await service.create('A', { ...data, snapshot: snapshotForSave(state.document, wardrobe) });
    const restored = hydrateComposition(await service.get('A', saved.compositionId), wardrobe);
    assert.deepEqual(restored.document.canvases['canvas-1'].items, currentCanvas(state).items);
    assert.equal(restored.document.canvases['canvas-1'].backgroundColor, currentCanvas(state).backgroundColor);
    assert.equal(restored.issues.length, 0);
    let next = reduce(state, { type: 'load', document: restored.document, assets: restored.wardrobe.assets });
    assert.equal(isEditorDirty(next), false);
    const id = currentCanvas(next).items[1].itemId;
    next = reduce(next, { type: 'transform', itemId: id, rotation: -90 });
    assert.ok(isEditorDirty(next));
    const updated = await service.update('A', saved.compositionId, { name: '更新', snapshot: snapshotForSave(next.document, restored.wardrobe), revision: 1 });
    assert.equal(hydrateComposition(updated, wardrobe).document.canvases['canvas-1'].items[1].rotation, -90);
});
test('D04 deleted/revoked/expired/missing assets retain transforms, omit old visuals, no replacement or unauthorized access', async () => {
    const saved = await memoryRepo().service.create('A', input());
    for (const status of ['deleted', 'revoked', 'expired'] as const) {
        const projected = { ...wardrobe, assets: wardrobe.assets.map(a => a.itemId === saved.snapshot.items[0].itemId ? { ...a, status } : a) };
        const restored = hydrateComposition(saved, projected);
        assert.equal(restored.issues.length, 1);
        assert.deepEqual(restored.document.canvases['canvas-1'].items[0], currentCanvas(editor()).items[0]);
        const ref = saved.snapshot.items[0].resourceId;
        if (ref)
            assert.equal(restored.wardrobe.visuals[ref], undefined);
    }
    const missing = hydrateComposition(saved, { ...wardrobe, assets: [] });
    assert.equal(missing.issues.length, 3);
    assert.equal(missing.document.canvases['canvas-1'].items.length, 3);
    const live = { ...saved, snapshot: { ...saved.snapshot, items: saved.snapshot.items.map(i => ({ ...i, source: 'wardrobe' as const })) } };
    assert.equal(hydrateComposition(live, wardrobe).issues[0].status, 'integration_unavailable');
});
test('D04 local background is explicitly incomplete, never put in JSON and never marked saved', () => {
    let state = editor();
    state = reduce(state, { type: 'background', file: new File(['local-private'], 'private.png', { type: 'image/png' }) });
    const snapshot = snapshotForSave(state.document, wardrobe);
    assert.equal(snapshot.backgroundPersistence, 'unavailable');
    assert.doesNotMatch(JSON.stringify(snapshot), /local-private|blob:|base64/);
    assert.equal(snapshot.cover.status, 'unavailable');
    state = reduce(state, { type: 'persisted', baseline: savedBaseline(state.document, randomUUID()) });
    assert.ok(isEditorDirty(state));
});
test('D04 server validates demo references and refuses forged resources/ownership/live assets', async () => {
    const snapshot = input().snapshot;
    await validateAssets(snapshot);
    for (const patch of [{ resourceId: 'private-other-resource' }, { ownership: 'virtual' as const }, { source: 'wardrobe' as const }])
        await assert.rejects(() => validateAssets({ ...snapshot, items: [{ ...snapshot.items[0], ...patch }] }));
});
test('D04 exports B layout using unchanged D01 schema, strips unauthorized media and C is an unsubmitted draft', async () => {
    const saved = await memoryRepo().service.create('A', input()), b = exportComposition(saved, 'B'), c = exportComposition(saved, 'C');
    assert.equal(b.readiness, 'pending_integration');
    assert.ok('composition' in b);
    if (b.composition && b.assetAuthorization) {
        OutfitCompositionSchema.parse(b.composition);
        assert.ok(b.composition.items.every(i => i.resourceId === null));
        assert.ok(b.assetAuthorization.every(a => a.authorized === false));
    }
    assert.ok('publicationDraft' in c);
    if (c.publicationDraft) {
        assert.equal(c.publicationDraft.sourceMark, 'D_COMPOSITION');
        assert.deepEqual(c.publicationDraft.mediaResourceIds, []);
        assert.equal(c.publicationDraft.coverResourceId, null);
        assert.equal(c.publicationDraft.requestedVisibility, 'private');
    }
    assert.throws(() => exportComposition({ ...saved, snapshot: { ...saved.snapshot, items: [{ ...saved.snapshot.items[0], source: 'wardrobe' }] } }, 'B'));
});
test('D04 failed writes do not return saved results and migration flag prevents real DB calls', async () => {
    const { repo } = memoryRepo();
    repo.insert = async () => { throw Error('failure'); };
    await assert.rejects(() => compositionService(repo).create('A', input()));
    const before = process.env.COMPOSITIONS_DB_READY;
    delete process.env.COMPOSITIONS_DB_READY;
    try {
        assert.throws(requireDatabaseReady);
    }
    finally {
        if (before !== undefined)
            process.env.COMPOSITIONS_DB_READY = before;
    }
});
test('D04 saving does not change reset meaning or lose server identity on undo/redo', () => {
    let state = editor();
    const id = randomUUID();
    state = reduce(state, { type: 'persisted', baseline: savedBaseline(state.document, id) });
    assert.equal(isEditorDirty(state), false);
    state = reduce(state, { type: 'undo' });
    assert.equal(state.document.compositionId, id);
    state = reduce(state, { type: 'redo' });
    assert.equal(state.document.compositionId, id);
    assert.equal(isEditorDirty(state), false);
    state = reduce(state, { type: 'reset' });
    assert.equal(currentCanvas(state).items.length, 0);
    assert.ok(isEditorDirty(state));
    assert.equal(state.document.compositionId, id);
});
test('D04 REST PostgreSQL timestamps normalize offsets and asset network status never discards layout', async () => {
    const { service, rows } = memoryRepo();
    const saved = await service.create('A', input());
    rows[0].created_at = rows[0].created_at.replace('Z', '+00:00');
    rows[0].updated_at = rows[0].updated_at.replace('Z', '+00:00');
    assert.match((await service.get('A', saved.compositionId)).createdAt, /Z$/);
    const result = hydrateComposition(saved, wardrobe, { [saved.snapshot.items[0].itemId]: 'network_error' });
    assert.equal(result.issues[0].status, 'network_error');
    assert.equal(result.document.canvases['canvas-1'].items.length, 3);
    const revoked = { ...wardrobe, assets: wardrobe.assets.map(a => a.itemId === saved.snapshot.items[0].itemId ? { ...a, status: 'revoked' as const } : a) };
    assert.equal(hydrateComposition(saved, revoked, { [saved.snapshot.items[0].itemId]: 'available' }).issues[0].status, 'forbidden');
});
import { readFileSync } from 'node:fs';
test('D04 offline mock files validate contracts and remain explicit non-persistence examples', () => {
    const fixture = (name: string) => JSON.parse(readFileSync(new URL('../mocks/d04/' + name + '.json', import.meta.url), 'utf8'));
    const savedFixture = fixture('saved-composition');
    assert.equal(savedFixture.mock, true);
    const saved = SavedCompositionSchema.parse(savedFixture.data);
    assert.deepEqual(fixture('export-b').data, exportComposition(saved, 'B'));
    assert.deepEqual(fixture('export-c-draft').data, exportComposition(saved, 'C'));
    assert.equal(saved.snapshot.cover.resourceId, null);
});
test('D04 new blank draft is not marked as a saved work', () => {
    const state = editor(), blank = createEditorState(wardrobe.ownerUserId, wardrobe.assets);
    const next = reduce(state, { type: 'load', document: blank.document, assets: wardrobe.assets });
    assert.equal(next.saved, null);
    assert.equal(next.document.compositionId, null);
    assert.equal(isEditorDirty(next), false);
});
