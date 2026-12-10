"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PenLine } from "lucide-react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/lib/useAuth";
import { fetchCommunityFeed, submitCommunityPost } from "@/lib/client/member-c";
import { consumeCommunityHandoff, consumeCommunityHandoffImages } from "@/lib/client/community-handoff";
import { buildCreateHref } from "@/lib/create-workbench";
import {
  clearPublishDraft,
  loadPublishDraft,
  savePublishDraft,
} from "@/lib/client/community-draft";
import { MediaUploader, type UploadMediaItem } from "@/components/community/MediaUploader";
import type { PublicPostDTO } from "@/lib/member-c/types";

const BASELINE_TOPIC_SUGGESTIONS = ["日常穿搭", "季型显白", "通勤灵感", "色彩呼应", "早春搭配", "极简衣橱"];

export default function CommunityPublishPage() {
  const { currentUser, isAuthenticated, loading: authLoading } = useAuth();
  const uid = currentUser?.uid ?? null;

  const [mediaItems, setMediaItems] = useState<UploadMediaItem[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [showMoreSettings, setShowMoreSettings] = useState(false);
  const [isAiGenerated, setIsAiGenerated] = useState(false);
  const [allowRecreation, setAllowRecreation] = useState(false);

  const [recommendedTopics, setRecommendedTopics] = useState<string[]>(BASELINE_TOPIC_SUGGESTIONS);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [pendingFilesNotice, setPendingFilesNotice] = useState(false);
  const [draftHydratedForUid, setDraftHydratedForUid] = useState<string | null>(null);
  // B01：创作工作台 → 发布页的一次性图文接力提示与消费去重。
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [handoffConsumedForUid, setHandoffConsumedForUid] = useState<string | null>(null);
  const [handoffFiles, setHandoffFiles] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedPost, setSubmittedPost] = useState<PublicPostDTO | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `post-${Date.now()}`,
  );

  // Load real community topic tags from published posts (fallback cleanly to curated tags without fake metrics).
  useEffect(() => {
    let cancelled = false;
    fetchCommunityFeed({ feed: "recommended", limit: 15 })
      .then((res) => {
        if (cancelled) return;
        const collected: string[] = [];
        const seen = new Set<string>();
        for (const post of res.posts) {
          for (const tag of post.tags) {
            const clean = tag.trim().replace(/^#/, "");
            if (clean && !seen.has(clean)) {
              seen.add(clean);
              collected.push(clean);
            }
          }
        }
        const merged = [...collected];
        for (const fallback of BASELINE_TOPIC_SUGGESTIONS) {
          if (!seen.has(fallback) && merged.length < 8) {
            seen.add(fallback);
            merged.push(fallback);
          }
        }
        setRecommendedTopics(merged.slice(0, 8));
      })
      .catch(() => {
        if (!cancelled) {
          setRecommendedTopics(BASELINE_TOPIC_SUGGESTIONS);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Strict per-UID draft hydration & cross-user isolation.
  useEffect(() => {
    if (authLoading) return;

    if (!isAuthenticated || !uid) {
      setMediaItems([]);
      setTitle("");
      setContent("");
      setTags([]);
      setIsAiGenerated(false);
      setAllowRecreation(false);
      setRestoredNotice(null);
      setPendingFilesNotice(false);
      setDraftHydratedForUid(null);
      return;
    }

    if (draftHydratedForUid === uid) return;

    const draft = loadPublishDraft(uid);
    if (draft) {
      setTitle(draft.title);
      setContent(draft.content);
      setTags(draft.tags);
      setIsAiGenerated(draft.isAiGenerated);
      setAllowRecreation(draft.allowRecreation);
      setMediaItems(
        draft.uploadedMedia.map((m, idx) => ({
          localId: `draft-${idx}-${Date.now()}`,
          uploadedUrl: m.url,
          status: "uploaded" as const,
          progress: 100,
          mimeType: m.mimeType,
          width: m.width,
          height: m.height,
          alt: m.alt || `穿搭图片 ${idx + 1}`,
        })),
      );
      setPendingFilesNotice(draft.hadPendingLocalFiles);
      setRestoredNotice("已为你恢复上次未发布的草稿。");
    } else {
      setMediaItems([]);
      setTitle("");
      setContent("");
      setTags([]);
      setIsAiGenerated(false);
      setAllowRecreation(false);
      setRestoredNotice(null);
      setPendingFilesNotice(false);
    }

    setDraftHydratedForUid(uid);
  }, [authLoading, isAuthenticated, uid, draftHydratedForUid]);

  // B01：消费创作工作台接力的一次性文案与图片。
  // 仅在本账号草稿恢复完成后执行，且只注入空正文，避免覆盖用户已在写的内容；
  // 读取后立即清空接力数据，StrictMode 双调用也不会重复带入。
  useEffect(() => {
    if (authLoading || !isAuthenticated || !uid) return;
    if (draftHydratedForUid !== uid || handoffConsumedForUid === uid) return;
    setHandoffConsumedForUid(uid);
    const handoff = consumeCommunityHandoff();
    const images = consumeCommunityHandoffImages();
    if (images.length > 0) setHandoffFiles(images);
    if (handoff) {
      if (!content.trim()) setContent(handoff.content);
      if (!title.trim() && handoff.title) setTitle(handoff.title);
      if (tags.length === 0 && handoff.tags.length > 0) setTags(handoff.tags);
    }
    if (handoff || images.length > 0) {
      const parts = [
        handoff ? "文案" : "",
        handoff?.title ? "标题" : "",
        handoff?.tags.length ? "话题" : "",
        images.length > 0 ? `${images.length} 张图片` : "",
      ].filter(Boolean);
      setHandoffNotice(`已从创作工作台带入${parts.join("、")}，可继续编辑后发布。`);
    }
  }, [authLoading, isAuthenticated, uid, draftHydratedForUid, handoffConsumedForUid, content, title, tags]);

  // Debounced per-UID draft save (strips any blob/base64, records pending local files flag).
  useEffect(() => {
    if (authLoading || !isAuthenticated || !uid || draftHydratedForUid !== uid || submittedPost) {
      return;
    }

    const timer = window.setTimeout(() => {
      const uploadedMedia = mediaItems
        .filter((item) => item.status === "uploaded" && item.uploadedUrl)
        .map((item) => ({
          url: item.uploadedUrl!,
          alt: item.alt || "穿搭图片",
          mimeType: item.mimeType,
          width: item.width,
          height: item.height,
        }));
      const hadPendingLocalFiles = mediaItems.some((item) => item.status !== "uploaded");

      savePublishDraft(uid, {
        title,
        content,
        tags,
        isAiGenerated,
        allowRecreation,
        uploadedMedia,
        hadPendingLocalFiles,
      });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    authLoading,
    isAuthenticated,
    uid,
    draftHydratedForUid,
    submittedPost,
    title,
    content,
    tags,
    isAiGenerated,
    allowRecreation,
    mediaItems,
  ]);

  const uploadingCount = useMemo(
    () => mediaItems.filter((item) => item.status === "uploading").length,
    [mediaItems],
  );
  const failedCount = useMemo(
    () => mediaItems.filter((item) => item.status === "error").length,
    [mediaItems],
  );
  const uploadedMedia = useMemo(
    () => mediaItems.filter((item) => item.status === "uploaded" && Boolean(item.uploadedUrl)),
    [mediaItems],
  );

  function refreshIdempotencyKey() {
    setIdempotencyKey(
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `post-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    );
  }

  function addTag(rawTag: string) {
    const clean = rawTag.trim().replace(/^#+/, "").slice(0, 24);
    if (!clean) return;
    if (tags.includes(clean)) {
      setTagInput("");
      return;
    }
    if (tags.length >= 10) {
      setErrorMessage("最多添加 10 个话题标签。");
      return;
    }
    setTags((prev) => [...prev, clean]);
    setTagInput("");
    setErrorMessage(null);
    refreshIdempotencyKey();
  }

  function removeTag(tagToRemove: string) {
    setTags((prev) => prev.filter((item) => item !== tagToRemove));
    refreshIdempotencyKey();
  }

  function handleClearDraft() {
    if (uid) {
      clearPublishDraft(uid);
    }
    setMediaItems([]);
    setTitle("");
    setContent("");
    setTags([]);
    setTagInput("");
    setIsAiGenerated(false);
    setAllowRecreation(false);
    setRestoredNotice(null);
    setHandoffNotice(null);
    setPendingFilesNotice(false);
    setErrorMessage(null);
    refreshIdempotencyKey();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (uploadingCount > 0) {
      setErrorMessage(`还有 ${uploadingCount} 张图片正在上传，请等待完成后再发布。`);
      return;
    }
    if (failedCount > 0) {
      setErrorMessage(`有 ${failedCount} 张图片上传失败，请先点击图片上的“重试上传”或删除后再发布。`);
      return;
    }
    if (!content.trim() && uploadedMedia.length === 0) {
      setErrorMessage("请填写正文内容，或至少上传 1 张穿搭图片。");
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitCommunityPost({
        title: title.trim() || undefined,
        content: content.trim(),
        media: uploadedMedia.map((item, idx) => ({
          url: item.uploadedUrl!,
          alt: (title.trim() || item.alt || "穿搭图片").slice(0, 160),
          width: item.width,
          height: item.height,
          order: idx,
        })),
        tags,
        sourceType: "manual",
        isAiGenerated,
        allowRecreation,
        userConfirmed: true,
        idempotencyKey,
      });

      if (uid) {
        clearPublishDraft(uid);
      }
      setSubmittedPost(result.post);
      setRestoredNotice(null);
      setPendingFilesNotice(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "提交失败，已为你保留当前填写内容，请重试。");
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12">
          <div className="glass-card-strong mx-auto max-w-2xl rounded-[24px] p-8 text-center text-sm text-[#667694]">
            正在确认登录状态...
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12">
          <div className="glass-card-strong mx-auto max-w-md rounded-[24px] p-8 text-center">
            <h1 className="text-xl font-bold text-[#181698]">登录后即可发布穿搭灵感</h1>
            <p className="mt-2 text-sm font-light text-[#667694]">
              发帖仅需上传图片、写一段搭配心得并添加标签，季型信息将自动关联你的账号诊断结果。
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/login?next=/community/publish"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#578af4] px-6 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
              >
                立即登录
              </Link>
              <Link
                href="/community"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-6 text-sm font-semibold text-[#181698] hover:bg-white"
              >
                先逛逛社区
              </Link>
            </div>
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

  if (submittedPost) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12">
          <div className="glass-card-strong mx-auto max-w-lg rounded-[24px] border-emerald-200 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-xl text-emerald-700 ring-1 ring-emerald-200">
              ✓
            </div>
            <h1 className="mt-4 text-xl font-bold text-[#181698]">作品已提交审核</h1>
            <p className="mt-2 text-sm font-light leading-relaxed text-[#667694]">
              你的穿搭分享《{submittedPost.title}》已进入审核队列，当前仅你本人与审核人员可见；审核通过后将自动在社区公开展示。
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href={`/community/posts/${submittedPost.id}`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#578af4] px-5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
              >
                预览作品详情
              </Link>
              <Link
                href="/me"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-5 text-sm font-semibold text-[#181698] hover:bg-white"
              >
                查看我的作品
              </Link>
              <Link
                href="/community"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-transparent px-4 text-sm text-[#667694] hover:bg-white/70 hover:text-[#181698]"
              >
                返回社区
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                setSubmittedPost(null);
                handleClearDraft();
              }}
              className="mt-5 min-h-[40px] text-xs text-[#667694] underline-offset-4 hover:text-[#181698] hover:underline"
            >
              继续发布新作品
            </button>
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

  return (
    <div className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <main className="pb-24 sm:pb-12">
      <div className="mx-auto max-w-2xl px-4 pt-5 sm:pt-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#181698] sm:text-2xl">发布穿搭灵感</h1>
            <p className="mt-0.5 text-xs font-light text-[#667694]">
              选图、写几句心得、加个标签即可投稿，无需填写繁琐参数
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={buildCreateHref({ source: "community", mode: "manual" })}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#181698] px-4 text-xs font-semibold text-white hover:bg-[#2320b8]"
            >
              <PenLine className="h-3.5 w-3.5" />去创作
            </Link>
            <Link
              href="/community"
              className="inline-flex min-h-[40px] items-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] hover:bg-white"
            >
              返回社区
            </Link>
          </div>
        </div>

        {(restoredNotice || handoffNotice || pendingFilesNotice) && (
          <div className="glass-card mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-xs text-[#667694]">
            <div className="space-y-0.5">
              {restoredNotice && <p className="font-semibold text-[#181698]">{restoredNotice}</p>}
              {handoffNotice && <p className="font-semibold text-emerald-700">{handoffNotice}</p>}
              {pendingFilesNotice && (
                <p className="text-amber-700">
                  上次离开前有未完成上传的本地图片，请重新从本地选择后再提交。
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleClearDraft}
              className="min-h-[36px] rounded-full px-3 text-xs text-[#667694] hover:bg-white hover:text-[#181698]"
            >
              清空草稿
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="glass-card-strong space-y-5 rounded-[24px] p-4 sm:p-6">
          {/* 1. 图片区域 */}
          <section aria-label="图片上传">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-[#181698]">图片（可选，支持多图）</span>
              <span className="text-xs text-[#8f9bb2]">第 1 张自动作为封面</span>
            </div>
            <MediaUploader
              items={mediaItems}
              onChange={(updater) => {
                setMediaItems(updater);
                refreshIdempotencyKey();
              }}
              disabled={submitting}
              initialFiles={handoffFiles}
            />
          </section>

          {/* 2. 标题区域 */}
          <section aria-label="作品标题">
            <label htmlFor="post-title" className="mb-1.5 block text-sm font-semibold text-[#181698]">
              标题（可选）
            </label>
            <input
              id="post-title"
              type="text"
              value={title}
              maxLength={120}
              onChange={(e) => {
                setTitle(e.target.value);
                refreshIdempotencyKey();
              }}
              placeholder="加个简短标题，更容易被同季型伙伴发现"
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white/78 px-3.5 py-2.5 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
            />
          </section>

          {/* 3. 正文区域 */}
          <section aria-label="作品正文">
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="post-content" className="text-sm font-semibold text-[#181698]">
                正文内容
              </label>
              <span className="text-xs text-[#8f9bb2]">{content.length}/5000</span>
            </div>
            <textarea
              id="post-content"
              rows={5}
              maxLength={5000}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                refreshIdempotencyKey();
              }}
              placeholder="写写这套穿搭的颜色搭配小心得、单品感受或日常场景（也可仅发图或仅发文字）..."
              className="w-full resize-y rounded-xl border border-[#81bfe9]/32 bg-white/78 px-3.5 py-3 text-sm leading-relaxed text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
            />
          </section>

          {/* 4. Tag 区域 */}
          <section aria-label="话题标签">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-semibold text-[#181698]">话题标签</span>
              <span className="text-xs text-[#8f9bb2]">{tags.length}/10</span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={tagInput}
                maxLength={24}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTag(tagInput);
                  }
                }}
                placeholder="输入标签，例如：春季浅色、显白针织"
                className="min-w-0 flex-1 rounded-xl border border-[#81bfe9]/32 bg-white/78 px-3.5 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
              <button
                type="button"
                onClick={() => addTag(tagInput)}
                className="min-h-[40px] shrink-0 rounded-xl border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] transition hover:bg-[#181698] hover:text-white"
              >
                添加标签
              </button>
            </div>

            {tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#181698] px-3 text-xs font-semibold text-white hover:bg-[#578af4]"
                    title="点击移除该标签"
                  >
                    <span>#{tag}</span>
                    <span aria-hidden="true" className="text-white/75">×</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[#8f9bb2]">推荐话题：</span>
              {recommendedTopics
                .filter((topic) => !tags.includes(topic))
                .slice(0, 6)
                .map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => addTag(topic)}
                    className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/70 px-3 text-xs font-medium text-[#667694] hover:border-[#578af4] hover:bg-white hover:text-[#181698]"
                  >
                    + #{topic}
                  </button>
                ))}
            </div>
          </section>

          {/* 更多设置（默认折叠） */}
          <section className="border-t border-[#81bfe9]/20 pt-3">
            <button
              type="button"
              onClick={() => setShowMoreSettings((prev) => !prev)}
              className="flex min-h-[40px] w-full items-center justify-between text-left text-xs font-semibold text-[#667694] hover:text-[#181698]"
            >
              <span>更多设置（可选）</span>
              <span>{showMoreSettings ? "收起 ▲" : "展开 ▼"}</span>
            </button>

            {showMoreSettings && (
              <div className="mt-2 space-y-3 rounded-xl border border-[#81bfe9]/22 bg-[#eef6ff]/60 p-3.5 text-xs text-[#667694]">
                <label className="flex min-h-[36px] cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={isAiGenerated}
                    onChange={(e) => {
                      setIsAiGenerated(e.target.checked);
                      refreshIdempotencyKey();
                    }}
                    className="mt-0.5 h-4 w-4 accent-[#578af4]"
                  />
                  <span>
                    <strong className="font-semibold text-[#181698]">内容声明：</strong>
                    作品包含 AI 辅助生成或合成参考图（将在详情页透明标注）
                  </span>
                </label>

                <label className="flex min-h-[36px] cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={allowRecreation}
                    onChange={(e) => {
                      setAllowRecreation(e.target.checked);
                      refreshIdempotencyKey();
                    }}
                    className="mt-0.5 h-4 w-4 accent-[#578af4]"
                  />
                  <span>
                    <strong className="font-semibold text-[#181698]">复刻授权：</strong>
                    允许其他用户将此作品灵感用于穿搭画布复刻（默认关闭）
                  </span>
                </label>
              </div>
            )}
          </section>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-700"
            >
              {errorMessage}
            </div>
          )}

          {/* Desktop submit */}
          <div className="hidden items-center justify-between gap-3 border-t border-[#81bfe9]/20 pt-4 sm:flex">
            <span className="text-xs text-[#8f9bb2]">
              提交后需经审核方可在社区公开展示
            </span>
            <button
              type="submit"
              disabled={submitting || uploadingCount > 0}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#578af4] px-7 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] transition hover:bg-[#181698] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? "正在提交审核..."
                : uploadingCount > 0
                  ? `等待 ${uploadingCount} 张图片上传...`
                  : "发布作品（提交审核）"}
            </button>
          </div>
        </form>
      </div>

      {/* Mobile sticky submit CTA */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#81bfe9]/24 bg-white/88 px-4 py-3 backdrop-blur-[20px] sm:hidden">
        <button
          type="button"
          onClick={(e) => void handleSubmit(e)}
          disabled={submitting || uploadingCount > 0}
          className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-[#578af4] text-sm font-semibold text-white shadow-[0_12px_26px_rgba(87,138,244,0.24)] hover:bg-[#181698] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting
            ? "正在提交审核..."
            : uploadingCount > 0
              ? `等待 ${uploadingCount} 张图片上传...`
              : "发布作品（提交审核）"}
        </button>
      </div>
      </main>
      <div className="hidden sm:block">
        <FooterGradient />
      </div>
    </div>
  );
}
