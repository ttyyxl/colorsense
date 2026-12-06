"use client";

import { useState } from "react";
import { CANVAS } from "@/lib/composition/selection";
import { validateBackgroundFile } from "@/lib/composition/background";
import type { CanvasDocument, EditorAction } from "@/lib/composition/editor";

const COLORS = [["蓝白", CANVAS.background], ["米白", "#F5F3EF"], ["奶油", "#F4EAD5"], ["浅灰", "#E7E9EB"], ["雾蓝", "#DCE8EE"], ["淡紫", "#E9E1EF"], ["浅绿", "#DFE9DF"]];
export function BackgroundSettings({ canvas, dispatch }: { canvas: CanvasDocument; dispatch: (action: EditorAction) => void }) {
  const [error, setError] = useState<string | null>(null);
  return <details className="mt-5 border-t border-slate-100 pt-4"><summary className="cursor-pointer text-sm font-medium">画布背景</summary>
    <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-100 bg-[#f8fafc] p-2"><span style={{ backgroundColor: canvas.backgroundColor }} className="h-8 w-8 shrink-0 rounded-lg border border-white shadow-sm" /><span className="truncate text-[11px] text-slate-500">{canvas.backgroundImagePreview ? "图片背景 · 画布内预览" : "纯色背景"}</span></div>
    <div className="mt-3 flex flex-wrap gap-2">{COLORS.map(([name, color]) => <button key={color} type="button" aria-label={name + "背景"} aria-pressed={!canvas.backgroundImagePreview && canvas.backgroundColor === color} onClick={() => dispatch({ type: "color", color })} style={{ backgroundColor: color }} className="h-10 w-10 rounded-full border border-white shadow-sm aria-pressed:ring-2 aria-pressed:ring-[#7596b9] aria-pressed:ring-offset-2" title={name} />)}</div>
    <label className="mt-3 flex items-center justify-between text-xs">自定义颜色 <input aria-label="自定义背景颜色" type="color" value={canvas.backgroundColor} onChange={(event) => dispatch({ type: "color", color: event.target.value })} /></label>
    <p className="mt-1 text-[10px] text-slate-500">当前颜色：{canvas.backgroundColor}</p>
    <label className="mt-3 block text-xs">本地背景图片<input className="mt-2 block w-full text-[11px] text-slate-500 file:mr-2 file:rounded-lg file:border-0 file:bg-[#edf3f8] file:px-3 file:py-3 file:text-[#587492]" aria-label="选择背景图片" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
      if (!file) return;
      const invalid = validateBackgroundFile(file); setError(invalid);
      if (!invalid) dispatch({ type: "background", file });
    }} /></label>
    <p className="mt-2 break-all text-[11px] text-slate-500">{canvas.backgroundImagePreview?.name ?? "未选择背景图片"} · JPG / PNG / WebP，最大8MB，仅浏览器预览</p>
    {error && <p role="alert" className="mt-2 text-xs text-amber-700">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-3 text-xs"><button type="button" disabled={!canvas.backgroundImagePreview} onClick={() => dispatch({ type: "background", file: null })} className="min-h-10 rounded-lg px-2 disabled:opacity-40">移除图片 / 切回纯色</button><button type="button" onClick={() => dispatch({ type: "color", color: CANVAS.background })} className="min-h-10 rounded-lg px-2">恢复默认背景</button></div>
  </details>;
}
