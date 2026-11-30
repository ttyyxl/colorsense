"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getAuthToken } from "@/lib/client/api";
import { colorToSeason } from "@/lib/client/color-season";
import {
  ACCESSORY_MATERIALS,
  CLOTHING_MATERIALS_BY_THICKNESS,
  SEASON_TAGS,
  SEASON_TAG_LABELS,
  WARDROBE_CATEGORIES,
  WARDROBE_CATEGORY_LABELS,
  WARDROBE_THICKNESS,
  WARDROBE_THICKNESS_LABELS,
  isClothingCategory,
  thicknessOfMaterial,
  type WardrobeCategory,
  type WardrobeItem,
} from "@/lib/wardrobe-types";

// 色系（由 colorHex 实时计算）标签，用于编辑时的季型徽章
const COLOR_SEASON_LABELS: Record<string, string> = {
  spring: "春型",
  summer: "夏型",
  autumn: "秋型",
  winter: "冬型",
  universal: "通用",
};

interface ItemEditModalProps {
  item: WardrobeItem;
  onClose: () => void;
  onSaved: () => void;
}

/** 编辑单品：名称/品类/主色（改色重算季型）/适穿天气/材质/场合（PATCH /api/wardrobe/{id}）。 */
export function ItemEditModal({ item, onClose, onSaved }: ItemEditModalProps) {
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState<WardrobeCategory>(item.category);
  const [colorHex, setColorHex] = useState(item.colorHex);
  const [colorSeason, setColorSeason] = useState(item.colorSeason ?? "");
  const [seasonBadgeLoading, setSeasonBadgeLoading] = useState(false);
  const [seasonTags, setSeasonTags] = useState<string[]>(item.seasonTag ?? []);
  const [material, setMaterial] = useState(item.material ?? "");
  const [occasionsText, setOccasionsText] = useState((item.occasions ?? []).join("、"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const clothing = isClothingCategory(category);
  const materialThickness = thicknessOfMaterial(material);

  // 改主色时重算色彩季型（只读展示，落库交给后端 PATCH）
  useEffect(() => {
    let active = true;
    if (colorHex === item.colorHex) {
      setColorSeason(item.colorSeason ?? "");
      return;
    }
    setSeasonBadgeLoading(true);
    colorToSeason(colorHex)
      .then((result) => {
        if (active) setColorSeason(result?.season ?? "");
      })
      .catch(() => {
        if (active) setColorSeason("");
      })
      .finally(() => {
        if (active) setSeasonBadgeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [colorHex, item.colorHex, item.colorSeason]);

  /** 适穿天气多选切换：「四季通用」与具体季节互斥。 */
  function toggleSeasonTag(value: string) {
    setSeasonTags((prev) => {
      if (value === "universal") {
        return prev.includes("universal") ? prev.filter((tag) => tag !== "universal") : ["universal"];
      }
      const rest = prev.filter((tag) => tag !== "universal");
      return rest.includes(value) ? rest.filter((tag) => tag !== value) : [...rest, value];
    });
  }

  async function handleSave() {
    setError("");
    if (!name.trim()) {
      setError("请填写衣物名称。");
      return;
    }
    if (seasonTags.length === 0) {
      setError("请选择适穿天气（可多选）。");
      return;
    }
    if (clothing && !material) {
      setError("服装类请选择材质。");
      return;
    }

    const occasions = occasionsText
      .split(/[，,、\s]+/)
      .map((part) => part.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/wardrobe/${item.id}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: name.trim(), category, colorHex, seasonTag: seasonTags, material, occasions }),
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
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-indigo-100 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 bg-gradient-to-r from-indigo-50 to-white px-5 py-4">
          <h2 className="text-lg font-bold text-slate-950">编辑衣物信息</h2>
          <p className="mt-1 truncate text-sm text-slate-500">{item.name}</p>
        </div>

        <div className="grid gap-4 p-5">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">
              名称<span className="ml-0.5 font-normal text-rose-500">*</span>
            </span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="如：白色牛津纺衬衫"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
              disabled={saving}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">品类</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value as WardrobeCategory)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
              disabled={saving}
            >
              {WARDROBE_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {WARDROBE_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">主色</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={colorHex}
                onChange={(event) => setColorHex(event.target.value)}
                className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                disabled={saving}
                aria-label="选择主色"
              />
              <input
                type="text"
                value={colorHex}
                onChange={(event) => setColorHex(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-indigo-400"
                disabled={saving}
              />
            </div>
            {seasonBadgeLoading ? (
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Loader2 className="h-3 w-3 animate-spin" /> 季型计算中
              </span>
            ) : colorSeason ? (
              <span className="inline-flex w-fit items-center rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">
                {`色彩季型：${COLOR_SEASON_LABELS[colorSeason] ?? colorSeason}`}
              </span>
            ) : null}
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-600">
              适穿天气<span className="ml-1 font-normal text-slate-400">可多选</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {SEASON_TAGS.map((value) => {
                const active = seasonTags.includes(value);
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

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">穿着场合（选填）</span>
            <input
              type="text"
              value={occasionsText}
              onChange={(event) => setOccasionsText(event.target.value)}
              placeholder="如：日常、通勤、约会（可逗号/顿号分隔）"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
              disabled={saving}
            />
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
