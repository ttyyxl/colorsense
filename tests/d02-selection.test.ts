import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { CompositionItemSchema, WardrobeAssetMockSchema, CategorySchema, type WardrobeAssetMock } from "../src/lib/shared/compositions.ts";
import { demoWardrobeProvider, type WardrobeProvider } from "../src/lib/composition/demo-assets.ts";
import { CANVAS, canvasItems, createStudioState, filterAssets, studioReducer } from "../src/lib/composition/selection.ts";

async function data() { return demoWardrobeProvider.load(new AbortController().signal); }
function asset(category: WardrobeAssetMock["category"], suffix = "1"): WardrobeAssetMock {
  return {
    itemId: "mock-" + category + suffix, ownerUserId: "mock-user-1", name: category,
    category, resourceId: "mock-resource-" + category + suffix, ownership: "owned", status: "active",
  };
}
const initial = () => createStudioState("mock-user-1");

test("provider validates all fixtures, reuses D01 IDs and covers every category", async () => {
  const snapshot = await data();
  assert.equal(snapshot.mode, "demo");
  assert.equal(snapshot.ownerUserId, "mock-user-1");
  z.array(WardrobeAssetMockSchema).parse(snapshot.assets);
  assert.deepEqual(new Set(snapshot.assets.map((entry) => entry.category)), new Set(CategorySchema.options));
  assert.ok(snapshot.assets.some((entry) => entry.itemId === "mock-item-top" && entry.resourceId === "mock-resource-top"));
  assert.ok(snapshot.assets.some((entry) => entry.itemId === "mock-item-bottom" && entry.ownership === "wishlist"));
  for (const entry of snapshot.assets) {
    if (!entry.resourceId) continue;
    const visual = snapshot.visuals[entry.resourceId];
    assert.ok(visual.src.startsWith("/mock/d02/"));
    assert.match(readFileSync(new URL("../public" + visual.src, import.meta.url), "utf8"), /<svg/);
  }
});

test("provider can be replaced without changing selection logic, supports empty data and cancellation", async () => {
  const empty: WardrobeProvider = { async load() { return { mode: "demo", ownerUserId: "mock-empty", assets: [], visuals: {} }; } };
  const snapshot = await empty.load(new AbortController().signal);
  assert.deepEqual(filterAssets(snapshot.assets, "top", "all"), []);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(demoWardrobeProvider.load(controller.signal));
  const first = await data();
  first.assets[0].name = "changed by consumer";
  assert.notEqual((await data()).assets[0].name, "changed by consumer");
});

test("selecting a category replaces only that category and never mutates prior state", () => {
  const top = asset("top");
  const bottom = asset("bottom");
  let state = studioReducer(initial(), { type: "select", asset: top });
  state = studioReducer(state, { type: "select", asset: bottom });
  const before = state;
  state = studioReducer(state, { type: "select", asset: asset("top", "2") });
  assert.equal(state.canvases["canvas-1"].top?.itemId, "mock-top2");
  assert.equal(state.canvases["canvas-1"].bottom?.itemId, bottom.itemId);
  assert.equal(before.canvases["canvas-1"].top?.itemId, top.itemId);
  assert.equal(canvasItems(state.canvases["canvas-1"]).length, 2);
});

test("category and source changes preserve the canvas and keep wishlist distinct", async () => {
  const snapshot = await data();
  let state = studioReducer(initial(), { type: "select", asset: snapshot.assets[1] });
  const originalCanvas = state.canvases["canvas-1"];
  state = studioReducer(state, { type: "category", category: "bag" });
  state = studioReducer(state, { type: "filter", filter: "owned" });
  assert.equal(state.category, "bag");
  assert.equal(state.filter, "owned");
  assert.equal(state.canvases["canvas-1"], originalCanvas);
  assert.equal(state.canvases["canvas-1"].bottom?.ownership, "wishlist");
  const tops = filterAssets(snapshot.assets, "top", "owned");
  assert.ok(tops.length > 0 && tops.every((entry) => entry.ownership === "owned"));
  assert.ok(filterAssets(snapshot.assets, "bottom", "wishlist").every((entry) => entry.ownership === "wishlist"));
  const unknown = snapshot.assets.find((entry) => entry.ownership === "unknown")!;
  assert.ok(!filterAssets([unknown], unknown.category, "owned").length);
  assert.ok(filterAssets([unknown], unknown.category, "all").length);
  const virtual = { ...unknown, ownership: "virtual" as const };
  assert.ok(!filterAssets([virtual], virtual.category, "owned").length);
  assert.ok(!filterAssets([virtual], virtual.category, "wishlist").length);
  assert.equal(filterAssets([virtual], virtual.category, "all").length, 1);
});

test("dress replacement requires confirmation, preserves accessories and supports cancellation", () => {
  let state = initial();
  for (const category of ["top", "bottom", "outerwear", "shoes", "bag", "accessories"] as const) {
    state = studioReducer(state, { type: "select", asset: asset(category) });
  }
  const originalCanvas = state.canvases["canvas-1"];
  const pending = studioReducer(state, { type: "select", asset: asset("dress") });
  assert.ok(pending.pending);
  assert.equal(pending.canvases["canvas-1"], originalCanvas);
  assert.equal(studioReducer(pending, { type: "cancel" }).canvases["canvas-1"], originalCanvas);
  const dressed = studioReducer(pending, { type: "confirm" });
  assert.equal(dressed.pending, null);
  assert.equal(dressed.canvases["canvas-1"].top, undefined);
  assert.equal(dressed.canvases["canvas-1"].bottom, undefined);
  assert.ok(dressed.canvases["canvas-1"].dress);
  assert.ok(dressed.canvases["canvas-1"].outerwear && dressed.canvases["canvas-1"].bag);
  const topPending = studioReducer(dressed, { type: "select", asset: asset("top") });
  assert.ok(topPending.pending);
  const separated = studioReducer(topPending, { type: "confirm" });
  assert.equal(separated.canvases["canvas-1"].dress, undefined);
  assert.ok(separated.canvases["canvas-1"].top);
  assert.ok(separated.canvases["canvas-1"].shoes);
});

test("invalid ownership/expired assets cannot be added and missing images remain representable", () => {
  const state = initial();
  assert.equal(studioReducer(state, { type: "select", asset: { ...asset("top"), ownerUserId: "other" } }), state);
  assert.equal(studioReducer(state, { type: "select", asset: { ...asset("top"), status: "revoked" } }), state);
  const missing = studioReducer(state, { type: "select", asset: { ...asset("accessories"), resourceId: null, ownership: "unknown" } });
  assert.equal(canvasItems(missing.canvases["canvas-1"])[0].resourceId, null);
});

test("canvas layout validates against unchanged D01 elements and isolates future canvases", () => {
  const state = { ...initial(), canvases: { "canvas-1": {}, "canvas-2": { bottom: asset("bottom") } } };
  const next = studioReducer(state, { type: "select", asset: asset("top") });
  assert.equal(next.canvases["canvas-2"], state.canvases["canvas-2"]);
  const items = canvasItems(next.canvases["canvas-1"]);
  assert.ok(z.array(CompositionItemSchema).safeParse(items).success);
  assert.equal(items[0].scale, 1);
  assert.ok(items[0].x < CANVAS.width && items[0].y < CANVAS.height);
  assert.equal(createStudioState("mock-user-1").canvases["canvas-1"].top, undefined);
});
