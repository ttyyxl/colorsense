import test from "node:test";
import assert from "node:assert/strict";
import { createEditorState, currentCanvas, editorReducer as reduce, normalizeRotation, pointerRotation, boundedTransform } from "../src/lib/composition/editor.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
const data = await demoWardrobeProvider.load(new AbortController().signal);
function setup() {
  let state = createEditorState(data.ownerUserId, data.assets);
  for (const category of ["top", "bottom"]) state = reduce(state, {type:"select",asset:data.assets.find((asset)=>asset.category===category)!});
  return state;
}
test("pointer rotation uses center and starting angle, crossing wrap without jumps", () => {
  assert.equal(pointerRotation(10,{x:100,y:100},{x:100,y:0},{x:200,y:100}),100);
  assert.equal(pointerRotation(0,{x:0,y:0},{x:1,y:0},{x:0,y:-10}),-90);
  assert.equal(normalizeRotation(190),-170); assert.equal(normalizeRotation(-190),170);
  assert.equal(normalizeRotation(720),0); assert.equal(normalizeRotation(180),-180);
  assert.equal(pointerRotation(42,{x:0,y:0},{x:0,y:10},{x:0,y:0}),42);
});
test("15 and 45 degree shortcuts, reset, undo and redo preserve all other item fields", () => {
  let state=setup(); const item=currentCanvas(state).items[0], other=currentCanvas(state).items[1];
  for (const delta of [15,-15,45,-45]) {
    const before=state; const source=currentCanvas(state).items[0];
    state=reduce(state,{type:"transform",itemId:item.itemId,rotation:source.rotation+delta});
    const result=currentCanvas(state).items[0];
    assert.equal(result.rotation,normalizeRotation(source.rotation+delta));
    assert.deepEqual({...result,rotation:source.rotation},source);
    assert.deepEqual(currentCanvas(state).items[1],other);
    assert.deepEqual(reduce(state,{type:"undo"}).document,before.document);
  }
  state=reduce(state,{type:"transform",itemId:item.itemId,rotation:0}); assert.equal(currentCanvas(state).items[0].rotation,0);
  const saved=state.document; state=reduce(state,{type:"undo"}); assert.notEqual(currentCanvas(state).items[0].rotation,0);
  state=reduce(state,{type:"redo"}); assert.deepEqual(state.document,saved);
});
test("locked rotation rejected, non-finite rejected, one continuous gesture commits once", () => {
  let state=setup(); const item=currentCanvas(state).items[0];
  const locked=reduce(state,{type:"lock",itemId:item.itemId});
  assert.equal(reduce(locked,{type:"transform",itemId:item.itemId,rotation:40}).document,locked.document);
  assert.equal(reduce(state,{type:"transform",itemId:item.itemId,rotation:NaN}),state);
  const before=state.past.length;
  let preview=item;
  for(let angle=0;angle<120;angle++) preview=boundedTransform(item,{rotation:angle});
  assert.equal(state.past.length,before);
  state=reduce(state,{type:"transform",itemId:item.itemId,rotation:preview.rotation});
  assert.equal(state.past.length,before+1);
  assert.equal(currentCanvas(state).items[0].rotation,119);
});
test("background resource reservation remains null for browser-only previews", () => {
  let state=setup(); assert.equal(currentCanvas(state).backgroundResourceId,null);
  state=reduce(state,{type:"background",file:new File(["mock"],"mock.png",{type:"image/png"})});
  assert.equal(currentCanvas(state).backgroundResourceId,null);
  state=reduce(state,{type:"color",color:"#112233"}); assert.equal(currentCanvas(state).backgroundImagePreview,null);
  assert.equal(currentCanvas(state).backgroundResourceId,null);
});
