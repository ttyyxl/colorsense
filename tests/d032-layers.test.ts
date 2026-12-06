import test from "node:test";
import assert from "node:assert/strict";
import { layerEntries } from "../src/lib/composition/layer-view.ts";
import { createEditorState, currentCanvas, editorReducer as reduce } from "../src/lib/composition/editor.ts";
import { demoWardrobeProvider } from "../src/lib/composition/demo-assets.ts";
const data=await demoWardrobeProvider.load(new AbortController().signal);
function setup(){ let state=createEditorState(data.ownerUserId,data.assets); for(const category of ['top','bottom','outerwear','shoes'])state=reduce(state,{type:'select',asset:data.assets.find(a=>a.category===category)!}); return state; }
test('layer projection handles 0/1/4/8/15 independent fixture items without mutating layout',()=>{
 const template=currentCanvas(setup()).items[0], asset=data.assets.find(a=>a.itemId===template.itemId)!;
 for(const count of [0,1,4,8,15]){
  const assets=Array.from({length:count},(_,i)=>({...asset,itemId:'fixture-'+i}));
  const items=assets.map((a,i)=>({...template,itemId:a.itemId,zIndex:i+1})); const before=structuredClone(items);
  const entries=layerEntries(items,assets); assert.equal(entries.length,count); assert.deepEqual(entries.map(e=>e.item.zIndex),Array.from({length:count},(_,i)=>count-i)); assert.deepEqual(items,before);
 }
});
test('selection, lock, deletion and undo remain projections of the same editor state',()=>{
 let state=setup(); const id=currentCanvas(state).items[0].itemId;
 state=reduce(state,{type:'focus',itemId:id}); assert.ok(layerEntries(currentCanvas(state).items,data.assets).some(e=>e.item.itemId===state.selectedItemId));
 state=reduce(state,{type:'lock',itemId:id}); assert.ok(layerEntries(currentCanvas(state).items,data.assets).find(e=>e.item.itemId===id)!.item.locked);
 state=reduce(state,{type:'lock',itemId:id}); assert.equal(layerEntries(currentCanvas(state).items,data.assets).find(e=>e.item.itemId===id)!.item.locked,false);
 state=reduce(state,{type:'remove',itemId:id}); assert.equal(layerEntries(currentCanvas(state).items,data.assets).length,3);
 state=reduce(state,{type:'undo'}); assert.equal(layerEntries(currentCanvas(state).items,data.assets).length,4);
 state=reduce(state,{type:'redo'}); assert.equal(layerEntries(currentCanvas(state).items,data.assets).length,3);
});
test('layer reorder updates display order and preserves transforms',()=>{
 let state=setup(); const item=currentCanvas(state).items[0];
 state=reduce(state,{type:'transform',itemId:item.itemId,x:250,y:400,scale:1.2,rotation:45});
 state=reduce(state,{type:'layer',itemId:item.itemId,direction:'top'});
 const entry=layerEntries(currentCanvas(state).items,data.assets)[0]; assert.equal(entry.item.itemId,item.itemId);assert.equal(entry.item.rotation,45);assert.equal(entry.item.scale,1.2);assert.equal(entry.item.x,250);
});
