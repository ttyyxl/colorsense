"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Palette, PenLine, RefreshCw, Shirt, Sparkles } from "lucide-react";
import { buildCreateHref } from "@/lib/create-workbench";
import html2canvas from "html2canvas-pro";
import { Suspense, useEffect, useRef, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { FooterGradient } from "@/components/home/FooterGradient";
import { useAuth } from "@/lib/useAuth";
import { getAuthToken } from "@/lib/client/api";
import type { OutfitHistoryRecord, OutfitInspirationApiResponse, OutfitInspirationRequest, OutfitInspirationResult, OutfitItemSlot, OutfitLookResult } from "@/lib/outfit-types";
import { EMPTY_RESULT, normalizeOutfitResult } from "@/lib/outfit-types";
import { itemRecommendationToText } from "@/lib/outfit-ai-types";
import { washHex } from "@/lib/garment-style";

interface StoredOutfitResult {
  request: OutfitInspirationRequest;
  result: OutfitInspirationResult;
  source: "mock" | "ai";
  outfitId?: string;
  resultId?: string;
  imageUrl?: string;
  createdAt?: string;
}

const EMPTY_REQUEST: OutfitInspirationRequest = {
  season: "",
  profile: {
    favoriteColors: [],
    stylePreferences: [],
    makeupPreference: "",
  },
  scene: "daily",
  occasion: "",
  mood: "",
  weather: null,
};

function asString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

function normalizeRequest(request: Partial<OutfitInspirationRequest> | null | undefined): OutfitInspirationRequest {
  const profile = (request?.profile ?? {}) as Partial<OutfitInspirationRequest["profile"]> & { rawProfile?: unknown };
  const weather = request?.weather && typeof request.weather === "object" ? (request.weather as NonNullable<OutfitInspirationRequest["weather"]>) : null;

  return {
    season: asString(request?.season),
    profile: {
      favoriteColors: asStringList(profile.favoriteColors),
      stylePreferences: asStringList(profile.stylePreferences),
      makeupPreference: asString(profile.makeupPreference),
      rawProfile: profile.rawProfile ?? null,
    },
    scene: request?.scene === "travel" ? "travel" : "daily",
    occasion: asString(request?.occasion),
    mood: asString(request?.mood),
    weather: weather
      ? {
          city: asString(weather.city),
          temperature: asString(weather.temperature),
          condition: asString(weather.condition),
          source: weather.source === "weatherapi" || weather.source === "mock" ? weather.source : undefined,
        }
      : null,
  };
}

function normalizeResult(result: unknown): OutfitInspirationResult {
  // 新格式 { looks: [...] } 与旧的单套对象统一归一化
  return normalizeOutfitResult(result);
}

function normalizeStoredResult(raw: unknown): StoredOutfitResult | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const root = raw as Record<string, unknown>;
  return {
    request: normalizeRequest(root.request as Partial<OutfitInspirationRequest> | null | undefined),
    result: normalizeResult(root.result as Partial<OutfitInspirationResult> | null | undefined),
    source: root.source === "mock" ? "mock" : "ai",
    outfitId: asString(root.outfitId),
    resultId: asString(root.resultId),
    imageUrl: asString(root.imageUrl),
    createdAt: asString(root.createdAt),
  };
}

function formatStamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function isRequestReady(request: OutfitInspirationRequest) {
  return Boolean(request.season && request.occasion && request.mood);
}

function storedFromRecord(record: OutfitHistoryRecord): StoredOutfitResult {
  return {
    request: record.request,
    result: record.result,
    source: record.source,
    outfitId: record.outfitId ?? record.id,
    resultId: record.resultId ?? record.id,
    imageUrl: record.imageUrl,
    createdAt: record.createdAt,
  };
}

async function persistOutfitRecord(
  token: string,
  payload: {
    request: OutfitInspirationRequest;
    result: OutfitInspirationResult;
    source: "mock" | "ai";
    imageUrl?: string;
    recordId?: string;
  },
) {
  const endpoint = payload.recordId ? `/api/outfit-records/${encodeURIComponent(payload.recordId)}` : "/api/outfit-records";
  const response = await fetch(endpoint, {
    method: payload.recordId ? "PUT" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      request: payload.request,
      result: payload.result,
      source: payload.source,
      ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
    }),
  });
  const responsePayload = (await response.json().catch(() => ({}))) as { success?: boolean; id?: string; error?: string };
  if (!response.ok || !responsePayload.success) {
    throw new Error(responsePayload.error ?? "OUTFIT_RECORD_SAVE_FAILED");
  }
  return responsePayload.id ?? payload.recordId ?? "";
}

function OutfitResultContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser } = useAuth();
  const contentRef = useRef<HTMLDivElement>(null);
  const [stored, setStored] = useState<StoredOutfitResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeLook, setActiveLook] = useState(0);
  const recordId = searchParams.get("id")?.trim() ?? "";

  useEffect(() => {
    const raw = sessionStorage.getItem("colorsense-outfit-result");
    if (!raw) {
      return;
    }

    try {
      setStored(normalizeStoredResult(JSON.parse(raw)));
    } catch {
      sessionStorage.removeItem("colorsense-outfit-result");
    }
  }, []);

  useEffect(() => {
    if (!recordId || !currentUser) {
      return;
    }

    let ignore = false;

    async function loadRecord() {
      setError("");
      try {
        if (!currentUser) {
          setError("请先登录后查看穿搭记录。");
          return;
        }

        const token = await getAuthToken();
        const response = await fetch(`/api/outfit-records/${encodeURIComponent(recordId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await response.json().catch(() => ({}))) as { success?: boolean; record?: OutfitHistoryRecord; error?: string };
        if (!response.ok || !payload.success || !payload.record) {
          throw new Error(payload.error ?? "OUTFIT_DETAIL_FAILED");
        }

        const nextStored = storedFromRecord(payload.record);
        if (!ignore) {
          setStored(nextStored);
          sessionStorage.setItem("colorsense-outfit-result", JSON.stringify(nextStored));
        }
      } catch (loadError) {
        if (!ignore) {
          setError(loadError instanceof Error ? loadError.message : "绌挎惌鏃ヨ璇︽儏璇诲彇澶辫触锛岃绋嶅悗閲嶈瘯銆?");
        }
      }
    }

    void loadRecord();

    return () => {
      ignore = true;
    };
  }, [currentUser, recordId]);

  async function saveResult() {
    const card = contentRef.current;
    if (!card) {
      setError("未找到可保存的结果区域。");
      return;
    }

    setIsSaving(true);
    setNotice("");
    setError("");

    try {
      const canvas = await html2canvas(card, {
        backgroundColor: "#ffffff",
        scale: 2,
        useCORS: true,
        logging: process.env.NODE_ENV !== "production",
      });
      const imageUrl = canvas.toDataURL("image/png");
      downloadDataUrl(imageUrl, `outfit-${formatStamp()}.png`);

      const nextRecord = {
        request: stored?.request ?? EMPTY_REQUEST,
        result: stored?.result ?? EMPTY_RESULT,
        source: stored?.source ?? "ai",
      };

      let recordId = stored?.outfitId || stored?.resultId || "";
      if (currentUser) {
        try {
          const token = await getAuthToken();
          if (!token) {
            throw new Error("登录已过期，请重新登录。");
          }
          recordId = await persistOutfitRecord(token, {
            ...nextRecord,
            recordId,
          });
        } catch (syncError) {
          console.warn("[outfit-result-save] PNG downloaded but history sync failed", {
            message: syncError instanceof Error ? syncError.message : String(syncError),
          });
        }
      }

      const nextStored: StoredOutfitResult = {
        request: nextRecord.request,
        result: nextRecord.result,
        source: nextRecord.source,
        imageUrl: stored?.imageUrl,
        createdAt: stored?.createdAt ?? new Date().toISOString(),
        outfitId: recordId || stored?.outfitId,
        resultId: recordId || stored?.resultId,
      };

      setStored(nextStored);
      sessionStorage.setItem("colorsense-outfit-result", JSON.stringify(nextStored));
      setNotice("PNG 已下载。");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "保存失败，请稍后重试。");
    } finally {
      setIsSaving(false);
    }
  }

  async function regenerateResult() {
    const request = stored?.request ?? EMPTY_REQUEST;
    if (!isRequestReady(request)) {
      setError("当前记录缺少季型、场合或心情，暂时无法重新生成。");
      return;
    }

    setIsRegenerating(true);
    setNotice("");
    setError("");

    try {
      const token = await getAuthToken();
      const response = await fetch("/api/outfit-inspiration", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request),
      });
      const payload = (await response.json()) as OutfitInspirationApiResponse;

      if (!response.ok || !payload.success) {
        throw new Error(payload.success ? "OUTFIT_REGENERATE_FAILED" : payload.error ?? "OUTFIT_REGENERATE_FAILED");
      }

      const nextResult = payload.data;
      const source = payload.source === "mock" ? "mock" : "ai";
      const nextStored: StoredOutfitResult = {
        request,
        result: nextResult,
        source,
        createdAt: new Date().toISOString(),
      };

      if (currentUser) {
        const token = await getAuthToken();
        if (!token) {
          throw new Error("登录已过期，请重新登录。");
        }
        const recordId = await persistOutfitRecord(token, {
          request,
          result: nextResult,
          source,
        });
        nextStored.outfitId = recordId;
        nextStored.resultId = recordId;
      }

      setStored(nextStored);
      sessionStorage.setItem("colorsense-outfit-result", JSON.stringify(nextStored));
      setNotice("已重新生成新的穿搭结果，并写入历史记录。");
      const nextId = nextStored.resultId || nextStored.outfitId;
      if (nextId) {
        router.push(`/outfit/result?id=${encodeURIComponent(nextId)}`);
      }
    } catch (regenError) {
      setError(regenError instanceof Error ? regenError.message : "重新生成失败，请稍后重试。");
    } finally {
      setIsRegenerating(false);
    }
  }

  const request = stored?.request ?? EMPTY_REQUEST;
  const result = stored?.result ?? EMPTY_RESULT;
  const lookCount = result.looks.length;
  // 切换记录/重新生成后方案数可能变化，夹紧当前选中下标
  const safeLookIndex = Math.min(activeLook, Math.max(lookCount - 1, 0));
  const createOutfitId = stored?.outfitId || stored?.resultId || "";
  const look: OutfitLookResult = result.looks[safeLookIndex] ?? EMPTY_RESULT.looks[0];
  const hasResult = Boolean(stored && lookCount > 0 && look.theme);

  return (
    <ProtectedRoute>
      <main className="min-h-screen bg-gradient-to-br from-white via-indigo-50 to-white">
        <Navbar />
        <section className="mx-auto max-w-4xl px-6 py-8">
          {!hasResult ? (
            <div className="rounded-3xl border border-amber-200 bg-white p-7 shadow-xl shadow-indigo-100">
              <p className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                穿搭结果
              </p>
              <h1 className="mt-4 text-2xl font-bold text-slate-950">当前没有可展示的穿搭结果</h1>
              <p className="mt-3 leading-7 text-slate-600">请重新生成一套穿搭，或者返回穿搭页面继续操作。</p>
              <Link href="/outfit" className="mt-6 inline-flex rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white">
                去生成穿搭
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              <div ref={contentRef} className="space-y-5">
                <header className="rounded-3xl bg-gradient-to-br from-indigo-600 to-purple-600 p-6 text-white shadow-xl shadow-indigo-100">
                  <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    穿搭灵感结果
                  </p>
                  <h1 className="mt-4 text-3xl font-bold">{look.theme || "穿搭结果"}</h1>
                  <p className="mt-3 text-sm text-indigo-100">
                    {request.weather?.city || "未知城市"} / {request.occasion || "未知场合"} / {request.mood || "未知心情"}
                  </p>
                </header>

                {lookCount > 1 && (
                  <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-700">
                      共 {lookCount} 套方案，当前第 {safeLookIndex + 1} 套
                    </h2>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {result.looks.map((option, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => setActiveLook(index)}
                          aria-pressed={index === safeLookIndex}
                          className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                            index === safeLookIndex
                              ? "border-indigo-600 bg-indigo-600 text-white shadow"
                              : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                          }`}
                        >
                          方案 {index + 1}
                          {option.theme ? ` · ${option.theme}` : ""}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="inline-flex items-center gap-2 text-lg font-bold text-slate-950">
                    <Shirt className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                    基本信息
                  </h2>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <Meta label="季型" value={request.season || "未知季型"} />
                    <Meta label="场景" value={request.scene === "travel" ? "旅行" : "日常"} />
                    <Meta label="场合" value={request.occasion || "未知场合"} />
                    <Meta label="心情" value={request.mood || "未知心情"} />
                    <Meta label="城市" value={request.weather?.city || "未填写"} />
                    <Meta label="天气" value={request.weather?.condition || "未填写"} />
                  </div>
                </section>

                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="inline-flex items-center gap-2 text-lg font-bold text-slate-950">
                    <Palette className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                    推荐色彩
                  </h2>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {look.color_palette.length > 0 ? (
                      look.color_palette.map((color) => (
                        <div key={color} className="flex items-center gap-2 rounded-2xl border border-slate-200 px-3 py-2">
                          <span className="h-8 w-8 rounded-full border border-slate-200" style={{ backgroundColor: color }} />
                          <span className="text-sm text-slate-700">{color}</span>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-slate-500">暂无可展示的颜色建议。</p>
                    )}
                  </div>
                </section>

                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="inline-flex items-center gap-2 text-lg font-bold text-slate-950">
                    <Shirt className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                    搭配卡片
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">平铺视角：按穿搭位置摆放，编号为穿衣顺序，悬停可前置查看</p>
                  <OutfitMontage look={look} />
                  <h3 className="mt-6 text-sm font-bold text-slate-700">单品明细</h3>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <Item label="上装" value={look.item_recommendations.top} />
                    <Item label="下装" value={look.item_recommendations.bottom} />
                    <Item label="外套" value={look.item_recommendations.outerwear} />
                    <Item label="鞋子" value={look.item_recommendations.shoes} />
                    <Item label="包袋" value={look.item_recommendations.bag} />
                    {look.item_recommendations.accessories.length > 0 ? (
                      look.item_recommendations.accessories.map((slot, index) => (
                        <Item
                          key={index}
                          label={look.item_recommendations.accessories.length > 1 ? `配饰 ${index + 1}` : "配饰"}
                          value={slot}
                        />
                      ))
                    ) : (
                      <Item label="配饰" value="" />
                    )}
                  </div>
                </section>

                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-lg font-bold text-slate-950">妆容建议</h2>
                  <p className="mt-3 leading-7 text-slate-600">{look.makeup_advice || "暂无妆容建议。"}</p>
                </section>

                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-lg font-bold text-slate-950">推荐原因</h2>
                  <p className="mt-3 leading-7 text-slate-600">{look.reason || "暂无推荐说明。"}</p>
                </section>
              </div>

              {(notice || error) && (
                <div className={`rounded-2xl border px-4 py-3 text-sm ${error ? "border-red-100 bg-red-50 text-red-700" : "border-emerald-100 bg-emerald-50 text-emerald-700"}`}>
                  {error || notice}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void saveResult()}
                  disabled={isSaving}
                  className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-white px-5 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {isSaving ? "保存中..." : "保存结果"}
                </button>
                <button
                  type="button"
                  onClick={() => void regenerateResult()}
                  disabled={isRegenerating}
                  className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-white px-5 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${isRegenerating ? "animate-spin" : ""}`} aria-hidden="true" />
                  {isRegenerating ? "生成中..." : "重新生成"}
                </button>
                <Link
                  href={buildCreateHref(
                    createOutfitId
                      ? { source: "outfit", mode: "manual", outfitId: createOutfitId, lookIndex: safeLookIndex }
                      : { source: "outfit", mode: "manual" },
                  )}
                  className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-white px-5 font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  去创作
                </Link>
                <Link href="/history" className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 font-semibold text-slate-700 hover:bg-slate-50">
                  <Shirt className="h-4 w-4" aria-hidden="true" />
                  查看历史
                </Link>
                <Link href="/" className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 font-semibold text-white hover:bg-indigo-700">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  返回首页
                </Link>
              </div>
            </div>
          )}
        </section>
        <FooterGradient />
      </main>
    </ProtectedRoute>
  );
}

export default function OutfitResultPage() {
  return (
    <Suspense fallback={<div>正在加载穿搭结果...</div>}>
      <OutfitResultContent />
    </Suspense>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-4">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-2 leading-7 text-slate-800">{value || "未填写"}</p>
    </div>
  );
}

/**
 * 单块拼图：有衣橱抠图就显示实物，AI 建议的新增品没有图就显示文字标签；
 * 轻微旋转 + 投影营造平铺桌面的随性感。高度用固定像素（html2canvas 不支持 aspect-ratio，
 * 而「保存结果」要截图，所以不能用百分比比例盒子）。
 */
function MontageTile({
  slot,
  label,
  step,
  rotate,
  flex,
}: {
  slot: OutfitItemSlot;
  label: string;
  step: number;
  rotate: string;
  flex: string;
}) {
  const item = typeof slot === "object" && slot !== null ? slot : null;
  const text = itemRecommendationToText(slot);
  const hasImage = Boolean(item?.image_url);
  const origin = item ? (item.from_wardrobe ? "我的衣物" : "建议新增") : "无建议";
  const originTone = item
    ? item.from_wardrobe
      ? "bg-emerald-100 text-emerald-700"
      : "bg-amber-100 text-amber-700"
    : "bg-slate-100 text-slate-400";

  return (
    <div
      className={`group relative z-0 min-w-0 transition-shadow hover:z-20 ${flex}`}
      style={{ transform: `rotate(${rotate})` }}
    >
      <div className="relative overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-slate-100 group-hover:shadow-xl">
        <span
          className="absolute left-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white shadow"
          aria-hidden="true"
        >
          {step}
        </span>
        {hasImage ? (
          <div className="h-24 w-full bg-white sm:h-40">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item?.image_url} alt={text || label} className="h-full w-full object-contain" />
          </div>
        ) : text ? (
          <div className="flex h-24 w-full items-center border-2 border-dashed border-amber-200 bg-amber-50/60 p-3 text-center text-xs font-medium leading-5 text-amber-900 sm:h-40">
            {text}
          </div>
        ) : (
          <div className="flex h-24 w-full items-center justify-center border-2 border-dashed border-slate-200 text-xs text-slate-300 sm:h-40">
            无
          </div>
        )}
        <div className="flex items-center gap-1.5 border-t border-slate-100 bg-white/95 px-2 py-1">
          <span className="text-[10px] font-bold text-slate-500">{label}</span>
          {item?.hex && (
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border border-slate-200"
              style={{ backgroundColor: item.hex }}
              aria-hidden="true"
            />
          )}
          <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[9px] font-bold ${originTone}`}>{origin}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Lookbook 拼贴板：按身体结构摆放单品——从上到下三行依次是
 * （外套｜上装｜包袋）→（配饰（可多件）｜下装）→（鞋子居中），对应头肩→腰腿→脚的位置；
 * 用 flexbox 布局保证「保存结果」截图时排版不塌陷。
 */
function OutfitMontage({ look }: { look: OutfitLookResult }) {
  const palette = look.color_palette;
  const background =
    palette.length >= 2
      ? `linear-gradient(135deg, ${washHex(palette[0])}, ${washHex(palette[2] ?? palette[1])}, ${washHex(palette[palette.length - 1])})`
      : "linear-gradient(135deg,#eef2ff,#fdf2f8)";

  const slots = look.item_recommendations;
  const accessories = slots.accessories;
  const multiAccessory = accessories.length > 1;

  return (
    <div
      className="mt-4 flex flex-col gap-2 rounded-3xl p-3 ring-1 ring-slate-100 sm:gap-3 sm:p-5"
      style={{ background }}
      aria-label="穿搭平铺预览"
    >
      <div className="flex items-stretch gap-2 sm:gap-3">
        <MontageTile slot={slots.outerwear} label="外套" step={3} rotate="-2deg" flex="flex-1" />
        <MontageTile slot={slots.top} label="上装" step={1} rotate="-1deg" flex="flex-[1.35]" />
        <MontageTile slot={slots.bag} label="包袋" step={5} rotate="1.5deg" flex="flex-1" />
      </div>
      <div className="-mt-1 flex items-stretch gap-2 sm:-mt-2 sm:gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-stretch gap-2 sm:gap-3">
          {accessories.length > 0 ? (
            accessories.map((slot, index) => (
              <MontageTile
                key={index}
                slot={slot}
                label={multiAccessory ? `配饰${index + 1}` : "配饰"}
                step={6 + index}
                rotate={index % 2 === 0 ? "2deg" : "-1deg"}
                flex="min-w-[28%] flex-1"
              />
            ))
          ) : (
            <MontageTile slot="" label="配饰" step={6} rotate="2deg" flex="flex-1" />
          )}
        </div>
        <MontageTile slot={slots.bottom} label="下装" step={2} rotate="1deg" flex="flex-[1.35]" />
        <div className="flex-1" aria-hidden="true" />
      </div>
      <div className="-mt-1 flex items-stretch gap-2 sm:-mt-2 sm:gap-3">
        <div className="flex-1" aria-hidden="true" />
        <MontageTile slot={slots.shoes} label="鞋子" step={4} rotate="-1deg" flex="flex-[1.1]" />
        <div className="flex-1" aria-hidden="true" />
      </div>
    </div>
  );
}

function Item({ label, value }: { label: string; value: OutfitItemSlot }) {
  const item = typeof value === "object" && value !== null ? value : null;
  const text = itemRecommendationToText(value);

  return (
    <div className="rounded-2xl bg-slate-50 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        {item && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              item.from_wardrobe ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            }`}
          >
            {item.from_wardrobe ? "我的衣物" : "建议新增"}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-start gap-3">
        {item?.image_url && (
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.image_url} alt={text} className="h-full w-full object-contain" />
          </div>
        )}
        <div className="min-w-0">
          <p className="leading-7 text-slate-800">{text || "暂无建议"}</p>
          {item?.hex && (
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
              <span
                className="inline-block h-3 w-3 rounded-full border border-slate-200"
                style={{ backgroundColor: item.hex }}
                aria-hidden="true"
              />
              <span className="font-mono uppercase">{item.hex}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
