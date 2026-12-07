"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, RefreshCw, Sparkles, Star, XCircle } from "lucide-react";
import {
  cancelGenerationTask,
  createGenerationTask,
  getGenerationTask,
  listGenerationTasks,
  regenerateGenerationTaskItem,
  setGenerationTaskCover,
  updateGenerationTaskItem,
} from "@/lib/client/generation-tasks";
import {
  canCancelTask,
  isTerminalTaskStatus,
  taskProgress,
  type CropSettings,
  type GenerationTask,
  type GenerationTaskItem,
} from "@/lib/generation-task";
import {
  CROP_ASPECTS,
  canRegenerateItem,
  cropAspectRatio,
  cropImageStyle,
  moveSelectedItem,
  orderedResultItems,
  resolveCoverItem,
} from "@/lib/result-management";
import type { CreationParams } from "@/lib/create-parameters";

interface GenerationTaskPanelProps {
  diagnosisId: string | null;
  params: CreationParams;
}

const STATUS_LABEL: Record<string, string> = {
  queued: "排队中",
  running: "生成中",
  succeeded: "已完成",
  partial: "部分成功",
  failed: "生成失败",
  cancelled: "已取消",
  pending: "等待中",
};

interface ItemCardProps {
  item: GenerationTaskItem;
  isCover: boolean;
  busy: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onPatch: (patch: { selected?: boolean; crop?: CropSettings | null }) => void;
  onCover: () => void;
  onMove: (direction: "up" | "down") => void;
  onRegenerate: () => void;
}

function ItemCard({ item, isCover, busy, canMoveUp, canMoveDown, onPatch, onCover, onMove, onRegenerate }: ItemCardProps) {
  const succeeded = item.status === "succeeded";
  const crop = item.crop ?? null;

  return (
    <div className={`overflow-hidden rounded-xl border bg-white/70 ${isCover ? "border-[#181698]" : "border-[#81bfe9]/25"}`}>
      <div className="relative w-full overflow-hidden bg-[#eef6ff]" style={{ aspectRatio: cropAspectRatio(crop) }}>
        {item.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.imageUrl}
            alt={`生成结果 ${item.position}`}
            className="absolute inset-0 h-full w-full object-cover transition-transform"
            style={cropImageStyle(crop)}
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center px-2 text-center text-[11px] text-slate-400">
            {item.status === "failed" ? "生成失败" : item.status === "cancelled" ? "已取消" : "生成中"}
          </span>
        )}
        {isCover && (
          <span className="absolute left-1.5 top-1.5 rounded-full bg-[#181698] px-2 py-0.5 text-[10px] font-semibold text-white">
            封面
          </span>
        )}
      </div>

      <div className="space-y-2 px-2 py-2">
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>#{item.position} · {STATUS_LABEL[item.status] ?? item.status}</span>
          {item.regenerateCount > 0 && <span>重生 {item.regenerateCount} 次</span>}
        </div>

        {succeeded && (
          <>
            <div className="flex items-center gap-1.5">
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={item.selected}
                  disabled={busy}
                  onChange={(event) => onPatch({ selected: event.target.checked })}
                />
                选图
              </label>
              <button
                type="button"
                onClick={onCover}
                disabled={busy}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${
                  isCover ? "border-[#181698] text-[#181698]" : "border-slate-200 text-slate-500 hover:border-[#578af4]"
                }`}
              >
                <Star className="h-3 w-3" />封面
              </button>
              <button
                type="button"
                onClick={onRegenerate}
                disabled={busy || !canRegenerateItem(item)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 hover:border-[#578af4] disabled:opacity-40"
              >
                <RefreshCw className="h-3 w-3" />重生
              </button>
              {item.selected && (
                <span className="ml-auto flex items-center gap-0.5">
                  <button type="button" onClick={() => onMove("up")} disabled={busy || !canMoveUp} className="rounded border border-slate-200 p-0.5 text-slate-500 disabled:opacity-30" aria-label="上移">
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => onMove("down")} disabled={busy || !canMoveDown} className="rounded border border-slate-200 p-0.5 text-slate-500 disabled:opacity-30" aria-label="下移">
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={crop?.aspect ?? "3:4"}
                disabled={busy}
                onChange={(event) => onPatch({ crop: { aspect: event.target.value as CropSettings["aspect"], zoom: crop?.zoom ?? 1 } })}
                className="w-full rounded-md border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-600"
                aria-label="裁剪比例"
              >
                {CROP_ASPECTS.map((aspect) => (
                  <option key={aspect} value={aspect}>{aspect}</option>
                ))}
              </select>
              <input
                type="range"
                min={1}
                max={2}
                step={0.1}
                value={crop?.zoom ?? 1}
                disabled={busy}
                onChange={(event) => onPatch({ crop: { aspect: crop?.aspect ?? "3:4", zoom: Number(event.target.value) } })}
                className="w-full accent-[#181698]"
                aria-label="裁剪缩放"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * B04 异步生成 + B05 结果管理：确认后创建唯一任务，轮询逐图状态；
 * 支持选图、排序、封面、裁剪视图与单张重生。
 */
export function GenerationTaskPanel({ diagnosisId, params }: GenerationTaskPanelProps) {
  const [task, setTask] = useState<GenerationTask | null>(null);
  const [items, setItems] = useState<GenerationTaskItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const applyTask = useCallback((next: GenerationTask, nextItems: GenerationTaskItem[]) => {
    setTask(next);
    setItems(nextItems);
  }, []);

  // 刷新/重进恢复：优先恢复最近一个未结束任务。
  useEffect(() => {
    let cancelled = false;
    listGenerationTasks()
      .then(async (tasks) => {
        const active = tasks.find((item) => !isTerminalTaskStatus(item.status)) ?? tasks[0];
        if (!active || cancelled) return;
        const detail = await getGenerationTask(active.id);
        if (detail && !cancelled) applyTask(detail.task, detail.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [applyTask]);

  // 轮询未结束任务。
  useEffect(() => {
    if (!task || isTerminalTaskStatus(task.status)) return;
    const timer = setTimeout(async () => {
      const detail = await getGenerationTask(task.id);
      if (detail) applyTask(detail.task, detail.items);
    }, 2000);
    return () => clearTimeout(timer);
  }, [task, applyTask]);

  async function handleGenerate() {
    if (!diagnosisId) {
      setNotice("请先选择一条可用的诊断记录。");
      return;
    }
    setSubmitting(true);
    setNotice("");
    const created = await createGenerationTask({
      diagnosisId,
      requestKey: crypto.randomUUID(),
      params,
    });
    setSubmitting(false);
    if (!created) {
      setNotice("任务创建失败，请确认数据库迁移已执行后重试。");
      return;
    }
    applyTask(created.task, created.items);
  }

  async function handleCancel() {
    if (!task) return;
    const next = await cancelGenerationTask(task.id);
    if (!next) {
      setNotice("取消失败：任务可能已开始生成。");
      return;
    }
    setTask(next);
    setNotice("任务已取消，额度已退回。");
  }

  async function handlePatch(item: GenerationTaskItem, patch: { selected?: boolean; crop?: CropSettings | null }) {
    if (!task) return;
    setBusy(true);
    const next = await updateGenerationTaskItem(task.id, item.id, patch);
    setBusy(false);
    if (!next) {
      setNotice("保存失败，请稍后重试。");
      return;
    }
    applyTask(next.task, next.items);
  }

  async function handleCover(item: GenerationTaskItem) {
    if (!task) return;
    const next = await setGenerationTaskCover(task.id, task.coverItemId === item.id ? null : item.id);
    if (next) applyTask(next.task, next.items);
  }

  async function handleMove(item: GenerationTaskItem, direction: "up" | "down") {
    if (!task) return;
    const updates = moveSelectedItem(items, item.id, direction);
    if (!updates) return;
    setBusy(true);
    let latest: { task: GenerationTask; items: GenerationTaskItem[] } | null = null;
    for (const update of updates) {
      const response = await updateGenerationTaskItem(task.id, update.id, { sortOrder: update.sortOrder });
      if (response) latest = response;
    }
    setBusy(false);
    if (latest) applyTask(latest.task, latest.items);
  }

  async function handleRegenerate(item: GenerationTaskItem) {
    if (!task) return;
    if (!window.confirm("单张重生会消耗 1 点额度，原图仍保留在任务记录中。确定重生吗？")) return;
    setBusy(true);
    const next = await regenerateGenerationTaskItem(task.id, item.id);
    setBusy(false);
    if (!next) {
      setNotice("重生失败，请稍后重试。");
      return;
    }
    applyTask(next.task, next.items);
  }

  const progress = task ? taskProgress(task) : null;
  const cancellable = task ? canCancelTask(task.status, task.startedAt) : false;
  const cover = task ? resolveCoverItem(items, task.coverItemId) : null;
  const selectedCount = items.filter((item) => item.selected && item.status === "succeeded").length;
  const orderedSelected = orderedResultItems(items).filter((item) => item.selected);
  const displayItems = task && isTerminalTaskStatus(task.status) && orderedSelected.length > 0
    ? orderedResultItems(items)
    : items;

  return (
    <div className="rounded-2xl border border-[#81bfe9]/25 bg-white/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#181698]">按参数生成（异步任务）</h3>
          <p className="mt-0.5 text-[11px] text-slate-400">
            确认后创建唯一任务，逐张生成；失败图片不计费，刷新后可恢复进度。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {cancellable && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              <XCircle className="h-3.5 w-3.5" />取消任务
            </button>
          )}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={submitting || !diagnosisId}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2320b8] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            确认生成 {params.quantity} 张（预计 {params.quantity} 点）
          </button>
        </div>
      </div>

      {notice && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-700">{notice}</p>}

      {task && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              状态：{STATUS_LABEL[task.status] ?? task.status}
              {progress ? ` · ${progress.done}/${progress.total}（${progress.percent}%）` : ""}
            </span>
            <span>
              已选 {selectedCount} 张{cover ? ` · 封面 #${cover.position}` : ""} · 实际扣费 {task.quotaConsumed} 点
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e6eefc]">
            <div
              className="h-full rounded-full bg-[#578af4] transition-all"
              style={{ width: `${progress?.percent ?? 0}%` }}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {displayItems.map((item) => {
              const selected = orderedSelected.findIndex((entry) => entry.id === item.id);
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  isCover={task.coverItemId === item.id}
                  busy={busy}
                  canMoveUp={selected > 0}
                  canMoveDown={selected >= 0 && selected < orderedSelected.length - 1}
                  onPatch={(patch) => handlePatch(item, patch)}
                  onCover={() => handleCover(item)}
                  onMove={(direction) => handleMove(item, direction)}
                  onRegenerate={() => handleRegenerate(item)}
                />
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            未设置封面时默认使用第一张选中图；裁剪只影响展示，不修改原图。
          </p>
        </div>
      )}
    </div>
  );
}
