"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";

/**
 * 创作工作台首次使用引导：遮罩高亮 + 气泡 tooltip，分步介绍关键按钮和区域。
 * - 每个浏览器只在首次进入时自动展示一次，之后仅能通过「帮助」手动打开。
 * - 切换步骤时自动把目标滚动到视口中间，遮罩只保留一个透明挖孔。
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
    description:
      "普通图文适合快速发布穿搭灵感；AI 形象图卡会先读取你的季型诊断，再生成风格化图片。两种模式随时切换，素材和文案不会丢。",
  },
  {
    target: "[data-tour-step='material-tabs']",
    title: "挑选创作素材",
    description:
      "可以从衣橱挑单品、手动上传本地图片、或直接用虚拟配色方案。最多选 9 张，适合做图文笔记的内容基底。",
  },
  {
    target: "[data-tour-step='generate-copy']",
    title: "一键生成平台文案",
    description:
      "点「文案生成」会按当前素材和参数，为 5 个平台分别生成标题、正文和话题。之后可以逐个平台微调，也可以直接用站内社区版本。",
  },
  {
    target: "[data-tour-step='publish-to-community']",
    title: "发布到美学社区",
    description:
      "点「图文发布到社区」，当前的文案、标题、话题和图片会自动带入社区发布页，确认后提交审核即可。",
  },
  {
    target: "[data-tour-step='distribute']",
    title: "一键分发到外部平台",
    description:
      "小红书、朋友圈、抖音、微博目前没有自动发布接口，但这里可以一键复制文案、打包图片并打开官方发布入口，做到接近一键的准备动作。",
  },
  {
    target: "[data-tour-step='save-draft']",
    title: "随时保存草稿",
    description:
      "没写完？点「保存草稿」存下来，下次从「我的草稿」继续。草稿会记住你当前的模式、素材、文案和 AI 参数。",
  },
  {
    title: "准备好开始了",
    description: "引导结束！以后想再看一遍，点右上角的「帮助」按钮即可。祝创作愉快 ✨",
  },
];

/** 仅按浏览器记录，不随登录账号变化，避免切换账号后重复弹出。 */
const STORAGE_KEY = "colorsense:create:tour-seen:v2";
const DIM = "rgba(15, 23, 42, 0.55)";

function hasSeenTour(): boolean {
  try {
    return Boolean(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // 存储不可用时视为已看过，避免每次刷新都弹
    return true;
  }
}

interface Rect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface WorkbenchTourProps {
  /** 用户标识（保留兼容）；引导标记按浏览器维度记录，不按账号区分。 */
  uid?: string | null;
  /** 外部手动触发重新显示引导。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function WorkbenchTour({ open, onOpenChange }: WorkbenchTourProps) {
  const [index, setIndex] = useState(0);
  const [autoOpened, setAutoOpened] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [tooltipHeight, setTooltipHeight] = useState(0);
  const [mounted, setMounted] = useState(false);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  const manualOpen = open ?? false;
  const visible = manualOpen || autoOpened;

  useEffect(() => {
    setMounted(true);
    setViewport({ w: window.innerWidth, h: window.innerHeight });
  }, []);

  // 首次进入自动打开，之后不再自动弹出
  useEffect(() => {
    if (!mounted || manualOpen || autoOpened) return;
    if (hasSeenTour()) return;
    setIndex(0);
    setAutoOpened(true);
  }, [mounted, manualOpen, autoOpened]);

  // 手动打开时重置到第一步
  useEffect(() => {
    if (manualOpen) setIndex(0);
  }, [manualOpen]);

  const markSeen = useCallback(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, Date.now().toString());
    } catch {
      // 忽略存储异常
    }
  }, []);

  const close = useCallback(() => {
    markSeen();
    setAutoOpened(false);
    onOpenChange?.(false);
  }, [markSeen, onOpenChange]);

  // 定位目标：先滚动到视口中间，再测量位置
  useEffect(() => {
    if (!visible || !mounted) return;
    const step = TOUR_STEPS[index];
    const timers: ReturnType<typeof setTimeout>[] = [];

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      if (!step.target) {
        setRect(null);
        return;
      }
      const el = document.querySelector<HTMLElement>(step.target);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
    };

    const start = () => {
      const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      }
      measure();
      // 平滑滚动结束后补测两次，保证高亮框跟着目标落位
      timers.push(setTimeout(measure, 280), setTimeout(measure, 620));
    };

    const raf = requestAnimationFrame(start);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);

    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [visible, index, mounted]);

  // 测量气泡高度，用于上下翻转和边界收拢
  useLayoutEffect(() => {
    if (!visible) return;
    const h = tooltipRef.current?.offsetHeight ?? 0;
    if (h && Math.abs(h - tooltipHeight) > 1) setTooltipHeight(h);
  }, [visible, index, rect, viewport.w, tooltipHeight]);

  if (!mounted || !visible || viewport.w === 0) return null;

  const step = TOUR_STEPS[index];
  const padding = step.padding ?? 8;
  const isFirst = index === 0;
  const isLast = index === TOUR_STEPS.length - 1;
  const tooltipW = Math.min(420, Math.max(280, viewport.w - 48));
  const tipH = tooltipHeight || 210;
  const GAP = 14;

  // 气泡位置：优先目标下方，空间不足则上方，再做视口边界收拢
  let tipTop: number;
  let tipLeft: number;
  if (!rect) {
    tipTop = Math.max(24, (viewport.h - tipH) / 2);
    tipLeft = Math.max(24, (viewport.w - tooltipW) / 2);
  } else {
    const below = rect.bottom + GAP;
    const above = rect.top - GAP - tipH;
    tipTop = below + tipH <= viewport.h - 12 ? below : Math.max(12, above);
    tipTop = Math.min(tipTop, viewport.h - tipH - 12);
    tipLeft = Math.min(Math.max(24, rect.left + rect.width / 2 - tooltipW / 2), viewport.w - tooltipW - 24);
  }

  const hole = rect
    ? {
        top: Math.max(0, rect.top - padding),
        left: Math.max(0, rect.left - padding),
        width: Math.min(viewport.w, rect.width + padding * 2),
        height: Math.min(viewport.h, rect.height + padding * 2),
      }
    : null;

  // 单个透明挖孔遮罩：四块互不重叠的暗层，孔内完全透明
  const dims = hole
    ? [
        { top: 0, left: 0, width: viewport.w, height: hole.top },
        { top: hole.top + hole.height, left: 0, width: viewport.w, height: Math.max(0, viewport.h - hole.top - hole.height) },
        { top: hole.top, left: 0, width: hole.left, height: hole.height },
        { top: hole.top, left: hole.left + hole.width, width: Math.max(0, viewport.w - hole.left - hole.width), height: hole.height },
      ]
    : [{ top: 0, left: 0, width: viewport.w, height: viewport.h }];

  const content = (
    <>
      <style>{`
        @keyframes tour-pulse {
          0%, 100% { box-shadow: 0 0 0 2px rgba(255,216,107,0.45), 0 10px 30px rgba(0,0,0,0.28); }
          50% { box-shadow: 0 0 0 7px rgba(255,216,107,0.18), 0 10px 30px rgba(0,0,0,0.28); }
        }
      `}</style>

      {dims.map((d, i) => (
        <div
          key={i}
          style={{
            position: "fixed",
            top: d.top,
            left: d.left,
            width: d.width,
            height: d.height,
            background: DIM,
            pointerEvents: "none",
            zIndex: 9998,
          }}
        />
      ))}

      {hole && (
        <div
          style={{
            position: "fixed",
            top: hole.top,
            left: hole.left,
            width: hole.width,
            height: hole.height,
            borderRadius: 14,
            border: "2px solid #ffd86b",
            animation: "tour-pulse 2s ease-in-out infinite",
            pointerEvents: "none",
            zIndex: 9999,
          }}
        />
      )}

      <div
        ref={tooltipRef}
        role="dialog"
        aria-label={`引导 ${index + 1} / ${TOUR_STEPS.length}`}
        style={{ position: "fixed", top: tipTop, left: tipLeft, width: tooltipW, zIndex: 10000, pointerEvents: "auto" }}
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

  return createPortal(content, document.body);
}
