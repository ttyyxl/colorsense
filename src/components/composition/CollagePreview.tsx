"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import styles from "./StudioTools.module.css";
import { RotateCw } from "lucide-react";
import { GarmentImage } from "./GarmentImage";
import { CANVAS, type Selection } from "@/lib/composition/selection";
import { boundedTransform, pointerRotation, logicalDelta, type CanvasItem, type EditorAction, type CanvasDocument } from "@/lib/composition/editor";
import type { GarmentVisual } from "@/lib/composition/demo-assets";
import { useCanvasBackground } from "./useCanvasBackground";
import { showCanvasGuide } from "@/lib/composition/studio-ui";

export function CollagePreview({ selection, visuals, canvasId, canvas, selectedItemId, dispatch, rotationPreview, gestureEpoch = 0, backgroundChosen = false }: {
  selection: Selection; visuals: Readonly<Record<string, GarmentVisual>>; canvasId: string;
  rotationPreview?: { itemId: string; rotation: number } | null;
  gestureEpoch?: number; backgroundChosen?: boolean;
  canvas: CanvasDocument; selectedItemId: string | null; dispatch: (action: EditorAction) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointerId: number; item: CanvasItem; x: number; y: number; width: number; height: number; mode: "move" | "scale" | "rotate"; center: { x: number; y: number } } | null>(null);
  const draftRef = useRef<CanvasItem | null>(null);
  const [draft, setDraft] = useState<CanvasItem | null>(null);
  const background = useCanvasBackground(canvas.backgroundImagePreview);
  const [failedBackground, setFailedBackground] = useState<string | null>(null);
  useLayoutEffect(() => {
    gesture.current = null;
    draftRef.current = null;
    setDraft(null);
  }, [gestureEpoch]);
  useEffect(() => {
    const node = surface.current;
    if (!node) return;
    const cancel = () => {
      if (!gesture.current) return;
      gesture.current = null;
      draftRef.current = null;
      setDraft(null);
    };
    const observer = new ResizeObserver(cancel);
    observer.observe(node);
    window.addEventListener("resize", cancel);
    return () => { observer.disconnect(); window.removeEventListener("resize", cancel); };
  }, []);
  function start(event: PointerEvent<HTMLElement>, item: CanvasItem, mode: "move" | "scale" | "rotate" = "move") {
    if (event.button !== 0) return;
    event.stopPropagation();
    dispatch({ type: "focus", itemId: item.itemId });
    if (item.locked || !surface.current) return;
    const bounds = surface.current.getBoundingClientRect();
    gesture.current = { pointerId: event.pointerId, item, x: event.clientX, y: event.clientY, width: bounds.width, height: bounds.height, mode, center: { x: bounds.left + item.x / CANVAS.width * bounds.width, y: bounds.top + item.y / CANVAS.height * bounds.height } };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    const delta = logicalDelta(event.clientX - g.x, event.clientY - g.y, g);
    const next = boundedTransform(g.item, g.mode === "rotate"
      ? { rotation: pointerRotation(g.item.rotation, g.center, { x: g.x, y: g.y }, { x: event.clientX, y: event.clientY }) }
      : g.mode === "scale" ? { scale: g.item.scale + 2 * (delta.x + delta.y) / (g.item.width + g.item.height) }
      : { x: g.item.x + delta.x, y: g.item.y + delta.y });
    draftRef.current = next; setDraft(next);
  }
  function finish(event: PointerEvent<HTMLElement>, cancel = false) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    const draft = draftRef.current;
    if (!cancel && draft) dispatch({ type: "transform", itemId: draft.itemId, x: draft.x, y: draft.y, scale: draft.scale, rotation: draft.rotation });
    gesture.current = null; draftRef.current = null; setDraft(null);
  }
  return (
    <section aria-label="服装拼贴画布" className={styles.canvasWell}>
      <div className="mb-3 flex justify-between text-[10px] tracking-wider text-[#5877a0]"><span>CANVAS 01 · 自由拼贴</span><span>点击选中 · 拖动调整</span></div>
      <div ref={surface} data-testid="collage-canvas" data-canvas-id={canvasId}
        onPointerDown={() => dispatch({ type: "focus", itemId: null })}
        className={styles.canvas}
        style={{ aspectRatio: CANVAS.width + " / " + CANVAS.height, backgroundColor: canvas.backgroundColor }}>
        {background && failedBackground !== background && (
          // 本地临时预览，不发送到Next图片优化服务。
          // eslint-disable-next-line @next/next/no-img-element
          <img src={background} alt="本地画布背景" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" onError={() => setFailedBackground(background)} />
        )}
        {showCanvasGuide(canvas, backgroundChosen) && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center text-[#5877a0]"><h2 className="text-xl">好搭配，从一件开始</h2><p className="mt-3 text-sm">从衣橱选择服装，再自由调整位置和大小</p></div>}
        {canvas.items.filter((item) => item.visible).map((original) => {
          const item = draft?.itemId === original.itemId ? draft : rotationPreview?.itemId === original.itemId && selectedItemId === original.itemId ? { ...original, rotation: rotationPreview.rotation } : original;
          const asset = selection[item.category]!;
          const selected = selectedItemId === item.itemId;
          return <div key={item.itemId} role="button" tabIndex={0} aria-label={asset.name + (item.locked ? "，已锁定" : "，点击编辑")}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); dispatch({ type: "focus", itemId: item.itemId }); } }}
            onPointerDown={(event) => start(event, original)} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event, true)}
            data-testid={"canvas-" + item.category} data-item-id={item.itemId} data-x={item.x} data-y={item.y} data-scale={item.scale} data-rotation={item.rotation} data-locked={item.locked}
            className={"absolute select-none outline-offset-2 " + (selected ? "outline outline-2 outline-[#578af4] " : "") + (item.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing")}
            style={{ left: item.x / CANVAS.width * 100 + "%", top: item.y / CANVAS.height * 100 + "%", width: item.width * item.scale / CANVAS.width * 100 + "%", height: item.height * item.scale / CANVAS.height * 100 + "%", transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`, zIndex: item.zIndex, touchAction: item.locked ? "auto" : "none" }}>
            <div className="pointer-events-none h-full w-full"><GarmentImage name={asset.name} visual={item.resourceId ? visuals[item.resourceId] : undefined} eager /></div>
            {item.ownership !== "owned" && <span className="pointer-events-none absolute bottom-0 right-0 rounded-full bg-white/95 px-2 py-1 text-[10px] text-[#426dab]">{item.ownership === "unknown" ? "拥有状态待确认" : "未拥有"}</span>}
            {selected && !item.locked && <button type="button" aria-label="拖动旋转服装" className="absolute -right-3 -top-3 flex h-10 w-10 touch-none items-center justify-center rounded-full border border-[#b8c8d8] bg-white/95 text-[#587697] shadow-sm" onPointerDown={(event) => start(event, original, "rotate")} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)}><RotateCw className="h-4 w-4" /></button>}
            {selected && !item.locked && <button type="button" aria-label="拖动缩放服装" className="absolute -bottom-2 -right-2 h-6 w-6 touch-none rounded-full border-2 border-white bg-[#578af4] shadow" onPointerDown={(event) => start(event, original, "scale")} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)} />}
          </div>;
        })}
      </div>
      {background && failedBackground === background && <p role="alert" className="mt-2 text-xs text-amber-700">背景图片无法解码，已显示纯色背景，请移除或重新选择图片。</p>}
      <p className="mt-3 text-[10px] text-[#6481a3]">服装保持原始比例</p>
    </section>
  );
}
