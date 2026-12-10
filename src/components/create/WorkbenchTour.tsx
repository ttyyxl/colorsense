"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";

/**
 * 创作工作台首次使用引导：遮罩高亮 + 气泡 tooltip，分步介绍关键按钮和区域。
 * 以 uid 为维度持久化，每个用户只自动触发一次；完成/跳过都写入标记。
 */

interface TourStep {
  /** DOM 查找器：不传则为全屏介绍页，不挖洞。 */
  target?: string;
  title: string;
  description: string;
  /** 高亮框的内边距（像素）。 */
  padding?: number;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: "欢迎来到创作工作台",
    description:
      "这里能完成从选素材、写文案到发布分发的全套流程。接下来几步会快速介绍关键功能，随时可以跳过。",
  },
  {
    target: "[data-tour-step='mode-tabs']",
    title: "选择创作模式",
    description: "普通图文适合快速发布穿搭灵感；AI 形象图卡会先读取你的季型诊断，再生成风格化图片。两种模式随时切换，素材和文案不会丢。",
  },
  {
    target: "[data-tour-step='material-tabs']",
    title: "挑选创作素材",
    description: "可以从衣橱挑单品、手动上传本地图片、或直接用虚拟配色方案。最多选 9 张，适合做图文笔记的内容基底。",
  },
  {
    target: "[data-tour-step='generate-copy']",
    title: "一键生成平台文案",
    description: "点「文案生成」会按当前素材和参数，为 5 个平台分别生成标题、正文和话题。之后可以逐个平台微调，也可以直接用站内社区版本。",
  },
  {
    target: "[data-tour-step='publish-to-community']",
    title: "发布到美学社区",
    description: "点「图文发布到社区」，当前的文案、标题、话题和图片会自动带入社区发布页，确认后提交审核即可。",
  },
  {
    target: "[data-tour-step='distribute']",
    title: "一键分发到外部平台",
    description: "小红书、朋友圈、抖音、微博目前没有自动发布接口，但这里可以一键复制文案、打包图片并打开官方发布入口，做到接近一键的准备动作。",
  },
  {
    target: "[data-tour-step='save-draft']",
    title: "随时保存草稿",
    description: "没写完？点「保存草稿」存下来，下次从「我的草稿」继续。草稿会记住你当前的模式、素材、文案和 AI 参数。",
  },
  {
    title: "准备好开始了",
    description: "引导结束！以后想再看一遍，点右上角的「帮助」按钮即可。祝创作愉快 ✨",
  },
];

const STORAGE_PREFIX = "colorsense:create:tour-seen";

function storageKeyFor(uid: string | null | undefined): string {
  return `${STORAGE_PREFIX}:${uid ?? "anonymous"}`;
}

interface Rect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** 根据目标位置和 viewport 尺寸，决定气泡放置方向与坐标。 */
function computeTooltipPosition(rect: Rect | null, vw: number, vh: number): {
  top: number;
  left: number;
  placement: "top" | "bottom";
  width: number;
} {
  if (!rect) {
    return { top: Math.max(60, vh * 0.35), left: Math.max(24, vw * 0.08), placement: "bottom", width: Math.min(420, vw - 48) };
  }
  const GAP = 14;
  const tooltipW = Math.min(420, Math.max(280, vw - 48));
  const fitsBottom = rect.bottom + GAP + 120 < vh;
  const placement: "top" | "bottom" = fitsBottom ? "bottom" : "top";
  const top = placement === "bottom" ? rect.bottom + GAP : Math.max(12, rect.top - 140);
  const left = Math.min(Math.max(24, rect.left + rect.width / 2 - tooltipW / 2), vw - tooltipW - 24);
  return { top, left, placement, width: tooltipW };
}

interface WorkbenchTourProps {
  /** 用户标识，用于按用户持久化；不传则对所有匿名用户共用一份标记。 */
  uid?: string | null;
  /** 外部手动触发重新显示引导。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function WorkbenchTour({ uid, open, onOpenChange }: WorkbenchTourProps) {
  const [index, setIndex] = useState(0);
  const [autoOpened, setAutoOpened] = useState(false);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const rafRef = useRef<number | null>(null);

  const manualOpen = open ?? false;

  const shouldAutoOpen = useMemo(() => {
    if (manualOpen) return false;
    if (typeof window === "undefined") return false;
    if (autoOpened) return false;
    try {
      return !window.localStorage.getItem(storageKeyFor(uid));
    } catch {
      return false;
    }
  }, [uid, manualOpen, autoOpened]);

  const visible = manualOpen || shouldAutoOpen;

  const markSeen = useCallback(() => {
    try {
      window.localStorage.setItem(storageKeyFor(uid), Date.now().toString());
    } catch {
      // 存储不可用时静默降级
    }
  }, [uid]);

  const close = useCallback(() => {
    markSeen();
    setAutoOpened(false);
    onOpenChange?.(false);
  }, [markSeen, onOpenChange]);

  // 自动首次触发
  useEffect(() => {
    if (shouldAutoOpen) {
      setAutoOpened(true);
      setIndex(0);
    }
  }, [shouldAutoOpen]);

  // 手动打开重置到第一步
  useEffect(() => {
    if (manualOpen) {
      setIndex(0);
    }
  }, [manualOpen]);

  // 每步切换后重新定位高亮框
  const locate = useCallback((step: TourStep) => {
    if (typeof window === "undefined") return;
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    if (!step.target) {
      setTargetRect(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(step.target);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setTargetRect({
      top: r.top,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    });
  }, []);

  useEffect(() => {
    if (!visible) return;
    const step = TOUR_STEPS[index];
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => locate(step));
    const onResize = () => locate(step);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [visible, index, locate]);

  if (!visible || typeof window === "undefined") return null;

  const step = TOUR_STEPS[index];
  const padding = step.padding ?? 8;
  const tooltip = computeTooltipPosition(targetRect, viewport.w, viewport.h);

  const isLast = index === TOUR_STEPS.length - 1;
  const isFirst = index === 0;

  // 遮罩层：用四层 box-shadow 在高亮框四周挖空 + 覆盖其余区域
  const overlayStyle = targetRect
    ? {
        position: "fixed" as const,
        inset: 0,
        pointerEvents: "none" as const,
        zIndex: 9998,
        background: "rgba(15, 23, 42, 0.55)",
        boxShadow: [
          `inset 0 0 0 ${targetRect.top}px rgba(15, 23, 42, 0.55)`,
          `inset 0 0 0 ${viewport.h - targetRect.bottom}px rgba(15, 23, 42, 0.55)`,
          `inset 0 0 0 ${targetRect.left}px rgba(15, 23, 42, 0.55)`,
          `inset 0 0 0 ${viewport.w - targetRect.right}px rgba(15, 23, 42, 0.55)`,
        ].join(", "),
      }
    : {
        position: "fixed" as const,
        inset: 0,
        pointerEvents: "none" as const,
        zIndex: 9998,
        background: "rgba(15, 23, 42, 0.55)",
      };

  const highlightStyle = targetRect
    ? {
        position: "fixed" as const,
        top: targetRect.top - padding,
        left: targetRect.left - padding,
        width: targetRect.width + padding * 2,
        height: targetRect.height + padding * 2,
        borderRadius: 14,
        border: "2px solid #ffd86b",
        boxShadow: "0 0 0 2px rgba(255, 216, 107, 0.35), 0 8px 24px rgba(0,0,0,0.25)",
        pointerEvents: "none" as const,
        zIndex: 9999,
        animation: "tour-pulse 2s ease-in-out infinite",
      }
    : null;

  return (
    <>
      <style>{`
        @keyframes tour-pulse {
          0%, 100% { box-shadow: 0 0 0 2px rgba(255,216,107,0.35), 0 8px 24px rgba(0,0,0,0.25); }
          50% { box-shadow: 0 0 0 6px rgba(255,216,107,0.15), 0 8px 24px rgba(0,0,0,0.25); }
        }
      `}</style>

      <div style={overlayStyle} />
      {highlightStyle && <div style={highlightStyle} />}

      {/* tooltip 气泡 */}
      <div
        role="dialog"
        aria-label={`引导 ${index + 1} / ${TOUR_STEPS.length}`}
        style={{
          position: "fixed",
          top: tooltip.top,
          left: tooltip.left,
          width: tooltip.width,
          zIndex: 10000,
          pointerEvents: "auto",
        }}
        className="rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-slate-200"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#181698] text-white">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {index + 1} / {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="关闭引导"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <h3 className="mt-3 text-base font-bold text-slate-800">{step.title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.description}</p>

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={close}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            跳过引导
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              disabled={isFirst}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />上一步
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={close}
                className="rounded-xl bg-[#181698] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2320b8]"
              >
                开始创作
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded-xl bg-[#181698] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2320b8]"
              >
                下一步<ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 进度指示 */}
        <div className="mt-3 flex items-center gap-1">
          {TOUR_STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1 flex-1 rounded-full ${i === index ? "bg-[#181698]" : i < index ? "bg-[#181698]/40" : "bg-slate-200"}`}
            />
          ))}
        </div>
      </div>
    </>
  );
}
