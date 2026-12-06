import test from "node:test";
import assert from "node:assert/strict";
import { createEditorState, currentCanvas, editorReducer as reduce, HISTORY_LIMIT, isEditorDirty, logicalDelta, MAX_SCALE, MIN_SCALE } from "../src/lib/composition/editor.ts";
import { createBackgroundPreview, validateBackgroundFile, MAX_BACKGROUND_BYTES } from "../src/lib/composition/background.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
import { CompositionItemSchema } from "../src/lib/shared/compositions.ts";

const data = await demoWardrobeProvider.load(new AbortController().signal);
function setup() {
  let state = createEditorState(data.ownerUserId, data.assets);
  for (const category of ["top", "bottom", "shoes"]) state = reduce(state, { type: "select", asset: data.assets.find((asset) => asset.category === category)! });
  return state;
}
test("logical coordinates are stable across desktop/mobile display dimensions", () => {
  assert.deepEqual(logicalDelta(40, 50, { width: 400, height: 500 }), { x: 108, y: 135 });
  assert.deepEqual(logicalDelta(20, 25, { width: 200, height: 250 }), { x: 108, y: 135 });
});
test("drag commits one position, bounded scale preserves ratio and D01 compatibility", () => {
  const state = setup(), item = currentCanvas(state).items[0];
  const moved = reduce(state, { type: "transform", itemId: item.itemId, x: 200, y: 300, scale: 1.5 });
  const result = currentCanvas(moved).items.find((entry) => entry.itemId === item.itemId)!;
  assert.equal(result.x, 200); assert.equal(result.y, 300); assert.equal(result.scale, 1.5);
  assert.equal(result.width / result.height, item.width / item.height);
  CompositionItemSchema.parse(result);
  assert.equal(moved.past.length, state.past.length + 1);
  assert.deepEqual(currentCanvas(reduce(moved, { type: "undo" })), currentCanvas(state));
  for (const [scale, expected] of [[100, MAX_SCALE], [-1, MIN_SCALE]]) assert.equal(currentCanvas(reduce(state, { type: "transform", itemId: item.itemId, scale })).items[0].scale, expected);
  assert.equal(reduce(state, { type: "transform", itemId: item.itemId, x: NaN }), state);
});
test("layer actions produce contiguous correct order", () => {
  let state = setup(); const id = currentCanvas(state).items[0].itemId;
  const order = () => [...currentCanvas(state).items].sort((a,b) => a.zIndex - b.zIndex).map((item) => item.itemId);
  state = reduce(state, { type: "layer", itemId: id, direction: "top" }); assert.equal(order().at(-1), id);
  state = reduce(state, { type: "layer", itemId: id, direction: "down" }); assert.equal(order()[1], id);
  state = reduce(state, { type: "layer", itemId: id, direction: "bottom" }); assert.equal(order()[0], id);
  state = reduce(state, { type: "layer", itemId: id, direction: "up" }); assert.equal(order()[1], id);
  assert.deepEqual(currentCanvas(state).items.map((item) => item.zIndex), [1,2,3]);
});
test("locked items resist transforms, layers, removal and wardrobe replacement until unlocked", () => {
  let state = setup(); const item = currentCanvas(state).items.find((entry) => entry.category === "top")!;
  state = reduce(state, { type: "lock", itemId: item.itemId }); const before = state.document;
  for (const action of [{ type: "transform", itemId: item.itemId, x: 2 }, { type: "remove", itemId: item.itemId }, { type: "layer", itemId: item.itemId, direction: "top" }, { type: "select", asset: data.assets.find((asset) => asset.category === "top" && asset.itemId !== item.itemId)! }] as const) {
    state = reduce(state, action); assert.equal(state.document, before);
  }
  state = reduce(state, { type: "lock", itemId: item.itemId });
  assert.equal(currentCanvas(reduce(state, { type: "transform", itemId: item.itemId, x: 123 })).items.find((entry) => entry.itemId === item.itemId)!.x, 123);
});
test("delete undo redo, background color undo, reset and dirty semantics", () => {
  let state = setup(); const id = currentCanvas(state).items[0].itemId;
  state = reduce(state, { type: "remove", itemId: id }); assert.equal(currentCanvas(state).items.length, 2);
  state = reduce(state, { type: "undo" }); assert.equal(currentCanvas(state).items.length, 3);
  state = reduce(state, { type: "redo" }); assert.equal(currentCanvas(state).items.length, 2);
  const oldColor = currentCanvas(state).backgroundColor;
  state = reduce(state, { type: "color", color: "#DCE8EE" });
  state = reduce(state, { type: "undo" }); assert.equal(currentCanvas(state).backgroundColor, oldColor);
  assert.ok(isEditorDirty(state)); state = reduce(state, { type: "reset" }); assert.equal(isEditorDirty(state), false);
  state = reduce(state, { type: "undo" }); assert.ok(isEditorDirty(state));
});
test("history capped and redo cleared after a new edit; focus/category do not add history", () => {
  let state = setup();
  for (let index = 0; index < 60; index++) state = reduce(state, { type: "color", color: index % 2 ? "#112233" : "#445566" });
  assert.equal(state.past.length, HISTORY_LIMIT);
  state = reduce(state, { type: "undo" }); assert.equal(state.future.length, 1);
  state = reduce(state, { type: "color", color: "#AABBCC" }); assert.equal(state.future.length, 0);
  const n = state.past.length; state = reduce(state, { type: "focus", itemId: null }); state = reduce(state, { type: "category", category: "dress" }); assert.equal(state.past.length, n);
});
test("background File history supports undo and independent preview URL lifecycle without upload", () => {
  const a = new File(["demo"], "demo.png", { type: "image/png" }), b = new File(["second"], "second.webp", { type: "image/webp" });
  let state = reduce(setup(), { type: "background", file: a });
  state = reduce(state, { type: "background", file: b });
  state = reduce(state, { type: "undo" }); assert.equal(currentCanvas(state).backgroundImagePreview, a);
  const created: File[] = [], revoked: string[] = [];
  const api = { createObjectURL(file: Blob) { created.push(file as File); return "blob:demo-" + created.length; }, revokeObjectURL(url: string) { revoked.push(url); } };
  const first = createBackgroundPreview(a, api); first.dispose(); first.dispose();
  const second = createBackgroundPreview(b, api); second.dispose();
  const restored = createBackgroundPreview(a, api); restored.dispose();
  assert.deepEqual(revoked, ["blob:demo-1", "blob:demo-2", "blob:demo-3"]);
  assert.deepEqual(created, [a,b,a]);
});
test("background validates MIME, empty and oversize files", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) assert.equal(validateBackgroundFile({ type, size: MAX_BACKGROUND_BYTES }), null);
  assert.ok(validateBackgroundFile({type:"image/svg+xml",size:20}));
  assert.ok(validateBackgroundFile({type:"image/png",size:0}));
  assert.ok(validateBackgroundFile({type:"image/png",size:MAX_BACKGROUND_BYTES+1}));
});
test("replacement preserves edited layout, other categories and dress conflict confirmation", () => {
  let state = setup();
  const top = currentCanvas(state).items.find((item) => item.category === "top")!;
  state = reduce(state, { type: "transform", itemId: top.itemId, x: 321, scale: 1.4 });
  const replacement = data.assets.find((asset) => asset.category === "top" && asset.itemId !== top.itemId)!;
  state = reduce(state, { type: "select", asset: replacement });
  const result = currentCanvas(state).items.find((item) => item.category === "top")!;
  assert.equal(result.itemId, replacement.itemId); assert.equal(result.x, 321); assert.equal(result.scale, 1.4);
  assert.equal(currentCanvas(state).items.length, 3);
  state = reduce(state, { type: "select", asset: data.assets.find((asset) => asset.category === "dress")! });
  assert.ok(state.pending); assert.equal(currentCanvas(state).items.length, 3);
  state = reduce(state, { type: "confirm" });
  assert.deepEqual(new Set(currentCanvas(state).items.map((item) => item.category)), new Set(["dress", "shoes"]));
});
