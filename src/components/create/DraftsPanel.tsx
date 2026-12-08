"use client";

import { useEffect } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import type { DraftSummary } from "@/lib/creation-draft-schema";

interface DraftsPanelProps {
  open: boolean;
  loading: boolean;
  error?: boolean;
  drafts: DraftSummary[];
  onClose: () => void;
  onLoad: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
}

const MODE_LABEL: Record<DraftSummary["mode"], string> = {
  manual: "普通图文",
  ai: "AI 形象图卡",
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function DraftsPanel({ open, loading, error = false, drafts, onClose, onLoad, onDelete, onNew }: DraftsPanelProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-8" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#181698]">我的草稿</h2>
            <p className="mt-1 text-xs text-slate-400">私人草稿仅自己可见，不会发布到社区。</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          {loading && (
            <p className="flex items-center gap-2 py-8 text-center text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />正在读取草稿...
            </p>
          )}
          {!loading && drafts.length === 0 && (
            <p className={`py-10 text-center text-sm ${error ? "text-rose-600" : "text-slate-400"}`}>
              {error
                ? "草稿服务暂不可用（数据库表可能尚未创建），当前仍可继续创作。"
                : "还没有草稿，创作时点击「保存草稿」即可随时回来继续。"}
            </p>
          )}
          {!loading &&
            drafts.map((draft) => (
              <div
                key={draft.id}
                className="group flex items-start gap-3 rounded-2xl border border-[#81bfe9]/20 bg-white/70 p-4 transition hover:border-[#578af4]/50"
              >
                <button type="button" onClick={() => onLoad(draft.id)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[#eef6ff] px-2 py-0.5 text-[11px] font-semibold text-[#181698]">
                      {MODE_LABEL[draft.mode]}
                    </span>
                    <span className="truncate text-sm font-semibold text-slate-700">
                      {draft.title || "未命名草稿"}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-500">
                    {draft.preview || "（无文案）"}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">{formatTime(draft.updatedAt)}</p>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(draft.id)}
                  className="shrink-0 rounded-lg p-2 text-slate-300 transition hover:bg-red-50 hover:text-red-500"
                  aria-label="删除草稿"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onNew}
            className="inline-flex items-center gap-2 rounded-xl bg-[#181698] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2320b8]"
          >
            <Plus className="h-4 w-4" />新建空白草稿
          </button>
        </div>
      </div>
    </div>
  );
}
