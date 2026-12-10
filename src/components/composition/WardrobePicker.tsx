"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Shirt } from "lucide-react";
import { CategorySchema } from "@/lib/shared/compositions";
import { CATEGORY_LABELS, filterAssets, type Category, type SourceFilter, type Selection } from "@/lib/composition/selection";
import type { WardrobeSnapshot } from "@/lib/composition/demo-assets";
import { GarmentImage } from "./GarmentImage";

const SOURCES: { value: SourceFilter; label: string }[] = [
  { value: "all", label: "全部单品" }, { value: "owned", label: "已拥有" }, { value: "wishlist", label: "心愿清单" },
];

const PAGE_SIZE = 4;

export function WardrobePicker({ wardrobe, category, filter, selection, onCategory, onFilter, onSelect }: {
  wardrobe: WardrobeSnapshot; category: Category; filter: SourceFilter; selection: Selection;
  onCategory: (value: Category) => void; onFilter: (value: SourceFilter) => void;
  onSelect: (asset: WardrobeSnapshot["assets"][number]) => void;
}) {
  const strip = useRef<HTMLUListElement>(null);
  const [page, setPage] = useState(0);
  const items = filterAssets(wardrobe.assets, category, filter);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleItems = items.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  function changeCategory(value: Category) {
    setPage(0);
    onCategory(value);
  }
  function changeFilter(value: SourceFilter) {
    setPage(0);
    onFilter(value);
  }
  function scroll(direction: number) {
    strip.current?.scrollBy({ left: direction * 300, behavior: "smooth" });
  }
  return (
    <section aria-label="衣橱选衣" className="wardrobe-picker min-w-0">
      <div className="wardrobe-header flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold tracking-[.22em] text-[#8b9bad]">YOUR WARDROBE</p>
          <h2 className="mt-1 text-lg font-semibold text-[#24324b]">换一件，发现新的可能</h2>
        </div>
        <div aria-label="衣橱来源筛选" className="wardrobe-sources flex rounded-full bg-[#eaf0f5] p-1">
          {SOURCES.map((source) => (
            <button key={source.value} type="button" aria-pressed={filter === source.value}
              onClick={() => changeFilter(source.value)}
              className={"rounded-full px-3 py-2 text-xs transition sm:px-4 " + (filter === source.value ? "bg-white font-semibold text-[#25395a] shadow-sm" : "text-[#788697] hover:text-[#25395a]")}>
              {source.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-5 flex min-w-0 items-center justify-between gap-2">
        <div aria-label="服装类别" className="wardrobe-categories flex min-w-0 gap-4 overflow-x-auto pb-2 sm:gap-6">
          {CategorySchema.options.map((value) => (
            <button key={value} type="button" onClick={() => changeCategory(value)} aria-pressed={category === value}
              className={"shrink-0 border-b-2 pb-2 text-sm transition " + (category === value ? "border-[#578af4] font-semibold text-[#25395a]" : "border-transparent text-[#8c97a5] hover:text-[#25395a]")}>
              {CATEGORY_LABELS[value]}
            </button>
          ))}
        </div>
        <div className="wardrobe-arrows hidden shrink-0 gap-1 pb-4 sm:flex">
          <button type="button" aria-label="向左查看服装" onClick={() => scroll(-1)} className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><ArrowLeft className="h-4 w-4" /></button>
          <button type="button" aria-label="向右查看服装" onClick={() => scroll(1)} className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><ArrowRight className="h-4 w-4" /></button>
        </div>
      </div>
      {items.length ? (
        <ul key={category + ":" + filter + ":" + currentPage} ref={strip}
          data-rows={Math.min(2, Math.ceil(visibleItems.length / 2))}
          aria-label={CATEGORY_LABELS[category] + "单品列表"} tabIndex={0}
          className="wardrobe-items mt-2 flex snap-x snap-proximity gap-3 overflow-x-auto overscroll-x-contain pb-4 focus-visible:outline-offset-2">
          {items.map((asset, index) => {
            const selected = selection[category]?.itemId === asset.itemId;
            const isOnCurrentDesktopPage = index >= currentPage * PAGE_SIZE && index < (currentPage + 1) * PAGE_SIZE;
            return (
              <li key={asset.itemId} data-page-visible={isOnCurrentDesktopPage ? "true" : "false"} className="wardrobe-item w-[136px] shrink-0 snap-start sm:w-[148px]">
                <button type="button" data-testid={"asset-" + asset.itemId} aria-pressed={selected}
                  disabled={asset.status !== "active"} onClick={() => onSelect(asset)}
                  className={"group w-full rounded-[20px] p-2 text-left transition focus-visible:outline-[#578af4] disabled:opacity-40 " + (selected ? "bg-[#e7eef6] ring-1 ring-[#789bc4]" : "bg-[#f0f1ef] hover:bg-[#e7ecee]")}>
                  <span className="wardrobe-image relative block h-[145px] p-2 sm:h-[160px]">
                    <GarmentImage name={asset.name} visual={asset.resourceId ? wardrobe.visuals[asset.resourceId] : undefined} />
                    {selected && <span className="absolute right-0 top-0 rounded-full bg-[#54789e] p-1 text-white"><Check className="h-3 w-3" aria-hidden="true" /><span className="sr-only">已选择</span></span>}
                  </span>
                  <span className="mt-1 block truncate px-1 text-xs font-medium text-[#465367]">{asset.name}</span>
                  <span className="mt-1 block px-1 pb-1 text-[10px] text-[#949da7]">
                    {asset.status !== "active" ? "素材已失效" : asset.ownership === "wishlist" ? <span className="text-[#a47b60]">心愿单品 · 未拥有</span> : asset.ownership === "owned" ? "已拥有" : asset.ownership === "virtual" ? "虚拟单品 · 未拥有" : "拥有状态待确认"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div role="status" className="wardrobe-empty mt-3 flex min-h-44 flex-col items-center justify-center rounded-[20px] bg-[#f0f2f3] px-4 text-center">
          <Shirt className="mb-3 h-7 w-7 text-[#a4aeb9]" aria-hidden="true" />
          <p className="text-sm text-slate-600">{wardrobe.assets.length === 0 ? "衣橱暂时还是空的" : "这个分类暂无符合筛选的单品"}</p>
          <p className="mt-2 text-xs text-slate-400">试试其他分类或切换「全部单品」，画布中的搭配会保留。</p>
        </div>
      )}
      <div className="wardrobe-footer mt-1 flex shrink-0 flex-col gap-2">
        {pageCount > 1 && (
          <nav aria-label="单品分页" className="wardrobe-pagination hidden items-center justify-center gap-2">
            <button type="button" aria-label="上一页" disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#e3eaf1] bg-white/80 px-3 py-1 text-[11px] text-[#52657d] transition hover:bg-[#e7eef5] disabled:cursor-not-allowed disabled:opacity-40">
              <ArrowLeft className="h-3 w-3" aria-hidden="true" />上一页
            </button>
            <span aria-live="polite" className="min-w-10 text-center text-[11px] tabular-nums text-[#8290a2]">
              {currentPage + 1} / {pageCount}
            </span>
            <button type="button" aria-label="下一页" disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#e3eaf1] bg-white/80 px-3 py-1 text-[11px] text-[#52657d] transition hover:bg-[#e7eef5] disabled:cursor-not-allowed disabled:opacity-40">
              下一页<ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </nav>
        )}
        <p className="text-xs text-[#8b97a7]">{items.length}件{CATEGORY_LABELS[category]} · 点击替换同类单品，其他选择保持不变<span className="ml-1 sm:hidden"> · 左右滑动选衣</span></p>
      </div>
    </section>
  );
}
