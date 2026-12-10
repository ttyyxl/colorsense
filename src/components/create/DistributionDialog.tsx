"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, ExternalLink, Loader2, Send, X } from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { submitCommunityPost } from "@/lib/client/member-c";
import { fetchImageFile } from "@/lib/client/share-images";
import { useAuth } from "@/lib/useAuth";
import {
  PLATFORM_DEFINITIONS,
  buildAllPlatformCopies,
  charCount,
  formatCopyAsText,
  validatePlatformCopy,
  type PlatformCopy,
  type PlatformKey,
} from "@/lib/platform-copy";
import type { CreationParams } from "@/lib/create-parameters";
import type { PostMediaItem } from "@/lib/member-c/types";
import type { CreateMode } from "@/lib/create-workbench";

interface DistributionDialogProps {
  open: boolean;
  onClose: () => void;
  content: string;
  params: CreationParams;
  /** 当前可分发图片（最多 9 张）；虚拟方案或未生成图卡时为空数组。 */
  imageUrls: string[];
  mode: CreateMode;
  /** 打开小红书笔记预览与辅助发布面板。 */
  onOpenXhsPublish?: (copy: PlatformCopy) => void;
}

/** 有网页发布入口的外部平台；朋友圈没有开放网页入口。 */
const EXTERNAL_PUBLISH_LINKS: Partial<Record<PlatformKey, string>> = {
  xiaohongshu: "https://creator.xiaohongshu.com/publish/publish",
  douyin: "https://creator.douyin.com/creator-micro/content/upload",
  weibo: "https://weibo.com",
};

async function uploadCommunityMedia(file: File): Promise<{ url: string; width?: number; height?: number }> {
  const form = new FormData();
  form.append("file", file);
  const response = await apiFetch("/api/community/media/upload", {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(150_000),
  });
  const payload = (await response.json().catch(() => null)) as
    | { asset?: { url: string; width?: number; height?: number }; message?: string }
    | null;
  if (!response.ok || !payload?.asset) {
    throw new Error(payload?.message || `图片上传失败（${response.status}），请稍后重试。`);
  }
  return payload.asset;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `post-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

/**
 * 一键分发弹窗：
 * - 站内社区：直接上传图片并提交审核；
 * - 外部平台：无开放发布接口，提供复制文案、下载图片、打开发布页与手动标记状态。
 */
export function DistributionDialog({
  open,
  onClose,
  content,
  params,
  imageUrls,
  mode,
  onOpenXhsPublish,
}: DistributionDialogProps) {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const copies = useMemo(() => buildAllPlatformCopies({ content, params }), [content, params]);
  const externalPlatforms = useMemo(
    () => PLATFORM_DEFINITIONS.filter((platform) => platform.key !== "community"),
    [],
  );

  const [notice, setNotice] = useState("");
  const [copiedKey, setCopiedKey] = useState<PlatformKey | null>(null);
  const [published, setPublished] = useState<Partial<Record<PlatformKey, boolean>>>({});
  const [siteState, setSiteState] = useState<"idle" | "submitting" | "done">("idle");
  const [siteError, setSiteError] = useState("");
  const [sitePostId, setSitePostId] = useState<string | null>(null);
  const [portraitAuthorized, setPortraitAuthorized] = useState(params.mode !== "real_person");
  const [idempotencyKey, setIdempotencyKey] = useState(createIdempotencyKey);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const publishedCount = externalPlatforms.filter((platform) => published[platform.key]).length;

  async function handleCopy(key: PlatformKey, copy: PlatformCopy) {
    try {
      await navigator.clipboard.writeText(formatCopyAsText(copy));
      setCopiedKey(key);
      setNotice(`已复制「${copyTitle(copy)}」文案，可到对应平台粘贴发布。`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setNotice("复制失败，请手动选择文案复制。");
    }
  }

  async function handleDownloadImages(key: PlatformKey) {
    if (imageUrls.length === 0) {
      setNotice("当前没有可分发图片，将只分发文案。");
      return;
    }
    try {
      for (const [index, imageUrl] of imageUrls.entries()) {
        const file = await fetchImageFile(imageUrl);
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = `colorsense-${key}-${index + 1}.${file.name.split(".").pop() ?? "jpg"}`;
        link.click();
        URL.revokeObjectURL(url);
      }
      setNotice(`已下载 ${imageUrls.length} 张图片，可到对应平台上传配图。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "图片下载失败，请稍后重试。");
    }
  }

  function handleOpenPlatform(key: PlatformKey) {
    const url = EXTERNAL_PUBLISH_LINKS[key];
    if (!url) {
      setNotice("朋友圈没有网页发布入口，请在微信 App 内粘贴文案和图片发布。");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
    setNotice("已打开平台发布页，请粘贴文案并上传图片。");
  }

  function togglePublished(key: PlatformKey) {
    setPublished((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handlePublishCommunity() {
    setSiteError("");
    setNotice("");
    if (authLoading) {
      setSiteError("正在确认登录状态，请稍后再试。");
      return;
    }
    if (!isAuthenticated) {
      setSiteError("请先登录后再发布到站内社区。");
      return;
    }
    if (!content.trim()) {
      setSiteError("请先填写文案，再发布到站内社区。");
      return;
    }
    if (params.mode === "real_person" && !portraitAuthorized) {
      setSiteError("真人出镜需先勾选人像授权确认。");
      return;
    }

    setSiteState("submitting");
    try {
      const copy = copies.community;
      const media: PostMediaItem[] = [];
      for (const [index, imageUrl] of imageUrls.entries()) {
        const file = await fetchImageFile(imageUrl);
        const asset = await uploadCommunityMedia(file);
        media.push({
          url: asset.url,
          alt: `${copy.title || "穿搭图片"}${index > 0 ? ` ${index + 1}` : ""}`.slice(0, 160),
          width: asset.width,
          height: asset.height,
          order: index,
          isAiGenerated: mode === "ai",
        });
      }
      const result = await submitCommunityPost({
        title: copy.title.trim() || undefined,
        content: copy.body.trim(),
        media,
        tags: copy.tags,
        sourceType: mode === "ai" ? "ai_draft" : "manual",
        isAiGenerated: mode === "ai",
        allowRecreation: false,
        userConfirmed: true,
        idempotencyKey,
      });
      setSitePostId(result.post.id);
      setSiteState("done");
      setIdempotencyKey(createIdempotencyKey());
    } catch (error) {
      setSiteState("idle");
      setSiteError(error instanceof Error ? error.message : "提交失败，请稍后重试。");
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/45 p-4 sm:p-8" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="一键分发"
        className="w-full max-w-3xl rounded-3xl bg-white p-5 shadow-2xl sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#181698]">一键分发</h2>
            <p className="mt-1 text-xs text-slate-400">
              站内社区可直接提交审核；其他平台无开放发布接口，按提示复制文案与图片后手动发布。
            </p>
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

        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-full bg-[#eef6ff] px-2.5 py-1 font-semibold text-[#181698]">
            {imageUrls.length > 0 ? `将附带 ${imageUrls.length} 张图片` : "无图片，仅分发文案"}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-500">
            外部平台已标记 {publishedCount}/{externalPlatforms.length}
          </span>
          {notice && <span className="text-emerald-600">{notice}</span>}
        </div>

        {!content.trim() && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
            还没有填写文案：站内发布需要先填写文案；外部平台仍可复制模板或填写后再分发。
          </p>
        )}

        {/* 站内社区 */}
        <section className="mt-5 rounded-2xl border border-[#81bfe9]/30 bg-[#eef6ff]/45 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#181698]">站内社区</h3>
              <p className="mt-0.5 text-[11px] text-slate-500">自动带入文案与图片，提交后进入审核。</p>
            </div>
            {siteState === "done" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" />已提交审核
              </span>
            ) : (
              <button
                type="button"
                onClick={handlePublishCommunity}
                disabled={siteState === "submitting"}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2320b8] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {siteState === "submitting" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {siteState === "submitting" ? "正在提交..." : "提交站内审核"}
              </button>
            )}
          </div>

          <CopyPreview copy={copies.community} className="mt-3" />

          {params.mode === "real_person" && siteState !== "done" && (
            <label className="mt-2 flex items-center gap-2 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={portraitAuthorized}
                onChange={(event) => setPortraitAuthorized(event.target.checked)}
              />
              我确认已获得出镜人像授权，仅用于本次内容发布
            </label>
          )}

          {siteError && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-600">{siteError}</p>}

          {siteState === "done" && sitePostId && (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
              <span className="text-emerald-700">已进入审核队列，审核通过后自动公开。</span>
              <Link
                href={`/community/posts/${sitePostId}`}
                className="font-semibold text-[#181698] underline underline-offset-4"
                onClick={onClose}
              >
                查看作品
              </Link>
            </div>
          )}
        </section>

        {/* 外部平台 */}
        <section className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-[#181698]">小红书 / 朋友圈 / 抖音 / 微博</h3>
            <span className="text-[11px] text-slate-400">复制文案与图片后，到对应平台手动确认发布</span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {externalPlatforms.map((platform) => {
              const copy = copies[platform.key];
              const issues = validatePlatformCopy(copy);
              const hasLink = Boolean(EXTERNAL_PUBLISH_LINKS[platform.key]);
              const isPublished = Boolean(published[platform.key]);
              return (
                <div key={platform.key} className="rounded-2xl border border-[#81bfe9]/25 bg-white/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#181698]">{platform.label}</span>
                    {isPublished ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        已发布
                      </span>
                    ) : (
                      <span className={`text-[10px] ${issues.ok ? "text-slate-400" : "text-rose-500"}`}>
                        {issues.ok ? "符合平台限制" : "超出平台限制"}
                      </span>
                    )}
                  </div>

                  <CopyPreview copy={copy} compact className="mt-2" />

                  <div className="mt-2 text-[10px] text-slate-400">
                    正文 {charCount(copy.body)}/{platform.bodyLimit}
                    {platform.tagLimit > 0 ? ` · Tag ${copy.tags.length}/${platform.tagLimit}` : ""}
                    {!hasLink ? " · 需在微信 App 内发布" : ""}
                  </div>

                  {platform.key === "xiaohongshu" && onOpenXhsPublish && (
                    <button
                      type="button"
                      onClick={() => onOpenXhsPublish(copy)}
                      className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#181698] px-2 py-2 text-[11px] font-semibold text-white hover:bg-[#2320b8]"
                    >
                      <Send className="h-3 w-3" />笔记预览与发布
                    </button>
                  )}

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(platform.key, copy)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#81bfe9]/35 bg-white px-2 py-1.5 text-[11px] font-semibold text-[#181698] hover:bg-[#eef6ff]"
                    >
                      {copiedKey === platform.key ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === platform.key ? "已复制" : "复制文案"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadImages(platform.key)}
                      disabled={imageUrls.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#81bfe9]/35 bg-white px-2 py-1.5 text-[11px] font-semibold text-[#181698] hover:bg-[#eef6ff] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" />下载图片{imageUrls.length > 1 ? `(${imageUrls.length})` : ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPlatform(platform.key)}
                      disabled={!hasLink}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#81bfe9]/35 bg-white px-2 py-1.5 text-[11px] font-semibold text-[#181698] hover:bg-[#eef6ff] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ExternalLink className="h-3 w-3" />打开平台
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePublished(platform.key)}
                      aria-pressed={isPublished}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                        isPublished
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-white text-slate-500 hover:border-[#578af4]"
                      }`}
                    >
                      <Check className="h-3 w-3" />{isPublished ? "已发布" : "标记已发布"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#81bfe9]/20 pt-3">
          <p className="text-[11px] text-slate-400">
            外部平台的账号授权与自动发布需平台开放接口资质，当前不提供自动登录或代发。
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

function copyTitle(copy: PlatformCopy): string {
  const def = PLATFORM_DEFINITIONS.find((platform) => platform.key === copy.platform);
  return def?.label ?? "平台";
}

function CopyPreview({ copy, compact = false, className = "" }: { copy: PlatformCopy; compact?: boolean; className?: string }) {
  return (
    <div className={`rounded-xl border border-white bg-white/80 px-3 py-2 text-[11px] text-slate-600 ${className}`}>
      {copy.title && <p className="font-semibold text-[#181698]">{copy.title}</p>}
      <p className={`mt-1 whitespace-pre-wrap ${compact ? "max-h-20" : "max-h-28"} overflow-y-auto leading-relaxed`}>
        {copy.body}
      </p>
      {copy.tags.length > 0 && (
        <p className="mt-1 text-[#578af4]">{copy.tags.map((tag) => `#${tag}`).join(" ")}</p>
      )}
    </div>
  );
}
