"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";

interface ImageCropperModalProps {
  imageSrc: string;
  fileName: string;
  onConfirm: (file: File) => void;
  onSkip: () => void;
  onCancel: () => void;
}

/** natural 像素坐标系下的矩形（所有选区计算统一在此坐标系，避免 object-contain 的留白偏移） */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 图片在容器内的渲染几何：用于指针坐标 ↔ natural 坐标互转 */
interface View {
  cw: number; // 容器宽
  ch: number; // 容器高
  ox: number; // 图片渲染区左上角在容器内的 x（letterbox 留白）
  oy: number;
  scale: number; // natural → 渲染的缩放比
  nw: number; // 图片 natural 宽
  nh: number; // 图片 natural 高
}

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type DragMode =
  | { type: "create" }
  | { type: "move" }
  | { type: "resize"; handle: Handle };

interface DragState {
  mode: DragMode;
  startX: number; // 起点 natural x
  startY: number; // 起点 natural y
  start: Rect; // 起始选区
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

/** 按 natural 坐标矩形裁剪原图，输出 PNG File。 */
async function cropToFile(imageSrc: string, rect: Rect, fileName: string): Promise<File> {
  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rect.w));
  canvas.height = Math.max(1, Math.round(rect.h));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 不可用");

  ctx.drawImage(
    image,
    Math.round(rect.x),
    Math.round(rect.y),
    Math.round(rect.w),
    Math.round(rect.h),
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("裁剪失败"));
        return;
      }
      resolve(new File([blob], fileName, { type: "image/png" }));
    }, "image/png");
  });
}

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** 每个控制点在选区矩形上的锚点（natural 坐标） */
function handleAnchor(sel: Rect, handle: Handle): { x: number; y: number } {
  switch (handle) {
    case "nw":
      return { x: sel.x, y: sel.y };
    case "n":
      return { x: sel.x + sel.w / 2, y: sel.y };
    case "ne":
      return { x: sel.x + sel.w, y: sel.y };
    case "e":
      return { x: sel.x + sel.w, y: sel.y + sel.h / 2 };
    case "se":
      return { x: sel.x + sel.w, y: sel.y + sel.h };
    case "s":
      return { x: sel.x + sel.w / 2, y: sel.y + sel.h };
    case "sw":
      return { x: sel.x, y: sel.y + sel.h };
    case "w":
      return { x: sel.x, y: sel.y + sel.h / 2 };
  }
}

/** 把矩形 clamp 到图片范围内，并保证最小尺寸 */
function clampRect(rect: Rect, nw: number, nh: number, min: number): Rect {
  let { x, y, w, h } = rect;
  if (x < 0) {
    w += x;
    x = 0;
  }
  if (y < 0) {
    h += y;
    y = 0;
  }
  if (x + w > nw) w = nw - x;
  if (y + h > nh) h = nh - y;
  if (w < min) w = min;
  if (h < min) h = min;
  if (x + w > nw) x = nw - w;
  if (y + h > nh) y = nh - h;
  return { x, y, w, h };
}

/** 上传前裁剪：自由框选衣物主体（拖拽画框 / 控制点缩放 / 内部平移），确认后输出裁剪图。 */
export function ImageCropperModal({ imageSrc, fileName, onConfirm, onSkip, onCancel }: ImageCropperModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [sel, setSel] = useState<Rect | null>(null);
  const [cropping, setCropping] = useState(false);
  const dragRef = useRef<DragState | null>(null);

  // 计算图片在容器内的渲染区域（object-contain 产生的 letterbox 留白），并写入 state 供渲染使用
  const measure = useCallback(() => {
    const el = containerRef.current;
    const img = imgRef.current;
    if (!el || !img || !img.naturalWidth) return;
    const rect = el.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    const scale = Math.min(cw / nw, ch / nh);
    const rw = nw * scale;
    const rh = nh * scale;
    const ox = (cw - rw) / 2;
    const oy = (ch - rh) / 2;
    setView({ cw, ch, ox, oy, scale, nw, nh });
    // 初始选区：居中 50%，留出周边空白便于用户重新框选
    setSel({ x: nw * 0.25, y: nh * 0.25, w: nw * 0.5, h: nh * 0.5 });
  }, []);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [measure]);

  // 指针坐标 → natural 坐标（clamp 到图片范围内）
  const toNatural = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      if (!view || !containerRef.current) return null;
      const rect = containerRef.current.getBoundingClientRect();
      let rx = clientX - rect.left - view.ox;
      let ry = clientY - rect.top - view.oy;
      rx = Math.max(0, Math.min(view.nw, rx / view.scale));
      ry = Math.max(0, Math.min(view.nh, ry / view.scale));
      return { x: rx, y: ry };
    },
    [view],
  );

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!view || !sel) return;
    const p = toNatural(event.clientX, event.clientY);
    if (!p) return;
    containerRef.current?.setPointerCapture(event.pointerId);

    const min = 20 / view.scale; // 渲染 20px 对应的 natural 最小尺寸
    // 命中检测：控制点命中半径 = 渲染 20px 换算成 natural（之前误写成 view.scale，导致几乎点不到）
    const hit = 20 / view.scale;
    for (const handle of HANDLES) {
      const a = handleAnchor(sel, handle);
      if (Math.abs(p.x - a.x) <= hit && Math.abs(p.y - a.y) <= hit) {
        dragRef.current = { mode: { type: "resize", handle }, startX: p.x, startY: p.y, start: sel };
        return;
      }
    }
    if (p.x >= sel.x && p.x <= sel.x + sel.w && p.y >= sel.y && p.y <= sel.y + sel.h) {
      dragRef.current = { mode: { type: "move" }, startX: p.x, startY: p.y, start: sel };
      return;
    }
    // 新建：从当前点开始
    dragRef.current = {
      mode: { type: "create" },
      startX: p.x,
      startY: p.y,
      start: { x: p.x, y: p.y, w: 0, h: 0 },
    };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || !view) return;
    const p = toNatural(event.clientX, event.clientY);
    if (!p) return;
    const min = 20 / view.scale;

    if (drag.mode.type === "move") {
      const dx = p.x - drag.startX;
      const dy = p.y - drag.startY;
      let nx = drag.start.x + dx;
      let ny = drag.start.y + dy;
      nx = Math.max(0, Math.min(view.nw - drag.start.w, nx));
      ny = Math.max(0, Math.min(view.nh - drag.start.h, ny));
      setSel({ ...drag.start, x: nx, y: ny });
      return;
    }

    if (drag.mode.type === "create") {
      const x = Math.min(drag.startX, p.x);
      const y = Math.min(drag.startY, p.y);
      const w = Math.abs(p.x - drag.startX);
      const h = Math.abs(p.y - drag.startY);
      setSel(clampRect({ x, y, w, h }, view.nw, view.nh, min));
      return;
    }

    // resize：根据 handle 调整对应边，「边缘贴光标」
    const handle = drag.mode.handle;
    let { x, y, w, h } = drag.start;
    const right = drag.start.x + drag.start.w;
    const bottom = drag.start.y + drag.start.h;
    if (handle.includes("w")) x = Math.min(p.x, right - min);
    if (handle.includes("e")) w = Math.max(min, p.x - drag.start.x);
    if (handle.includes("n")) y = Math.min(p.y, bottom - min);
    if (handle.includes("s")) h = Math.max(min, p.y - drag.start.y);
    if (handle.includes("w")) w = right - x;
    if (handle.includes("n")) h = bottom - y;
    setSel(clampRect({ x, y, w, h }, view.nw, view.nh, min));
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    containerRef.current?.releasePointerCapture(event.pointerId);
  }

  async function handleConfirm() {
    if (!sel || sel.w < 1 || sel.h < 1) return;
    setCropping(true);
    try {
      const file = await cropToFile(imageSrc, sel, fileName.replace(/\.[^.]+$/, "") + "-cropped.png");
      onConfirm(file);
    } catch {
      onSkip();
    } finally {
      setCropping(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex w-full max-w-lg flex-col gap-4 overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-xl">
        <div className="flex items-center justify-between bg-gradient-to-r from-indigo-50 to-white px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950">裁剪图片</h2>
            <p className="mt-0.5 text-xs text-slate-500">在图片上拖动框选衣物主体，可拖动边角调整</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="取消"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          ref={containerRef}
          className="relative h-96 w-full touch-none select-none overflow-hidden bg-slate-900"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={imageSrc}
            alt="待裁剪"
            onLoad={measure}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            draggable={false}
          />

          {sel && view && (
            <div
              className="absolute"
              style={{
                left: view.ox + sel.x * view.scale,
                top: view.oy + sel.y * view.scale,
                width: sel.w * view.scale,
                height: sel.h * view.scale,
                cursor: "move",
                // 选区外暗化：用 box-shadow 形成镂空遮罩，保证选区内清晰
                boxShadow: "0 0 0 9999px rgba(15,23,42,0.55)",
                border: "1.5px solid #6366f1",
              }}
            >
              {HANDLES.map((handle) => {
                const pos: React.CSSProperties = { position: "absolute", width: 14, height: 14 };
                const a = handleAnchor(sel, handle);
                pos.left = (a.x - sel.x) * view.scale - 7;
                pos.top = (a.y - sel.y) * view.scale - 7;
                pos.background = "#fff";
                pos.border = "2px solid #6366f1";
                pos.borderRadius = 9999;
                pos.boxShadow = "0 0 0 4px rgba(99,102,241,0.25)";
                pos.cursor =
                  handle === "n" || handle === "s"
                    ? "ns-resize"
                    : handle === "e" || handle === "w"
                      ? "ew-resize"
                      : handle === "ne" || handle === "sw"
                        ? "nesw-resize"
                        : "nwse-resize";
                return <div key={handle} style={pos} />;
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 pb-5">
          <button
            type="button"
            onClick={onSkip}
            disabled={cropping}
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
          >
            用原图
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={cropping || !sel}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {cropping ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> 处理中…
              </>
            ) : (
              <>
                <Check className="h-4 w-4" /> 使用裁剪图
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
