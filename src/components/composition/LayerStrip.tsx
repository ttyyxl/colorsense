"use client";
import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import type { CanvasItem } from "@/lib/composition/editor";
import type { WardrobeSnapshot } from "@/lib/composition/demo-assets";
import { layerEntries } from "@/lib/composition/layer-view";
import { CATEGORY_LABELS } from "@/lib/composition/selection";
import { GarmentImage } from "./GarmentImage";

export function LayerStrip({ items, wardrobe, selectedItemId, onSelect }: {
  items: readonly CanvasItem[]; wardrobe: WardrobeSnapshot; selectedItemId: string | null; onSelect: (itemId: string) => void;
}) {
  const strip = useRef<HTMLUListElement>(null);
  const entries = layerEntries(items, wardrobe.assets);
  useEffect(() => {
    const node = strip.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const before = node.scrollLeft;
      const next = Math.max(0, Math.min(node.scrollWidth - node.clientWidth, before + event.deltaY));
      if (next !== before) { event.preventDefault(); node.scrollLeft = next; }
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const node = strip.current;
    const card = node?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!node || !card) return;
    const a = card.getBoundingClientRect(), b = node.getBoundingClientRect();
    if (a.left < b.left) node.scrollLeft -= b.left - a.left + 4;
    else if (a.right > b.right) node.scrollLeft += a.right - b.right + 4;
  }, [selectedItemId, items]);
  return <section aria-label="已添加单品 · 我的图层" className="mt-4 min-w-0 rounded-2xl border border-[var(--glass-border)] bg-white/60 p-3">
    <div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">已添加单品 · 我的图层 <span className="ml-1 text-xs font-normal text-slate-500">{entries.length}件</span></h2><p className="mt-1 text-[10px] text-slate-500">从前到后排列 · 点击编辑 · 左右滑动或滚轮查看</p></div>
      <div className="flex shrink-0 gap-1">{[-1, 1].map((direction) => <button key={direction} type="button" aria-label={direction < 0 ? "向左查看图层" : "向右查看图层"} disabled={!entries.length} onClick={() => strip.current?.scrollBy({ left: direction * 280, behavior: "smooth" })} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--glass-border)] bg-white text-[var(--color-primary-deep)] hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-30">{direction < 0 ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}</button>)}</div>
    </div>
    <ul ref={strip} aria-label="画布图层列表" tabIndex={0} className="mt-3 flex min-w-0 snap-x snap-proximity gap-2 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:thin]">
      {entries.map(({ item, asset }) => <li key={item.itemId} className="w-[132px] shrink-0 snap-start">
        <button type="button" aria-pressed={selectedItemId === item.itemId} data-testid={"summary-" + item.category} data-layer-id={item.itemId} onClick={() => onSelect(item.itemId)} className="h-[156px] w-full rounded-xl border border-[var(--glass-border)] bg-white/90 p-2 text-left shadow-sm transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 aria-pressed:border-[var(--color-primary)] aria-pressed:bg-[#e6f1ff]">
          <div className="relative h-20 rounded-lg bg-[#edf5fe] p-1"><GarmentImage name={asset.name} visual={item.resourceId ? wardrobe.visuals[item.resourceId] : undefined} compact />{item.locked && <Lock aria-label="已锁定" className="absolute right-1 top-1 h-4 w-4 rounded bg-white text-blue-600" />}</div>
          <p className="mt-2 truncate text-xs" title={asset.name}>{asset.name}</p><p className="mt-1 truncate text-[10px] text-slate-500">{CATEGORY_LABELS[item.category]} · {item.locked ? "已锁定" : "未锁定"}</p>
        </button>
      </li>)}
    </ul>
    {!entries.length && <p className="py-5 text-center text-xs text-slate-500">还没有添加单品，从下方衣橱选一件开始。</p>}
  </section>;
}
