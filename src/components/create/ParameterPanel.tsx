"use client";

import { Minus, Plus } from "lucide-react";
import {
  CREATION_BACKGROUNDS,
  CREATION_COMPOSITIONS,
  CREATION_MODES,
  CREATION_PLATFORMS,
  CREATION_RATIO,
  CREATION_SCENES,
  CREATION_STYLES,
  QUANTITY_MAX,
  QUANTITY_MIN,
  buildCreationDescription,
  clampQuantity,
  estimateQuota,
  type CreationOption,
  type CreationParams,
} from "@/lib/create-parameters";

interface ParameterPanelProps {
  value: CreationParams;
  onChange: (next: CreationParams) => void;
  disabled?: boolean;
}

function patch(value: CreationParams, partial: Partial<CreationParams>): CreationParams {
  return { ...value, ...partial };
}

function SelectField({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: CreationOption[];
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-500">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-xl border border-[#81bfe9]/30 bg-white/80 px-3 py-2 text-sm text-[#181698] outline-none focus:border-[#578af4] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * B02 参数与模式面板：配置、创作描述预览与预计额度。
 * 只维护配置状态，不发起任何生成请求；参数由父级随草稿持久化。
 */
export function ParameterPanel({ value, onChange, disabled = false }: ParameterPanelProps) {
  const description = buildCreationDescription(value);
  const quota = estimateQuota(value);

  return (
    <div className="mb-5 rounded-2xl border border-[#81bfe9]/25 bg-white/55 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-[#181698]">展示模式与参数</h3>
        <span className="text-[11px] text-slate-400">比例固定 {CREATION_RATIO} · 参数随草稿保存</span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CREATION_MODES.map((mode) => {
          const active = value.mode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              disabled={disabled || !mode.available}
              aria-pressed={active}
              onClick={() => onChange(patch(value, { mode: mode.id }))}
              className={`relative rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                active
                  ? "border-[#181698] bg-[#181698] text-white"
                  : "border-[#81bfe9]/30 bg-white/70 text-slate-600 hover:border-[#578af4]/50"
              } ${!mode.available ? "cursor-not-allowed opacity-50" : ""}`}
            >
              {mode.label}
              {!mode.available && (
                <span className="ml-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                  条件提供
                </span>
              )}
            </button>
          );
        })}
      </div>

      {value.mode === "real_person" && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
          真人出镜需明确人像授权；生成前会再次要求勾选同意，不会默认复用诊断照片。
        </p>
      )}

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label="场景" options={CREATION_SCENES} value={value.scene} disabled={disabled} onChange={(next) => onChange(patch(value, { scene: next }))} />
        <SelectField label="风格" options={CREATION_STYLES} value={value.style} disabled={disabled} onChange={(next) => onChange(patch(value, { style: next }))} />
        <SelectField label="背景" options={CREATION_BACKGROUNDS} value={value.background} disabled={disabled} onChange={(next) => onChange(patch(value, { background: next }))} />
        <SelectField label="构图" options={CREATION_COMPOSITIONS} value={value.composition} disabled={disabled} onChange={(next) => onChange(patch(value, { composition: next }))} />
        <SelectField label="目标平台" options={CREATION_PLATFORMS} value={value.platform} disabled={disabled} onChange={(next) => onChange(patch(value, { platform: next }))} />

        <div>
          <span className="mb-1 block text-xs font-semibold text-slate-500">图片数量</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled || value.quantity <= QUANTITY_MIN}
              onClick={() => onChange(patch(value, { quantity: clampQuantity(value.quantity - 1) }))}
              className="rounded-lg border border-[#81bfe9]/30 bg-white p-1.5 text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="减少数量"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[3rem] text-center text-sm font-bold text-[#181698]">
              {value.quantity} 张
            </span>
            <button
              type="button"
              disabled={disabled || value.quantity >= QUANTITY_MAX}
              onClick={() => onChange(patch(value, { quantity: clampQuantity(value.quantity + 1) }))}
              className="rounded-lg border border-[#81bfe9]/30 bg-white p-1.5 text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="增加数量"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <span className="text-[11px] text-slate-400">1–6 张，默认 3</span>
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-xl bg-[#eef6ff]/70 px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#181698]">创作描述预览</span>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#181698]">
            预计额度 {quota} 点
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{description}</p>
        <p className="mt-1.5 text-[11px] text-slate-400">
          以上为提交前预览，未确认不会创建生成任务。
        </p>
      </div>
    </div>
  );
}
