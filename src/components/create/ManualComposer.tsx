"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, Loader2, Palette, Shirt, X } from "lucide-react";
import { apiFetch, apiJson } from "@/lib/client/api";
import { WARDROBE_CATEGORY_LABELS, type WardrobeItem } from "@/lib/wardrobe-types";
import { clampLookIndex, VIRTUAL_SCHEMES } from "@/lib/create-workbench";
import { MAX_MATERIAL_COUNT, type CreateMaterial, type MaterialUpload } from "@/lib/create-material";
import type { OutfitHistoryRecord } from "@/lib/outfit-types";

type MaterialTab = "wardrobe" | "upload" | "virtual";

interface ManualComposerProps {
  material: CreateMaterial;
  onMaterialChange: (material: CreateMaterial) => void;
  initialItemId?: string;
  initialOutfitId?: string;
  initialLookIndex: number;
}

interface WardrobeListPayload {
  success?: boolean;
  items?: WardrobeItem[];
}

export function ManualComposer({
  material,
  onMaterialChange,
  initialItemId,
  initialOutfitId,
  initialLookIndex,
}: ManualComposerProps) {
  const [tab, setTab] = useState<MaterialTab>(initialItemId ? "wardrobe" : "upload");
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [itemsState, setItemsState] = useState<"loading" | "ready" | "error">("loading");
  const [sourceError, setSourceError] = useState("");
  const [outfitError, setOutfitError] = useState("");
  const uploadUrlsRef = useRef<Set<string>>(new Set());
  const appliedItemRef = useRef(false);
  const appliedOutfitRef = useRef(false);

  useEffect(() => {
    let active = true;
    apiJson<WardrobeListPayload>("/api/wardrobe")
      .then((payload) => {
        if (!active) return;
        setItems(payload.items ?? []);
        setItemsState("ready");
      })
      .catch(() => {
        if (active) setItemsState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  // 入口携带 itemId 时预选单品；失效 ID 只提示，不阻断自由创作。
  useEffect(() => {
    if (appliedItemRef.current || itemsState !== "ready" || !initialItemId) return;
    appliedItemRef.current = true;
    if (material.kind !== "none") return;
    const found = items.find((item) => item.id === initialItemId);
    if (found) {
      onMaterialChange({ kind: "wardrobe", items: [found] });
      setTab("wardrobe");
    } else {
      setSourceError("入口指定的衣橱单品不存在或已删除，请重新选择素材。");
    }
  }, [initialItemId, items, itemsState, material.kind, onMaterialChange]);

  // 入口携带 outfitId 时加载历史穿搭方案作为素材。
  useEffect(() => {
    if (appliedOutfitRef.current || !initialOutfitId) return;
    appliedOutfitRef.current = true;
    if (material.kind !== "none") return;
    let active = true;
    apiFetch(`/api/outfit-records/${encodeURIComponent(initialOutfitId)}`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as
          | { success?: boolean; record?: OutfitHistoryRecord }
          | null;
        if (!active) return;
        if (!response.ok || !payload?.record) {
          setOutfitError("历史穿搭读取失败，你仍可手动上传或使用虚拟方案创作。");
          return;
        }
        const lookIndex = clampLookIndex(initialLookIndex, payload.record.result.looks.length) ?? 0;
        onMaterialChange({ kind: "outfit", record: payload.record, lookIndex });
      })
      .catch(() => {
        if (active) setOutfitError("历史穿搭读取失败，你仍可手动上传或使用虚拟方案创作。");
      });
    return () => {
      active = false;
    };
  }, [initialLookIndex, initialOutfitId, material.kind, onMaterialChange]);

  useEffect(() => {
    const urls = uploadUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  function handleFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    setSourceError("");

    const current = material.kind === "upload" ? material.files : [];
    const remaining = MAX_MATERIAL_COUNT - current.length;
    if (remaining <= 0) {
      setSourceError(`最多选择 ${MAX_MATERIAL_COUNT} 张图片，请先删除已有图片。`);
      return;
    }

    const accepted: MaterialUpload[] = [];
    for (const file of incoming) {
      if (accepted.length >= remaining) {
        setSourceError(`最多选择 ${MAX_MATERIAL_COUNT} 张图片，超出部分已忽略。`);
        break;
      }
      if (!file.type.startsWith("image/")) {
        setSourceError("请选择图片文件。");
        continue;
      }
      const url = URL.createObjectURL(file);
      uploadUrlsRef.current.add(url);
      accepted.push({ url, name: file.name });
    }
    if (accepted.length === 0) return;
    onMaterialChange({ kind: "upload", files: [...current, ...accepted] });
  }

  function removeUpload(index: number) {
    if (material.kind !== "upload") return;
    const target = material.files[index];
    if (target?.url && uploadUrlsRef.current.has(target.url)) {
      URL.revokeObjectURL(target.url);
      uploadUrlsRef.current.delete(target.url);
    }
    const next = material.files.filter((_, idx) => idx !== index);
    onMaterialChange(next.length > 0 ? { kind: "upload", files: next } : { kind: "none" });
  }

  function toggleWardrobe(item: WardrobeItem) {
    const current = material.kind === "wardrobe" ? material.items : [];
    setSourceError("");
    if (current.some((selected) => selected.id === item.id)) {
      const next = current.filter((selected) => selected.id !== item.id);
      onMaterialChange(next.length > 0 ? { kind: "wardrobe", items: next } : { kind: "none" });
      return;
    }
    if (current.length >= MAX_MATERIAL_COUNT) {
      setSourceError(`最多选择 ${MAX_MATERIAL_COUNT} 个衣橱单品。`);
      return;
    }
    onMaterialChange({ kind: "wardrobe", items: [...current, item] });
  }

  function toggleVirtual(scheme: (typeof VIRTUAL_SCHEMES)[number]) {
    const current = material.kind === "virtual" ? material.schemes : [];
    setSourceError("");
    if (current.some((selected) => selected.id === scheme.id)) {
      const next = current.filter((selected) => selected.id !== scheme.id);
      onMaterialChange(next.length > 0 ? { kind: "virtual", schemes: next } : { kind: "none" });
      return;
    }
    if (current.length >= MAX_MATERIAL_COUNT) {
      setSourceError(`最多选择 ${MAX_MATERIAL_COUNT} 个虚拟方案。`);
      return;
    }
    onMaterialChange({ kind: "virtual", schemes: [...current, scheme] });
  }

  const inputId = "create-manual-upload";

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2" data-tour-step="material-tabs">
          <MaterialTabButton active={tab === "wardrobe"} onClick={() => setTab("wardrobe")} icon={<Shirt className="h-4 w-4" />} label="衣橱单品" />
          <MaterialTabButton active={tab === "upload"} onClick={() => setTab("upload")} icon={<ImagePlus className="h-4 w-4" />} label="手动上传" />
          <MaterialTabButton active={tab === "virtual"} onClick={() => setTab("virtual")} icon={<Palette className="h-4 w-4" />} label="虚拟方案" />
        </div>

        {tab === "wardrobe" && (
          <div className="rounded-2xl border border-[#81bfe9]/20 bg-white/60 p-4">
            {itemsState === "loading" && (
              <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />正在读取衣橱...</p>
            )}
            {itemsState === "error" && (
              <p className="text-sm text-slate-500">衣橱暂时读取失败，可改用手动上传或虚拟方案。</p>
            )}
            {itemsState === "ready" && items.length === 0 && (
              <div className="space-y-2 text-sm text-slate-500">
                <p>衣橱还是空的，不影响创作：可以本次手动上传图片，或直接使用虚拟方案。</p>
                <Link href="/wardrobe" className="text-sm font-semibold text-[#181698] underline underline-offset-4">去管理衣橱</Link>
              </div>
            )}
            {itemsState === "ready" && items.length > 0 && (
              <>
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>可多选，最多 {MAX_MATERIAL_COUNT} 个</span>
                  <span>
                    已选 {material.kind === "wardrobe" ? material.items.length : 0}/{MAX_MATERIAL_COUNT}
                  </span>
                </div>
                <ul className="grid max-h-72 grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
                  {items.map((item) => {
                    const selected =
                      material.kind === "wardrobe" && material.items.some((selectedItem) => selectedItem.id === item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggleWardrobe(item)}
                          className={`w-full rounded-xl border p-2 text-left transition ${selected ? "border-[#578af4] bg-[#eef6ff]" : "border-[#81bfe9]/20 bg-white hover:border-[#578af4]/60"}`}
                        >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.imageUrl} alt={item.name} className="h-20 w-full rounded-lg object-cover" />
                        <p className="mt-2 truncate text-xs font-semibold text-slate-700">{item.name}</p>
                        <p className="text-[11px] text-slate-400">{WARDROBE_CATEGORY_LABELS[item.category]}</p>
                      </button>
                    </li>
                  );
                  })}
                </ul>
              </>
            )}
          </div>
        )}

        {tab === "upload" && (
          <div className="rounded-2xl border border-dashed border-[#81bfe9]/40 bg-white/50 p-4">
            <input
              id={inputId}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files) handleFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#181698] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2320b8]">
                <ImagePlus className="h-4 w-4" />{material.kind === "upload" && material.files.length > 0 ? "继续添加" : "选择图片"}
              </label>
              <span className="text-xs text-slate-400">
                {material.kind === "upload" ? material.files.length : 0}/{MAX_MATERIAL_COUNT} 张
              </span>
            </div>

            {material.kind === "upload" && material.files.length > 0 && (
              <ul className="mt-3 grid grid-cols-3 gap-2">
                {material.files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="relative overflow-hidden rounded-xl border border-[#81bfe9]/25 bg-white">
                    {file.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={file.url} alt={file.name} className="h-20 w-full object-cover" />
                    ) : (
                      <span className="flex h-20 items-center justify-center px-1 text-center text-[10px] text-slate-400">
                        需重新上传
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeUpload(index)}
                      className="absolute right-1 top-1 rounded-full bg-[#181698]/85 p-1 text-white hover:bg-[#181698]"
                      aria-label={`移除 ${file.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                    <p className="truncate px-1.5 py-1 text-[10px] text-slate-500">{file.name}</p>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-2 text-xs text-slate-400">图片用于本次预览与社区图文发布，不会保存到你的衣橱。</p>
          </div>
        )}

        {tab === "virtual" && (
          <div>
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>可多选，最多 {MAX_MATERIAL_COUNT} 个</span>
              <span>
                已选 {material.kind === "virtual" ? material.schemes.length : 0}/{MAX_MATERIAL_COUNT}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {VIRTUAL_SCHEMES.map((scheme) => {
                const selected =
                  material.kind === "virtual" && material.schemes.some((selectedScheme) => selectedScheme.id === scheme.id);
                return (
                  <button
                    key={scheme.id}
                    type="button"
                    onClick={() => toggleVirtual(scheme)}
                    className={`rounded-2xl border p-3 text-left transition ${selected ? "border-[#578af4] bg-[#eef6ff]" : "border-[#81bfe9]/20 bg-white/60 hover:border-[#578af4]/60"}`}
                  >
                    <span className="flex gap-1">
                      {scheme.colors.map((color) => (
                        <span key={color} className="h-6 w-6 rounded-full border border-black/5" style={{ backgroundColor: color }} />
                      ))}
                    </span>
                    <span className="mt-2 block text-sm font-semibold text-slate-700">{scheme.name}</span>
                    <span className="mt-1 block text-xs text-slate-400">{scheme.description}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-slate-400">虚拟方案是静态配色模板，不是 AI 生成结果，也不代表个性化推荐。</p>
          </div>
        )}

        {(sourceError || outfitError) && (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">{sourceError || outfitError}</p>
        )}

      </div>

      <MaterialPreview material={material} />
    </div>
  );
}

function MaterialTabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${active ? "bg-[#181698] text-white" : "border border-[#81bfe9]/25 bg-white/60 text-slate-600 hover:text-[#181698]"}`}
    >
      {icon}{label}
    </button>
  );
}

function MaterialPreview({ material }: { material: CreateMaterial }) {
  const count =
    material.kind === "wardrobe"
      ? material.items.length
      : material.kind === "upload"
        ? material.files.length
        : material.kind === "virtual"
          ? material.schemes.length
          : 0;

  return (
    <aside className="rounded-2xl border border-[#81bfe9]/20 bg-white/60 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700">素材预览</h3>
        {count > 0 && (
          <span className="text-[11px] text-slate-400">
            已选 {count}/{MAX_MATERIAL_COUNT}
          </span>
        )}
      </div>
      {material.kind === "none" && (
        <p className="mt-3 text-sm text-slate-400">选择衣橱单品、上传图片或虚拟方案后，在这里预览。</p>
      )}
      {material.kind === "wardrobe" && (
        <ul className="mt-3 grid max-h-[24rem] grid-cols-2 gap-2 overflow-y-auto">
          {material.items.map((item) => (
            <li key={item.id} className="overflow-hidden rounded-xl border border-[#81bfe9]/20 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.imageUrl} alt={item.name} className="h-24 w-full object-cover" />
              <p className="truncate px-2 py-1 text-xs font-semibold text-slate-700">{item.name}</p>
            </li>
          ))}
        </ul>
      )}
      {material.kind === "upload" && (
        <div className="mt-3">
          <ul className="grid max-h-[24rem] grid-cols-2 gap-2 overflow-y-auto">
            {material.files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="overflow-hidden rounded-xl border border-[#81bfe9]/20 bg-white">
                {file.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={file.url} alt={file.name} className="h-24 w-full object-cover" />
                ) : (
                  <div className="flex h-24 items-center justify-center px-2 text-center text-[11px] text-slate-400">
                    需重新上传
                  </div>
                )}
                <p className="truncate px-2 py-1 text-xs text-slate-500">{file.name}</p>
              </li>
            ))}
          </ul>
          {material.files.some((file) => !file.url) && (
            <p className="mt-2 text-xs text-slate-400">草稿中的上传图片已失效，请在「手动上传」中重新选择。</p>
          )}
        </div>
      )}
      {material.kind === "virtual" && (
        <div className="mt-3 space-y-3">
          {material.schemes.map((scheme) => (
            <div key={scheme.id} className="rounded-xl border border-[#81bfe9]/20 bg-white p-2">
              <div className="flex h-16 overflow-hidden rounded-lg">
                {scheme.colors.map((color) => (
                  <span key={color} className="h-full flex-1" style={{ backgroundColor: color }} />
                ))}
              </div>
              <p className="mt-2 text-sm font-semibold text-slate-700">{scheme.name}</p>
              <p className="text-xs text-slate-500">{scheme.items.join(" · ")}</p>
            </div>
          ))}
        </div>
      )}
      {material.kind === "outfit" && (
        <div className="mt-3 space-y-2">
          {material.record.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={material.record.imageUrl} alt="历史穿搭" className="max-h-72 w-full rounded-xl object-contain" />
          )}
          <p className="text-sm font-semibold text-slate-700">
            {material.record.result.looks[material.lookIndex]?.theme || "历史穿搭方案"}
          </p>
          <div className="flex gap-1.5">
            {(material.record.result.looks[material.lookIndex]?.color_palette ?? []).map((color) => (
              <span key={color} className="h-5 w-5 rounded-full border border-black/5" style={{ backgroundColor: color }} />
            ))}
          </div>
          <p className="text-xs text-slate-400">来自历史穿搭记录，可在此基础上手写新文案。</p>
        </div>
      )}
    </aside>
  );
}
