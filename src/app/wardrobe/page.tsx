"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, PenLine, RefreshCw, Shirt, Sparkles, Trash2, Upload } from "lucide-react";
import { buildCreateHref } from "@/lib/create-workbench";
import { Navbar } from "@/components/Navbar";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { FooterGradient } from "@/components/home/FooterGradient";
import { getAuthToken } from "@/lib/client/api";
import { colorToSeason } from "@/lib/client/color-season";
import { segmentClothImage, type SegmentClothResult } from "@/lib/client/wardrobe-segment";
import { OutfitInspirationForm } from "@/components/outfit/OutfitInspirationForm";
import { ItemPatchModal } from "@/components/wardrobe/ItemPatchModal";
import { ItemEditModal } from "@/components/wardrobe/ItemEditModal";
import { ImageCropperModal } from "@/components/wardrobe/ImageCropperModal";
import { useAuth } from "@/lib/useAuth";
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
  type WardrobeSeasonTag,
} from "@/lib/wardrobe-types";

type CategoryFilter = WardrobeCategory | "all";

// 棋盘格背景：让透明背景的抠图在页面上可见（不透明图片会完全盖住它）
const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    "linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
};

function isValidSeasonKey(value: string): value is WardrobeSeasonTag {
  return (SEASON_TAGS as readonly string[]).includes(value);
}

// 卡片上的适穿天气短文案：适穿 春 / 夏 / 秋 / 冬 / 四季
const WEARABLE_SEASON_SHORT: Record<WardrobeSeasonTag, string> = {
  spring: "春",
  summer: "夏",
  autumn: "秋",
  winter: "冬",
  universal: "四季",
};

// 色系（由 colorHex 实时计算）的短标签，用于色系筛选与卡片/分组文案
const COLOR_SEASON_LABELS: Record<string, string> = {
  spring: "春型",
  summer: "夏型",
  autumn: "秋型",
  winter: "冬型",
  universal: "通用",
};

interface ListPayload {
  success?: boolean;
  items?: WardrobeItem[];
  error?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

/**
 * 用 canvas 采样图片主色：缩放到 48x48 后按 16 级/通道量化计数，
 * 取出现最多的色桶中心值。失败时返回 null，由调用方回退到手动取色。
 */
async function extractDominantColor(file: File): Promise<string | null> {
  try {
    const objectUrl = URL.createObjectURL(file);
    const img = await loadImage(objectUrl);
    URL.revokeObjectURL(objectUrl);

    const size = 48;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const counts = new Map<string, number>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue; // 跳过透明像素
      const key = `${data[i] & 0xf0},${data[i + 1] & 0xf0},${data[i + 2] & 0xf0}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    let best: string | null = null;
    let bestCount = 0;
    for (const [key, count] of counts) {
      if (count > bestCount) {
        best = key;
        bestCount = count;
      }
    }
    if (!best) return null;

    const toHex = (value: number) => value.toString(16).padStart(2, "0");
    const [r, g, b] = best.split(",").map((part) => Number(part) | 8); // 取色桶中心
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  } catch {
    return null;
  }
}

export default function WardrobePage() {
  const { currentUser } = useAuth();

  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<CategoryFilter>("all");
  const [seasonFilter, setSeasonFilter] = useState<string>("all");
  const [groupBy, setGroupBy] = useState<"skin" | "category" | "color">("skin");
  // 色系：color_season 已落库，直接从单品字段派生，不再逐条调推理服务
  const colorSeasons = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      const season = item.colorSeason;
      if (season) map[item.id] = season;
    }
    return map;
  }, [items]);
  const [patchItem, setPatchItem] = useState<WardrobeItem | null>(null);
  const [editItem, setEditItem] = useState<WardrobeItem | null>(null);
  // 裁剪弹窗：用户选图后先框选衣物主体（方形），确认/用原图后进入抠图流程
  const [cropSource, setCropSource] = useState<{ url: string; name: string; original: File } | null>(null);
  const [activeTab, setActiveTab] = useState<"closet" | "inspire">("closet");

  // --- 上传表单 ---
  const [file, setFile] = useState<File | null>(null);
  // 用户选中的原始图片：抠图失败或用户点「使用原图」时回退用它上传
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<WardrobeCategory>("top");
  const [seasonTags, setSeasonTags] = useState<string[]>([]);
  const [material, setMaterial] = useState("");
  const [colorHex, setColorHex] = useState("#888888");
  const [occasionsText, setOccasionsText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [segmenting, setSegmenting] = useState(false);
  const [isCutout, setIsCutout] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const previewRef = useRef("");
  const segmentSeqRef = useRef(0);
  const [userSeason, setUserSeason] = useState("");
  // 上传表单里主色对应的色彩季型（实时计算、只读展示，不落库）
  const [colorSeasonBadge, setColorSeasonBadge] = useState("");
  const [seasonBadgeLoading, setSeasonBadgeLoading] = useState(false);
  // hex → 色系的本地缓存，避免同一 hex 在多次加载/批量计算时重复请求
  const seasonCacheRef = useRef(new Map<string, string | null>());

  const accountName = currentUser?.displayName?.trim() || currentUser?.email || "ColorSense 用户";

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (filter !== "all" && item.category !== filter) return false;
        if (seasonFilter !== "all" && colorSeasons[item.id] !== seasonFilter) return false;
        return true;
      }),
    [items, filter, seasonFilter, colorSeasons],
  );

  const groupedItems = useMemo(() => {
    if (groupBy === "category") {
      return WARDROBE_CATEGORIES.map((value) => ({
        title: WARDROBE_CATEGORY_LABELS[value],
        items: filteredItems.filter((item) => item.category === value),
      })).filter((group) => group.items.length > 0);
    }

    if (groupBy === "color") {
      return SEASON_TAGS.map((value) => ({
        title: `${COLOR_SEASON_LABELS[value]}色系`,
        items: filteredItems.filter((item) => colorSeasons[item.id] === value),
      })).filter((group) => group.items.length > 0);
    }

    // 衬肤色（默认）：未完成色彩诊断时不分组，平铺展示
    if (!userSeason || !isValidSeasonKey(userSeason)) {
      return [{ title: "", items: filteredItems }];
    }

    const fit: WardrobeItem[] = [];
    const neutral: WardrobeItem[] = [];
    const others: WardrobeItem[] = [];
    for (const item of filteredItems) {
      const colorSeason = colorSeasons[item.id] ?? "";
      if (colorSeason === "universal") {
        neutral.push(item);
      } else if (colorSeason === userSeason) {
        fit.push(item);
      } else {
        others.push(item);
      }
    }

    return [
      { title: `适合你的季型（${SEASON_TAG_LABELS[userSeason]}）`, items: fit },
      { title: "通用百搭", items: neutral },
      { title: "其他季型", items: others },
    ].filter((group) => group.items.length > 0);
  }, [filteredItems, groupBy, colorSeasons, userSeason]);

  async function loadItems() {
    setLoading(true);
    setError("");
    try {
      const token = await getAuthToken();
      const response = await fetch("/api/wardrobe", { headers: { Authorization: `Bearer ${token}` } });
      const payload = (await response.json()) as ListPayload;
      if (!response.ok || !payload.success) {
        throw new Error(payload.error ?? "读取衣橱失败，请稍后重试。");
      }
      setItems(payload.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取衣橱失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 读取用户最新一次色彩诊断的季型，用于衣橱分组（无诊断则不分组）
  useEffect(() => {
    let active = true;

    async function loadUserSeason() {
      try {
        const token = await getAuthToken();
        const response = await fetch("/api/user-profile/latest-diagnosis", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await response.json()) as { success?: boolean; diagnosis?: { seasonType?: string } | null };
        if (active && payload.success) {
          setUserSeason(payload.diagnosis?.seasonType ?? "");
        }
      } catch {
        // 读取失败不影响衣橱基础功能
      }
    }

    void loadUserSeason();

    return () => {
      active = false;
    };
  }, []);

  // 释放预览图的对象 URL，避免内存泄漏
  useEffect(() => {
    previewRef.current = previewUrl;
    return () => {
      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current);
      }
    };
  }, [previewUrl]);

  // 主色变化时实时计算色彩季型（只读展示给用户看不落库），走本地缓存，失败不阻塞上传
  useEffect(() => {
    const hex = colorHex.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex)) {
      setColorSeasonBadge("");
      return;
    }

    const cached = seasonCacheRef.current.get(hex);
    if (cached !== undefined) {
      setColorSeasonBadge(cached ?? "");
      return;
    }

    let active = true;
    setSeasonBadgeLoading(true);
    void colorToSeason(hex).then((result) => {
      if (!active) return;
      const season = result?.season ?? "";
      const valid = isValidSeasonKey(season) ? season : null;
      seasonCacheRef.current.set(hex, valid);
      setColorSeasonBadge(valid ?? "");
      setSeasonBadgeLoading(false);
    });

    return () => {
      active = false;
    };
  }, [colorHex]);

  /**
   * 应用抠图结果并重新取色：cutout 为 null 时回退使用原图上传。
   * 抠图返回的前景面积占比异常（几乎没抠出来 / 几乎全保留）时追加拍摄建议。
   */
  async function applyCutoutAndExtractColor(source: File, cutout: SegmentClothResult | null) {
    let colorSource: File = source;
    let cutoutOk = false;
    let maskWarning = "";
    if (cutout) {
      const cutoutFile = new File([cutout.blob], "cutout.png", { type: "image/png" });
      setFile(cutoutFile);
      setPreviewUrl(URL.createObjectURL(cutout.blob));
      colorSource = cutoutFile;
      cutoutOk = true;
      setIsCutout(true);
      if (cutout.maskRatio !== null && (cutout.maskRatio < 0.05 || cutout.maskRatio > 0.95)) {
        maskWarning = " 抠图区域过大或过小，建议在纯色背景下平铺拍摄后重试。";
      }
    } else {
      // 抠图失败：回退到原图，并明确提示用户（不再静默使用原图）
      setFile(source);
      setPreviewUrl(URL.createObjectURL(source));
      setIsCutout(false);
    }

    // 自动提取主色（在抠图结果上采样，透明像素会被跳过），失败则保留当前手动值
    setExtracting(true);
    const dominant = await extractDominantColor(colorSource);
    if (dominant) {
      setColorHex(dominant);
      setNotice(
        cutoutOk
          ? `已智能抠图，主色识别为 ${dominant}，可手动调整。${maskWarning}`
          : `智能抠图失败，已使用原图上传。主色识别为 ${dominant}，可手动调整。`,
      );
    } else {
      setNotice(
        cutoutOk
          ? `已智能抠图。自动取色失败，请手动选择主色。${maskWarning}`
          : "智能抠图失败，已使用原图上传。自动取色失败，请手动选择主色。",
      );
    }
    setExtracting(false);
  }

  /** 对已选图片按当前分类重新抠图（分类决定使用的抠图模型） */
  async function resegmentImage() {
    if (!originalFile || segmenting || submitting || extracting) return;

    const seq = ++segmentSeqRef.current;
    setNotice("");
    setError("");
    setSegmenting(true);
    const cutout = await segmentClothImage(originalFile, category);
    if (seq !== segmentSeqRef.current) {
      // 用户已换新图，本次结果作废
      setSegmenting(false);
      return;
    }
    setSegmenting(false);

    if (cutout) {
      void applyCutoutAndExtractColor(originalFile, cutout);
    } else {
      // 抠图失败：回到原图并重新取色
      void applyCutoutAndExtractColor(originalFile, null);
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    setError("");
    setNotice("");
    if (!picked) {
      setFile(null);
      setOriginalFile(null);
      setPreviewUrl("");
      setIsCutout(false);
      return;
    }
    if (!picked.type.startsWith("image/")) {
      setError("请选择图片文件。");
      return;
    }
    // 先打开裁剪弹窗：确认后用裁剪图，点「用原图」跳过裁剪
    setCropSource({ url: URL.createObjectURL(picked), name: picked.name, original: picked });
  }

  /** 拿到（裁剪后或原始）图片：进入预览 + 智能抠图 + 取色流程 */
  async function applySelectedFile(picked: File) {
    const seq = ++segmentSeqRef.current;
    setIsCutout(false);
    setFile(picked);
    setOriginalFile(picked);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(picked));

    // 智能抠图：按当前分类路由模型，失败则后续取色降级为使用原图
    setSegmenting(true);
    const cutout = await segmentClothImage(picked, category);
    if (seq !== segmentSeqRef.current) {
      // 用户已换新图，本次结果作废
      setSegmenting(false);
      return;
    }
    setSegmenting(false);

    await applyCutoutAndExtractColor(picked, cutout);
  }

  function handleCategoryChange(value: WardrobeCategory) {
    setCategory(value);
    // 包袋/配饰的适穿天气允许默认 universal；材质选项随品类变化，需重新选择
    if ((value === "bag" || value === "accessories") && seasonTags.length === 0) {
      setSeasonTags(["universal"]);
    }
    setMaterial("");
    // 分类决定抠图模型（服装 vs 鞋/包/配饰），已选图时自动重新抠图
    if (originalFile) {
      void resegmentImage();
    }
  }

  /** 放弃抠图结果，改用原始图片上传 */
  function useOriginalImage() {
    if (!originalFile) return;
    setFile(originalFile);
    setPreviewUrl(URL.createObjectURL(originalFile));
    setIsCutout(false);
  }

  function resetForm() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setOriginalFile(null);
    setPreviewUrl("");
    setIsCutout(false);
    setName("");
    setCategory("top");
    setSeasonTags([]);
    setMaterial("");
    setColorHex("#888888");
    setOccasionsText("");
  }

  /** 适穿天气多选切换：「四季通用」与具体季节互斥，避免语义重复。 */
  function toggleSeasonTag(value: string) {
    setSeasonTags((prev) => {
      if (value === "universal") {
        return prev.includes("universal") ? prev.filter((tag) => tag !== "universal") : ["universal"];
      }
      const rest = prev.filter((tag) => tag !== "universal");
      return rest.includes(value) ? rest.filter((tag) => tag !== value) : [...rest, value];
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (!file) {
      setError("请先选择衣物图片。");
      return;
    }
    if (!name.trim()) {
      setError("请填写衣物名称。");
      return;
    }
    // 适穿天气：上装/下装/外套/鞋必选（可多选）；包袋/配饰默认 universal
    const seasonRequired = category !== "bag" && category !== "accessories";
    if (seasonRequired && seasonTags.length === 0) {
      setError("请选择适穿天气（可多选）。");
      return;
    }
    // 材质：服装类必选（决定薄厚），鞋/包/配饰选填
    if (isClothingCategory(category) && !material) {
      setError("请选择材质。");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAuthToken();

      const uploadForm = new FormData();
      uploadForm.append("file", file);
      const uploadResponse = await fetch("/api/wardrobe/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: uploadForm,
      });
      const uploadPayload = (await uploadResponse.json()) as { success?: boolean; url?: string; error?: string };
      if (!uploadResponse.ok || !uploadPayload.success || !uploadPayload.url) {
        throw new Error(uploadPayload.error ?? "图片上传失败，请稍后重试。");
      }

      const occasions = occasionsText
        .split(/[，,、\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);

      const finalSeasonTags: WardrobeSeasonTag[] = seasonTags.filter((tag): tag is WardrobeSeasonTag =>
        isValidSeasonKey(tag),
      );
      const createResponse = await fetch("/api/wardrobe", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: name.trim(),
          category,
          colorHex,
          seasonTag: finalSeasonTags.length > 0 ? finalSeasonTags : ["universal"],
          material,
          imageUrl: uploadPayload.url,
          occasions,
        }),
      });
      const createPayload = (await createResponse.json()) as { success?: boolean; error?: string };
      if (!createResponse.ok || !createPayload.success) {
        throw new Error(createPayload.error ?? "保存失败，请稍后重试。");
      }

      resetForm();
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("确定要删除这件衣物吗？")) {
      return;
    }
    setError("");
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/wardrobe/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "删除失败，请稍后重试。");
      }
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败，请稍后重试。");
    }
  }

  const filterOptions: { value: CategoryFilter; label: string }[] = [
    { value: "all", label: "全部" },
    ...WARDROBE_CATEGORIES.map((value) => ({ value, label: WARDROBE_CATEGORY_LABELS[value] })),
  ];

  const seasonFilterOptions: { value: string; label: string }[] = [
    { value: "all", label: "全部" },
    ...SEASON_TAGS.map((value) => ({ value, label: COLOR_SEASON_LABELS[value] })),
  ];

  const groupByOptions: { value: typeof groupBy; label: string }[] = [
    { value: "skin", label: "衬肤色" },
    { value: "category", label: "按类型" },
    { value: "color", label: "按色系" },
  ];

  const materialThickness = thicknessOfMaterial(material);
  const materialRequired = isClothingCategory(category);

  return (
    <ProtectedRoute>
      <main className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <section className="mx-auto max-w-5xl px-6 py-8">
          <div className="flex flex-col gap-5 glass-card-strong rounded-[20px] p-5 md:p-7">
            <header>
              <p className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-sm font-semibold text-indigo-700">
                <Shirt className="h-4 w-4" aria-hidden="true" />
                个人衣橱
              </p>
              <h1 className="mt-3 text-3xl font-bold text-slate-950">{accountName} 的衣橱</h1>
              <p className="mt-2 text-sm text-slate-600">
                上传你的衣物，系统会记录主色、适穿天气与材质，后续穿搭灵感将优先从你的衣橱里挑选单品。
              </p>
              <Link
                href={buildCreateHref({ source: "wardrobe", mode: "manual" })}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700"
              >
                <PenLine className="h-4 w-4" aria-hidden="true" />用衣橱去创作
              </Link>
            </header>

            {/* --- 双标签切换 --- */}
            <div className="flex gap-2 rounded-2xl bg-indigo-50/60 p-1.5" role="tablist">
              {([
                { key: "closet", label: "我的衣物", icon: Shirt },
                { key: "inspire", label: "穿搭灵感", icon: Sparkles },
              ] as const).map((tab) => {
                const active = activeTab === tab.key;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.key)}
                    className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
                      active ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-indigo-700"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === "closet" && (
              <>
            {notice && (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{notice}</p>
            )}
            {error && (
              <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>
            )}

            {/* --- 上传表单 --- */}
            <form
              onSubmit={handleSubmit}
              className="grid gap-4 rounded-2xl border border-indigo-100 bg-white/60 p-4 md:p-5"
            >
              {/* 第 1 步：先选类型，类型决定上传后使用的抠图模型 */}
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                <div className="mb-2 text-xs font-bold text-indigo-700">第 1 步 · 选择衣物类型</div>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE_CATEGORIES.map((value) => {
                    const selected = category === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => handleCategoryChange(value)}
                        disabled={submitting || segmenting || extracting}
                        aria-pressed={selected}
                        className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
                          selected
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                        } disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        {WARDROBE_CATEGORY_LABELS[value]}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-500">选好类型再传图片，系统会按类型匹配合适的抠图模型。</p>
              </div>

              {/* 第 2 步：上传图片并补充信息 */}
              <div className="grid gap-4 md:grid-cols-[180px_1fr]">
                <div className="flex flex-col items-center gap-2">
                  <div className="self-start text-xs font-bold text-indigo-700">第 2 步 · 上传图片</div>
                  <div
                    className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-dashed border-indigo-200 bg-white">
                  {previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt="衣物预览" className="h-full w-full object-contain" />
                  ) : (
                    <Upload className="h-8 w-8 text-indigo-300" aria-hidden="true" />
                  )}
                  {segmenting && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/70 text-xs font-semibold text-indigo-700">
                      <Loader2 className="h-5 w-5 animate-spin" />
                      智能抠图中…
                    </div>
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center justify-center rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700">
                  选择图片
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                    disabled={submitting}
                  />
                </label>
                {originalFile && (
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => void resegmentImage()}
                      disabled={segmenting || submitting || extracting}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 transition hover:text-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> 重新抠图
                    </button>
                    {isCutout && (
                      <button
                        type="button"
                        onClick={useOriginalImage}
                        disabled={segmenting || submitting}
                        className="font-semibold text-slate-500 transition hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        使用原图
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-600">衣物名称</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="例如：米色针织开衫"
                    maxLength={40}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                    disabled={submitting}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-600">
                    主色
                    {extracting && (
                      <span className="ml-1 inline-flex items-center gap-1 font-normal text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" /> 取色中
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={colorHex}
                      onChange={(event) => setColorHex(event.target.value)}
                      className="h-9 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                      aria-label="主色"
                      disabled={submitting}
                    />
                    <input
                      type="text"
                      value={colorHex}
                      onChange={(event) => setColorHex(event.target.value)}
                      maxLength={7}
                      className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm uppercase outline-none focus:border-indigo-400"
                      disabled={submitting}
                    />
                  </div>
                  {colorSeasonBadge ? (
                    <span className="inline-flex w-fit items-center rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                      {`色彩季型：${COLOR_SEASON_LABELS[colorSeasonBadge] ?? colorSeasonBadge}`}
                    </span>
                  ) : seasonBadgeLoading ? (
                    <span className="inline-flex w-fit items-center gap-1 text-[11px] text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" /> 季型计算中
                    </span>
                  ) : null}
                </label>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-slate-600">
                    适穿天气
                    {category !== "bag" && category !== "accessories" && (
                      <span className="ml-0.5 font-normal text-rose-500">*</span>
                    )}
                    <span className="ml-1 font-normal text-slate-400">可多选</span>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {SEASON_TAGS.map((value) => {
                      const active = seasonTags.includes(value);
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => toggleSeasonTag(value)}
                          disabled={submitting}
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
                    {materialRequired && <span className="ml-0.5 font-normal text-rose-500">*</span>}
                  </span>
                  {materialRequired ? (
                    <select
                      value={material}
                      onChange={(event) => setMaterial(event.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                      disabled={submitting}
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
                      disabled={submitting}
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

                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-600">适用场合（可选，逗号分隔）</span>
                  <input
                    type="text"
                    value={occasionsText}
                    onChange={(event) => setOccasionsText(event.target.value)}
                    placeholder="例如：通勤, 约会"
                    maxLength={80}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
                    disabled={submitting}
                  />
                </label>

                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={submitting || extracting || segmenting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> 保存中…
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" /> 加入衣橱
                      </>
                    )}
                  </button>
                </div>
                </div>
              </div>
            </form>

            {/* --- 筛选与分组 --- */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {filterOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setFilter(option.value)}
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                      filter === option.value
                        ? "bg-indigo-600 text-white"
                        : "border border-indigo-100 bg-white/70 text-indigo-700 hover:bg-indigo-50"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">色系</span>
                {seasonFilterOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setSeasonFilter(option.value)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      seasonFilter === option.value
                        ? "bg-violet-600 text-white"
                        : "border border-violet-100 bg-white/70 text-violet-700 hover:bg-violet-50"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="flex w-fit gap-1 rounded-full bg-indigo-50/60 p-1">
                {groupByOptions.map((option) => {
                  const active = groupBy === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setGroupBy(option.value)}
                      aria-pressed={active}
                      className={`rounded-full px-4 py-1 text-xs font-semibold transition ${
                        active ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-indigo-700"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* --- 季型分组提示 --- */}
            {!loading && items.length > 0 && !userSeason && groupBy === "skin" && (
              <p className="rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-indigo-700">
                完成一次 AI 色彩诊断后，衣橱将按「适合你的季型」智能分组。
                <Link href="/upload" className="ml-1 font-semibold underline underline-offset-2">
                  前往诊断
                </Link>
              </p>
            )}

            {/* --- 衣物网格（按所选方式分组） --- */}
            {loading ? (
              <div className="flex items-center justify-center py-12 text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-indigo-200 bg-white/50 px-6 py-12 text-center text-sm text-slate-500">
                <p>{items.length === 0 ? "衣橱还是空的，上传第一件衣物吧。" : "没有符合条件的衣物。"}</p>
                {items.length === 0 && (
                  <div className="mt-4 flex flex-wrap justify-center gap-3">
                    <Link href={buildCreateHref({ source: "wardrobe", mode: "manual" })} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                      手动上传创作
                    </Link>
                    <Link href={buildCreateHref({ source: "wardrobe", mode: "manual" })} className="rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
                      使用虚拟方案
                    </Link>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {groupedItems.map((group) => (
                  <div key={group.title || "all"} className="flex flex-col gap-3">
                    {group.title && (
                      <h2 className="flex items-baseline gap-2 text-base font-bold text-slate-950">
                        {group.title}
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700">
                          {group.items.length} 件
                        </span>
                      </h2>
                    )}
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                      {group.items.map((item) => {
                        const colorSeason = colorSeasons[item.id] ?? "";
                        const thickness = thicknessOfMaterial(item.material ?? "");
                        const needsPatch = isClothingCategory(item.category) && !(item.material ?? "");
                        return (
                          <div
                            key={item.id}
                            className="group relative flex flex-col overflow-hidden rounded-2xl border border-indigo-100 bg-white/80"
                          >
                            <div className="relative aspect-square overflow-hidden bg-white">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={item.imageUrl} alt={item.name} className="h-full w-full object-contain" />
                              <div className="absolute right-2 top-2 flex gap-1.5 opacity-0 transition group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={() => setEditItem(item)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-indigo-600 shadow transition hover:bg-white"
                                aria-label="编辑"
                                disabled={submitting}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-rose-600 shadow transition hover:bg-white"
                                aria-label="删除"
                                disabled={submitting}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                            </div>
                            <div className="flex flex-col gap-1.5 p-3">
                              <p className="truncate text-sm font-semibold text-slate-900">{item.name}</p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                                  {WARDROBE_CATEGORY_LABELS[item.category]}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                                  {`适穿 ${item.seasonTag.map((tag) => WEARABLE_SEASON_SHORT[tag]).join("/")}`}
                                </span>
                                {colorSeason && (
                                  <span className="rounded-full bg-violet-50 px-2 py-0.5 font-medium text-violet-700">
                                    {`${COLOR_SEASON_LABELS[colorSeason]}色系`}
                                  </span>
                                )}
                                {thickness && (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                                    {WARDROBE_THICKNESS_LABELS[thickness]}
                                  </span>
                                )}
                                {needsPatch && (
                                  <button
                                    type="button"
                                    onClick={() => setPatchItem(item)}
                                    className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 transition hover:bg-amber-200"
                                  >
                                    待补录
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="inline-block h-4 w-4 rounded-full border border-slate-200"
                                  style={{ backgroundColor: item.colorHex }}
                                  aria-hidden="true"
                                />
                                <span className="text-[11px] font-mono uppercase text-slate-500">{item.colorHex}</span>
                              </div>
                              <Link
                                href={buildCreateHref({ source: "wardrobe", mode: "manual", itemId: item.id })}
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                              >
                                <PenLine className="h-3 w-3" aria-hidden="true" />用于创作
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
              </>
            )}

            {patchItem && (
              <ItemPatchModal
                item={patchItem}
                onClose={() => setPatchItem(null)}
                onSaved={() => {
                  setPatchItem(null);
                  void loadItems();
                }}
              />
            )}

            {editItem && (
              <ItemEditModal
                item={editItem}
                onClose={() => setEditItem(null)}
                onSaved={() => {
                  setEditItem(null);
                  void loadItems();
                }}
              />
            )}

            {cropSource && (
              <ImageCropperModal
                imageSrc={cropSource.url}
                fileName={cropSource.name}
                onConfirm={(file) => {
                  URL.revokeObjectURL(cropSource.url);
                  setCropSource(null);
                  void applySelectedFile(file);
                }}
                onSkip={() => {
                  URL.revokeObjectURL(cropSource.url);
                  setCropSource(null);
                  void applySelectedFile(cropSource.original);
                }}
                onCancel={() => {
                  URL.revokeObjectURL(cropSource.url);
                  setCropSource(null);
                }}
              />
            )}

            {activeTab === "inspire" && <OutfitInspirationForm />}
          </div>
        </section>
        <FooterGradient />
      </main>
    </ProtectedRoute>
  );
}
