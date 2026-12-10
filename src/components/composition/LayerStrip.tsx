"use client";
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Lock, Unlock, Trash2 } from "lucide-react";
import type { CanvasItem, EditorAction } from "@/lib/composition/editor";
import type { WardrobeSnapshot } from "@/lib/composition/demo-assets";
import { layerEntries } from "@/lib/composition/layer-view";
import { CATEGORY_LABELS } from "@/lib/composition/selection";
import { GarmentImage } from "./GarmentImage";

export function LayerStrip({ items, wardrobe, selectedItemId, onSelect, dispatch }: {
  items: readonly CanvasItem[]; wardrobe: WardrobeSnapshot; selectedItemId: string | null;
  onSelect: (itemId: string) => void; dispatch: (action: EditorAction) => void;
}) {
  const entries = layerEntries(items, wardrobe.assets);
  return <div>
    <p className="mt-2 text-[11px] leading-5 text-slate-500">{entries.length} 个图层 · 上方图层覆盖下方图层</p>
    <ul aria-label="画布图层列表" className="mt-3 space-y-2">
      {entries.map(({ item, asset }) => <li key={item.itemId} className="rounded-xl border border-[var(--glass-border)] bg-white/70 p-2">
        <button type="button" aria-pressed={selectedItemId === item.itemId} data-testid={"summary-" + item.category} data-layer-id={item.itemId} onClick={() => onSelect(item.itemId)} className="flex w-full items-center gap-2 rounded-lg p-1 text-left aria-pressed:ring-2 aria-pressed:ring-[var(--color-primary)]">
          <div className="h-12 w-12 shrink-0 rounded-lg bg-[#edf5fe] p-1"><GarmentImage name={asset.name} visual={item.resourceId ? wardrobe.visuals[item.resourceId] : undefined} compact /></div>
          <div className="min-w-0"><p className="truncate text-xs" title={asset.name}>{asset.name}</p><p className="mt-1 text-[10px] text-slate-500">{CATEGORY_LABELS[item.category]} · {item.locked ? "已锁定" : "未锁定"}</p></div>
        </button>
        <div role="group" aria-label={asset.name + "图层操作"} className="mt-2 grid grid-cols-6 gap-1">
          {([{ direction: "top", label: "置于顶层", icon: ChevronsUp }, { direction: "up", label: "上移一层", icon: ArrowUp }, { direction: "down", label: "下移一层", icon: ArrowDown }, { direction: "bottom", label: "置于底层", icon: ChevronsDown }] as const).map(({ direction, label, icon: Icon }) => <button key={direction} type="button" title={label} aria-label={asset.name + "：" + label} disabled={item.locked} onClick={() => dispatch({ type: "layer", itemId: item.itemId, direction })} className="flex items-center justify-center"><Icon className="h-3.5 w-3.5" /></button>)}
          <button type="button" title={item.locked ? "解锁" : "锁定"} aria-label={asset.name + (item.locked ? "：解锁" : "：锁定")} onClick={() => dispatch({ type: "lock", itemId: item.itemId })} className="flex items-center justify-center">{item.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}</button>
          <button type="button" title="删除" aria-label={asset.name + "：删除"} disabled={item.locked} onClick={() => dispatch({ type: "remove", itemId: item.itemId })} className="flex items-center justify-center text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      </li>)}
    </ul>
    {!entries.length && <p className="py-5 text-center text-xs leading-6 text-slate-500">还没有添加单品，从衣橱选一件开始。</p>}
  </div>;
}
