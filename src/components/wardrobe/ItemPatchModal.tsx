"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { getAuthToken } from "@/lib/client/api";
import {
  ACCESSORY_MATERIALS,
  CLOTHING_MATERIALS_BY_THICKNESS,
  SEASON_TAGS,
  SEASON_TAG_LABELS,
  WARDROBE_THICKNESS,
  WARDROBE_THICKNESS_LABELS,
  isClothingCategory,
  thicknessOfMaterial,
  type WardrobeItem,
} from "@/lib/wardrobe-types";

interface ItemPatchModalProps {
  item: WardrobeItem;
  onClose: () => void;
  onSaved: () => void;
}

/** 老数据补录：补全适穿天气与材质（PATCH /api/wardrobe/{id}）。 */
export function ItemPatchModal({ item, onClose, onSaved }: ItemPatchModalProps) {
  const [seasonTag, setSeasonTag] = useState<string[]>(item.seasonTag);
  const [material, setMaterial] = useState<string>(item.material ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const clothing = isClothingCategory(item.category);
  const materialThickness = thicknessOfMaterial(material);

  /** 适穿天气多选切换：「四季通用」与具体季节互斥，避免语义重复。 */
  function toggleSeasonTag(value: string) {
    setSeasonTag((prev) => {
      if (value === "universal") {
        return prev.includes("universal") ? prev.filter((tag) => tag !== "universal") : ["universal"];
      }
      const rest = prev.filter((tag) => tag !== "universal");
      return rest.includes(value) ? rest.filter((tag) => tag !== value) : [...rest, value];
    });
  }

  async function handleSave() {
    setError("");
    if (seasonTag.length === 0) {
      setError("请选择适穿天气（可多选）。");
      return;
    }
    if (clothing && !material) {
      setError("服装类请选择材质。");
      return;
    }

    setSaving(true);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/wardrobe/${item.id}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ seasonTag, material }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "保存失败，请稍后重试。");
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-indigo-50 to-white px-5 py-4">
          <h2 className="text-lg font-bold text-slate-950">补录衣物信息</h2>
          <p className="mt-1 truncate text-sm text-slate-500">{item.name}</p>
        </div>

        <div className="grid gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-600">
              适穿天气
              <span className="ml-1 font-normal text-slate-400">可多选</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {SEASON_TAGS.map((value) => {
                const active = seasonTag.includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => toggleSeasonTag(value)}
                    disabled={saving}
                    className={`rounded-full border px-4 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      active
                        ? "border-indigo-600 bg-indigo-600 font-semibold text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50"
                    }`}
                  >
                    {SEASON_TAG_LABELS[value]}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">
              材质
              {clothing && <span className="ml-0.5 font-normal text-rose-500">*</span>}
            </span>
            {clothing ? (
              <select
                value={material}
                onChange={(event) => setMaterial(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                disabled={saving}
              >
                <option value="" disabled>
                  请选择材质
                </option>
                {WARDROBE_THICKNESS.map((thickness) => (
                  <optgroup key={thickness} label={WARDROBE_THICKNESS_LABELS[thickness]}>
                    {CLOTHING_MATERIALS_BY_THICKNESS[thickness].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <select
                value={material}
                onChange={(event) => setMaterial(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                disabled={saving}
              >
                <option value="">选填（不映射薄厚）</option>
                {ACCESSORY_MATERIALS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            )}
            {materialThickness && (
              <span className="text-xs text-slate-500">{`薄厚：${WARDROBE_THICKNESS_LABELS[materialThickness]}`}</span>
            )}
          </label>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> 保存中…
                </>
              ) : (
                "保存"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
