import test from "node:test";
import assert from "node:assert/strict";
import { createStudioUIState, studioUIReducer as reduce, showCanvasGuide, type StudioUIState } from "../src/lib/composition/studio-ui.ts";
import { currentCanvas, isEditorDirty } from "../src/lib/composition/editor.ts";
import { CANVAS } from "../src/lib/composition/selection.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
import { snapshotForSave } from "../src/lib/composition/persistence/mapping.ts";

const wardrobe = await demoWardrobeProvider.load(new AbortController().signal);
const setup = () => createStudioUIState(wardrobe.ownerUserId, wardrobe.assets);
const guide = (s: StudioUIState) => showCanvasGuide(currentCanvas(s), s.backgroundChoices.get(currentCanvas(s)));

test("explicit default swatch hides guide without changing document, snapshot or dirty state", () => {
  let state = setup(); const document = state.document, snapshot = snapshotForSave(document, wardrobe);
  assert.equal(guide(state), true);
  state = reduce(state, { type: "color", color: CANVAS.background });
  assert.equal(guide(state), false); assert.equal(state.document, document);
  assert.equal(isEditorDirty(state), false); assert.deepEqual(snapshotForSave(state.document, wardrobe), snapshot);
  state = reduce(state, { type: "background-default" }); assert.equal(guide(state), true);
});

test("background intent survives garment edits, deletion and history navigation", () => {
  let state = reduce(setup(), { type: "color", color: CANVAS.background });
  const asset = wardrobe.assets[0];
  state = reduce(state, { type: "select", asset });
  state = reduce(state, { type: "transform", itemId: asset.itemId, x: 320, rotation: 45 });
  state = reduce(state, { type: "remove", itemId: asset.itemId });
  assert.equal(currentCanvas(state).items.length, 0); assert.equal(guide(state), false);
  state = reduce(state, { type: "undo" }); assert.equal(currentCanvas(state).items.length, 1);
  state = reduce(state, { type: "redo" }); assert.equal(guide(state), false);
});

test("color/reset/undo/redo and local-image removal restore the matching guide", () => {
  let state = reduce(setup(), { type: "color", color: "#DFE9DF" }); assert.equal(guide(state), false);
  state = reduce(state, { type: "background-default" }); assert.equal(guide(state), true);
  state = reduce(state, { type: "undo" }); assert.equal(guide(state), false);
  state = reduce(state, { type: "redo" }); assert.equal(guide(state), true);
  state = reduce(state, { type: "background", file: new File(["image"], "test.png", { type: "image/png" }) });
  assert.equal(guide(state), false);
  state = reduce(state, { type: "background", file: null }); assert.equal(guide(state), true);
  state = reduce(state, { type: "undo" }); assert.equal(guide(state), false);
  state = reduce(state, { type: "reset" }); assert.equal(guide(state), true);
});

test("load clears session intent and default/nondefault restored backgrounds are derived from canvas", () => {
  let state = reduce(setup(), { type: "color", color: CANVAS.background });
  state = reduce(state, { type: "load", document: setup().document, assets: wardrobe.assets });
  assert.equal(guide(state), true); assert.equal(state.backgroundChoices.size, 0);
  assert.equal(showCanvasGuide({ ...currentCanvas(state), backgroundColor: "#123456" }), false);
  assert.equal(showCanvasGuide({ ...currentCanvas(state), backgroundResourceId: "future-resource" }), false);
});

test("background metadata does not retain discarded redo documents", () => {
  let state = setup();
  for (let i = 0; i < 60; i++) state = reduce(state, { type: "color", color: i % 2 ? "#123456" : "#654321" });
  assert.ok(state.backgroundChoices.size <= state.past.length + 2);
  state = reduce(state, { type: "undo" }); const discarded = currentCanvas(state);
  state = reduce(state, { type: "undo" });
  state = reduce(state, { type: "color", color: "#abcdef" });
  assert.equal(state.future.length, 0); assert.equal(state.backgroundChoices.has(discarded), false);
});
