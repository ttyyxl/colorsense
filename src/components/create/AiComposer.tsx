"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";
import { StyleImageCard } from "@/components/StyleImageCard";
import { ParameterPanel } from "@/components/create/ParameterPanel";
import { GenerationTaskPanel } from "@/components/create/GenerationTaskPanel";
import { listUserDiagnoses } from "@/lib/client/diagnoses";
import { filterGeneratableDiagnoses, selectInitialDiagnosis } from "@/lib/create-workbench";
import { SEASONS } from "@/lib/seasons";
import type { CreationParams } from "@/lib/create-parameters";
import type { Diagnosis } from "@/lib/types";

interface AiComposerProps {
  /** 仅在 AI 标签页激活时才加载诊断记录，避免进入工作台就请求所有资源。 */
  active: boolean;
  preferredDiagnosisId?: string;
  /** 选中态由父组件持有，便于工作台保存/载入草稿时读写。 */
  selectedId: string | null;
  onSelectedIdChange: (id: string | null) => void;
  /** B02 参数由工作台持有，随草稿保存/载入。 */
  params: CreationParams;
  onParamsChange: (next: CreationParams) => void;
  onSwitchToManual: () => void;
}

/**
 * AI 形象图卡模式：复用现有 StyleImageCard（含缓存、付费请求防重、照片同意与错误处理）。
 * B02 参数面板只做配置与预览，同步图卡仍为固定六联色卡。
 */
export function AiComposer({
  active,
  preferredDiagnosisId,
  selectedId,
  onSelectedIdChange,
  params,
  onParamsChange,
  onSwitchToManual,
}: AiComposerProps) {
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [records, setRecords] = useState<Diagnosis[]>([]);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!active || state !== "idle" || startedRef.current) return;
    // 用 ref 标记已发起请求：React 18 StrictMode 会挂载-卸载-重挂载，
    // 旧的 cancelled 标记会把唯一在途的响应丢弃，导致页面永远停留在加载态。
    startedRef.current = true;
    setState("loading");
    if (process.env.NODE_ENV !== "production") {
      console.info("[create] 开始读取诊断记录");
    }
    listUserDiagnoses()
      .then((list) => {
        if (process.env.NODE_ENV !== "production") {
          console.info("[create] 诊断记录返回", { total: list.length });
        }
        const usable = filterGeneratableDiagnoses(list);
        setRecords(usable);
        // 仅在父组件尚未指定选中项时自动选择（入口 query 或草稿载入已指定则不覆盖）。
        if (!selectedId) {
          const selection = selectInitialDiagnosis(usable, preferredDiagnosisId);
          onSelectedIdChange(selection.diagnosis?.id ?? null);
        }
        setState("ready");
      })
      .catch((error) => {
        console.warn("[create] 读取诊断记录失败", error);
        setState("error");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, state]);

  function retryLoad() {
    startedRef.current = false;
    setState("idle");
  }

  const selected = useMemo(
    () => records.find((item) => item.id === selectedId) ?? records[0] ?? null,
    [records, selectedId],
  );

  // 入口/草稿指定的诊断不可用（已删除或需重拍）时提示，但不阻断自由选择。
  const preferredMissing =
    state === "ready" &&
    Boolean(preferredDiagnosisId) &&
    records.length > 0 &&
    !records.some((record) => record.id === preferredDiagnosisId);

  if (state === "idle" || state === "loading") {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-[#81bfe9]/20 bg-white/60 px-5 py-8 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />正在读取诊断记录...
      </p>
    );
  }

  if (state === "error") {
    return (
      <div className="rounded-2xl border border-[#81bfe9]/20 bg-white/60 px-5 py-8 text-sm text-slate-500">
        <p>诊断记录读取失败，你仍可使用普通图文模式自由创作。</p>
        <button
          type="button"
          onClick={retryLoad}
          className="mt-3 rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-sm font-semibold text-[#181698] hover:bg-[#eef6ff]"
        >
          重试
        </button>
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="space-y-4 rounded-2xl border border-dashed border-[#81bfe9]/35 bg-white/60 px-5 py-8 text-center">
        <p className="text-sm text-slate-500">完成一次季型诊断后，即可生成个人形象分析图卡。</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/upload" className="inline-flex items-center gap-2 rounded-xl bg-[#181698] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2320b8]">
            <Sparkles className="h-4 w-4" />去诊断
          </Link>
          <button
            type="button"
            onClick={onSwitchToManual}
            className="rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-sm font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            先用普通图文创作
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ParameterPanel value={params} onChange={onParamsChange} />
      <div className="rounded-2xl border border-[#81bfe9]/20 bg-white/60 p-4">
        <label htmlFor="create-diagnosis" className="mb-2 block text-sm font-semibold text-slate-700">选择诊断记录</label>
        <select
          id="create-diagnosis"
          value={selected.id}
          onChange={(event) => onSelectedIdChange(event.target.value)}
          className="w-full rounded-xl border border-[#81bfe9]/25 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#578af4]"
        >
          {records.map((record) => (
            <option key={record.id} value={record.id}>
              {SEASONS[record.seasonType]?.name ?? record.seasonType} · {new Date(record.createdAt).toLocaleDateString("zh-CN")}
            </option>
          ))}
        </select>
        {preferredMissing && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
            入口指定的诊断记录不可用（可能已删除或需要重拍），已为你选择其他可用记录。
          </p>
        )}
        <p className="mt-2 text-xs text-slate-400">生成由你点击触发，不会自动发起付费请求；图片为 AI 生成内容。</p>
      </div>
      <GenerationTaskPanel diagnosisId={selected.id} params={params} />
      <StyleImageCard key={selected.id} diagnosis={selected} />
    </div>
  );
}
