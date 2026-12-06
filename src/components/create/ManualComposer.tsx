"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, Loader2, Palette, Send, Shirt } from "lucide-react";
import { apiFetch, apiJson } from "@/lib/client/api";
import { WARDROBE_CATEGORY_LABELS, type WardrobeItem } from "@/lib/wardrobe-types";
import { clampLookIndex, VIRTUAL_SCHEMES } from "@/lib/create-workbench";
import type { CreateMaterial } from "@/lib/create-material";
import type { OutfitHistoryRecord } from "@/lib/outfit-types";

type MaterialTab = "wardrobe" | "upload" | "virtual";

interface ManualComposerProps {
  content: string;
  onContentChange: (value: string) => void;
  material: CreateMaterial;
  onMaterialChange: (material: CreateMaterial) => void;
  initialItemId?: string;
  initialOutfitId?: string;
  initialLookIndex: number;
  onHandoff: () => void;
  notice: string;
}

interface WardrobeListPayload {
  success?: boolean;
  items?: WardrobeItem[];
}

export function ManualComposer({
  content,
  onContentChange,
  material,
  onMaterialChange,
  initialItemId,
  initialOutfitId,
  initialLookIndex,
  onHandoff,
  notice,
}: ManualComposerProps) {
  const [tab, setTab] = useState<MaterialTab>(initialItemId ? "wardrobe" : "upload");
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [itemsState, setItemsState] = useState<"loading" | "ready" | "error">("loading");
  const [sourceError, setSourceError] = useState("");
  const [outfitError, setOutfitError] = useState("");
  const uploadUrlRef = useRef<string | null>(null);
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
      onMaterialChange({ kind: "wardrobe", item: found });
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

  useEffect(
    () => () => {
      if (uploadUrlRef.current) URL.revokeObjectURL(uploadUrlRef.current);
    },
    [],
  );

  function handleFile(file: File | undefined) {
    if (!file) return;
    setSourceError("");
    if (!file.type.startsWith("image/")) {
      setSourceError("请选择图片文件。");
      return;
    }
    if (uploadUrlRef.current) URL.revokeObjectURL(uploadUrlRef.current);
    const url = URL.createObjectURL(file);
    uploadUrlRef.current = url;
    onMaterialChange({ kind: "upload", url, name: file.name });
  }

  const inputId = "create-manual-upload";

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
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
              <ul className="grid max-h-72 grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
                {items.map((item) => {
                  const selected = material.kind === "wardrobe" && material.item.id === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onMaterialChange({ kind: "wardrobe", item })}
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
            )}
          </div>
        )}

        {tab === "upload" && (
          <div className="rounded-2xl border border-dashed border-[#81bfe9]/40 bg-white/50 p-5 text-center">
            <input
              id={inputId}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#181698] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2320b8]">
              <ImagePlus className="h-4 w-4" />选择图片
            </label>
            <p className="mt-3 text-xs text-slate-400">图片只在当前页面本地预览，不会上传到衣橱或服务器。</p>
          </div>
        )}

        {tab === "virtual" && (
          <div className="grid gap-3 sm:grid-cols-3">
            {VIRTUAL_SCHEMES.map((scheme) => {
              const selected = material.kind === "virtual" && material.scheme.id === scheme.id;
              return (
                <button
                  key={scheme.id}
                  type="button"
                  onClick={() => onMaterialChange({ kind: "virtual", scheme })}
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
            <p className="text-xs text-slate-400 sm:col-span-3">虚拟方案是静态配色模板，不是 AI 生成结果，也不代表个性化推荐。</p>
          </div>
        )}

        {(sourceError || outfitError) && (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">{sourceError || outfitError}</p>
        )}

        <div>
          <label htmlFor="create-content" className="mb-2 block text-sm font-semibold text-slate-700">手写文案</label>
          <textarea
            id="create-content"
            value={content}
            onChange={(event) => onContentChange(event.target.value)}
            rows={6}
            maxLength={2000}
            placeholder="记录这套搭配的灵感、场景和配色思路..."
            className="w-full rounded-2xl border border-[#81bfe9]/25 bg-white/70 px-4 py-3 text-sm text-slate-700 outline-none focus:border-[#578af4]"
          />
          <p className="mt-1 text-right text-xs text-slate-400">{content.length}/2000</p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onHandoff}
            className="inline-flex items-center gap-2 rounded-xl bg-[#181698] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2320b8]"
          >
            <Send className="h-4 w-4" />带到社区继续发布
          </button>
          <p className="text-xs text-slate-400">当前只带入文案，图片仅作本地预览；图文发布待社区模块支持。</p>
          {notice && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">{notice}</p>}
        </div>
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
  return (
    <aside className="rounded-2xl border border-[#81bfe9]/20 bg-white/60 p-4">
      <h3 className="text-sm font-semibold text-slate-700">素材预览</h3>
      {material.kind === "none" && (
        <p className="mt-3 text-sm text-slate-400">选择衣橱单品、上传图片或虚拟方案后，在这里预览。</p>
      )}
      {material.kind === "wardrobe" && (
        <div className="mt-3 space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={material.item.imageUrl} alt={material.item.name} className="max-h-72 w-full rounded-xl object-contain" />
          <p className="text-sm font-semibold text-slate-700">{material.item.name}</p>
        </div>
      )}
      {material.kind === "upload" && (
        <div className="mt-3 space-y-2">
          {material.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={material.url} alt={material.name} className="max-h-72 w-full rounded-xl object-contain" />
          ) : (
            <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-xs text-slate-400">
              草稿中的上传图片已失效，请在「手动上传」中重新选择。
            </div>
          )}
          <p className="truncate text-xs text-slate-400">{material.name}</p>
        </div>
      )}
      {material.kind === "virtual" && (
        <div className="mt-3 space-y-3">
          <div className="flex h-40 overflow-hidden rounded-xl">
            {material.scheme.colors.map((color) => (
              <span key={color} className="h-full flex-1" style={{ backgroundColor: color }} />
            ))}
          </div>
          <p className="text-sm font-semibold text-slate-700">{material.scheme.name}</p>
          <ul className="text-sm text-slate-500">
            {material.scheme.items.map((item) => <li key={item}>· {item}</li>)}
          </ul>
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
