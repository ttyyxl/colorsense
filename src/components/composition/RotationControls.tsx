"use client";
import { useRef, useState } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import { normalizeRotation, type CanvasItem, type EditorAction } from "@/lib/composition/editor";

export function RotationControls({ item, dispatch, onPreview }: {
  item: CanvasItem; dispatch: (action: EditorAction) => void;
  onPreview: (value: { itemId: string; rotation: number } | null) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  function finish(cancel = false) {
    if (!cancel && pending.current !== null) dispatch({ type: "transform", itemId: item.itemId, rotation: pending.current });
    pending.current = null; setDraft(null); onPreview(null);
  }
  const rotate = (rotation: number) => dispatch({ type: "transform", itemId: item.itemId, rotation });
  return <fieldset disabled={item.locked} className="mt-4 border-t border-white/80 pt-3 disabled:opacity-40">
    <legend className="sr-only">旋转服装</legend>
    <div className="flex items-center justify-between text-[11px] text-[#6d8199]"><span>旋转 · 顺时针为正</span><output className="font-mono">{Math.round(draft ?? item.rotation)}°</output></div>
    <input aria-label="旋转角度" type="range" min={-180} max={180} step={1} value={draft ?? item.rotation}
      className="my-2 h-10 w-full accent-[#7897b7]" onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onChange={(event) => { const rotation = normalizeRotation(Number(event.target.value)); pending.current = rotation; setDraft(rotation); onPreview({ itemId: item.itemId, rotation }); }}
      onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onKeyUp={() => finish()} onBlur={() => finish()} />
    <div className="grid grid-cols-4 gap-1.5">{[-45, -15, 15, 45].map((delta) => <button type="button" key={delta} aria-label={`旋转${delta > 0 ? '+' : ''}${delta}度`} onClick={() => rotate(item.rotation + delta)} className="flex min-h-10 items-center justify-center gap-1 rounded-lg bg-white/85 text-[11px]">{delta < 0 ? <RotateCcw className="h-3 w-3" /> : <RotateCw className="h-3 w-3" />}{Math.abs(delta)}°</button>)}</div>
    <button type="button" onClick={() => rotate(0)} className="mt-2 min-h-10 w-full rounded-lg text-[11px] text-[#657e99]">角度归零</button>
  </fieldset>;
}
