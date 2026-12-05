"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/lib/useAuth";
import {
  createPostComment,
  deletePostByAuthor,
  deletePostComment,
  fetchPostComments,
  fetchPostDetail,
  fetchRecreationAuthorization,
  setBlockUser,
  setFollowUser,
  setPostFavorite,
  setPostLike,
  submitAppeal,
  submitReport,
  updatePostByAuthor,
} from "@/lib/client/member-c";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";
import {
  POST_STATUS_META,
  SCENE_OPTIONS,
  STYLE_OPTIONS,
  formatDateTime,
  formatSeasonLabel,
} from "@/components/community/SeasonLabels";
import type { PublicCommentDTO, PublicPostDTO } from "@/lib/member-c/types";

const REPORT_REASONS = ["广告营销", "内容不当或违规", "抄袭/未授权使用他人图片", "人身攻击或骚扰", "其他原因"];

function PostDetailContent() {
  const params = useParams<{ id: string }>();
  const postId = typeof params?.id === "string" ? params.id : "";
  const router = useRouter();
  const searchParams = useSearchParams();
  const adminPreview = searchParams.get("adminPreview") === "1";

  const { isAuthenticated, loading: authLoading } = useAuth();
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [post, setPost] = useState<PublicPostDTO | null>(null);
  const [comments, setComments] = useState<PublicCommentDTO[]>([]);
  const [commentNextCursor, setCommentNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  // Favorite quick-note drawer (optional, never blocks 1-tap favorite)
  const [favNoteOpen, setFavNoteOpen] = useState(false);
  const [favScene, setFavScene] = useState("日常");
  const [favStyle, setFavStyle] = useState("通用");
  const [favNote, setFavNote] = useState("");
  const [favBusy, setFavBusy] = useState(false);

  // Comment state
  const [commentText, setCommentText] = useState("");
  const [replyTarget, setReplyTarget] = useState<PublicCommentDTO | null>(null);
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  // Author quick-edit modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editTagsText, setEditTagsText] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  // Delete confirm modal
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Report modal
  const [reportModalTarget, setReportModalTarget] = useState<{
    targetType: "post" | "comment" | "user";
    targetId: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetail, setReportDetail] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  // Appeal modal (rejected / removed author)
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealReason, setAppealReason] = useState("");
  const [appealBusy, setAppealBusy] = useState(false);

  // Recreation check modal
  const [recreationNotice, setRecreationNotice] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }

  const loadData = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    setError(null);
    try {
      const [detailRes, commentsRes] = await Promise.all([
        fetchPostDetail(postId, { adminPreview }),
        fetchPostComments(postId, 0, 20, { adminPreview }),
      ]);
      setPost(detailRes);
      setComments(commentsRes.comments);
      setCommentNextCursor(commentsRes.nextCursor);
      setActiveImageIndex(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "作品加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, [postId, adminPreview]);

  useEffect(() => {
    if (authLoading) return;
    void loadData();
  }, [authLoading, loadData]);

  const mediaList = useMemo(() => {
    if (!post) return [];
    if (post.media.length > 0) {
      return [...post.media].sort((a, b) => a.order - b.order);
    }
    if (post.coverUrl) {
      return [{ url: post.coverUrl, alt: post.title, order: 0 }];
    }
    return [];
  }, [post]);

  const currentMedia = mediaList[activeImageIndex] ?? mediaList[0] ?? null;
  const canShowRecreation = Boolean(
    post &&
      post.status === "published" &&
      post.allowRecreation &&
      (post.outfitItems.length > 0 || post.colorPalette.length > 0),
  );

  async function handleToggleLike() {
    if (!post) return;
    if (!isAuthenticated) {
      showToast("请先登录后再点赞。");
      return;
    }
    const nextLiked = !post.viewerState.liked;
    try {
      const res = await setPostLike(post.id, nextLiked);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              stats: { ...prev.stats, likes: res.likeCount },
              viewerState: { ...prev.viewerState, liked: res.liked },
            }
          : prev,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "点赞失败，请重试。");
    }
  }

  async function handleToggleFavorite() {
    if (!post) return;
    if (!isAuthenticated) {
      showToast("请先登录后再收藏灵感。");
      return;
    }
    const nextFav = !post.viewerState.favorited;
    setFavBusy(true);
    try {
      const res = await setPostFavorite(post.id, nextFav, {
        sceneCategory: favScene,
        styleCategory: favStyle,
        note: favNote,
      });
      setPost((prev) =>
        prev
          ? {
              ...prev,
              stats: { ...prev.stats, favorites: res.favoriteCount },
              viewerState: { ...prev.viewerState, favorited: res.favorited },
            }
          : prev,
      );
      if (!res.favorited) {
        setFavNoteOpen(false);
        showToast("已取消收藏");
      } else {
        showToast("已收藏到灵感库");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "收藏失败，请重试。");
    } finally {
      setFavBusy(false);
    }
  }

  async function handleSaveFavoriteMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!post) return;
    setFavBusy(true);
    try {
      await setPostFavorite(post.id, true, {
        sceneCategory: favScene.trim() || "日常",
        styleCategory: favStyle.trim() || "通用",
        note: favNote.trim(),
      });
      setFavNoteOpen(false);
      showToast("收藏分类与备注已更新");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败，请重试。");
    } finally {
      setFavBusy(false);
    }
  }

  async function handleToggleFollow() {
    if (!post) return;
    if (!isAuthenticated) {
      showToast("请先登录后再关注创作者。");
      return;
    }
    const nextFollow = !Boolean(post.viewerState.isFollowingAuthor);
    setFollowBusy(true);
    try {
      await setFollowUser(post.author.uid, nextFollow);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              viewerState: { ...prev.viewerState, isFollowingAuthor: nextFollow },
            }
          : prev,
      );
      showToast(nextFollow ? `已关注 ${post.author.nickname}` : "已取消关注");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "关注操作失败，请重试。");
    } finally {
      setFollowBusy(false);
    }
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!post) return;
    if (!isAuthenticated) {
      showToast("请先登录后发表评论。");
      return;
    }
    const text = commentText.trim();
    if (!text) return;

    setCommentSubmitting(true);
    try {
      await createPostComment(post.id, text, replyTarget?.id ?? null);
      setCommentText("");
      setReplyTarget(null);
      const refreshed = await fetchPostComments(post.id, 0, 20, { adminPreview });
      setComments(refreshed.comments);
      setCommentNextCursor(refreshed.nextCursor);
      setPost((prev) =>
        prev ? { ...prev, stats: { ...prev.stats, comments: refreshed.total } } : prev,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "评论发送失败，请重试。");
    } finally {
      setCommentSubmitting(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!post) return;
    try {
      await deletePostComment(post.id, commentId);
      const refreshed = await fetchPostComments(post.id, 0, 20, { adminPreview });
      setComments(refreshed.comments);
      setCommentNextCursor(refreshed.nextCursor);
      setPost((prev) =>
        prev ? { ...prev, stats: { ...prev.stats, comments: refreshed.total } } : prev,
      );
      showToast("评论已删除");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除评论失败。");
    }
  }

  async function handleLoadMoreComments() {
    if (!post || commentNextCursor === null) return;
    try {
      const next = await fetchPostComments(post.id, commentNextCursor, 20, { adminPreview });
      setComments((prev) => [...prev, ...next.comments]);
      setCommentNextCursor(next.nextCursor);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "加载更多评论失败。");
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!post) return;
    setEditBusy(true);
    try {
      const parsedTags = editTagsText
        .split(/[,，\s]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean)
        .slice(0, 10);
      const updated = await updatePostByAuthor(post.id, {
        title: editTitle.trim() || undefined,
        content: editContent.trim(),
        tags: parsedTags,
      });
      setPost(updated);
      setEditModalOpen(false);
      showToast(
        updated.status === "pending_review"
          ? "已保存修改并重新提交审核"
          : "作品内容已更新",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新失败，请检查输入。");
    } finally {
      setEditBusy(false);
    }
  }

  async function handleToggleVisibility() {
    if (!post) return;
    setMoreMenuOpen(false);
    try {
      const targetVis = post.status === "hidden" ? "visible" : "hidden";
      const updated = await updatePostByAuthor(post.id, { visibility: targetVis });
      setPost(updated);
      showToast(targetVis === "hidden" ? "作品已设为仅自己可见" : "作品已恢复公开");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败，请重试。");
    }
  }

  async function handleToggleRecreationPermission() {
    if (!post) return;
    setMoreMenuOpen(false);
    try {
      const updated = await updatePostByAuthor(post.id, {
        allowRecreation: !post.allowRecreation,
      });
      setPost(updated);
      showToast(updated.allowRecreation ? "已开启灵感复刻授权" : "已关闭灵感复刻授权");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新失败，请重试。");
    }
  }

  async function handleConfirmDelete() {
    if (!post) return;
    setDeleteBusy(true);
    try {
      await deletePostByAuthor(post.id);
      router.push("/me");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败，请重试。");
      setDeleteBusy(false);
    }
  }

  async function handleBlockAuthor() {
    if (!post) return;
    setMoreMenuOpen(false);
    if (!isAuthenticated) {
      showToast("请先登录后再操作。");
      return;
    }
    try {
      await setBlockUser(post.author.uid, true);
      showToast(`已屏蔽 ${post.author.nickname}，可在个人中心管理屏蔽名单`);
      router.push("/community");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "屏蔽失败，请重试。");
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportModalTarget) return;
    if (!isAuthenticated) {
      showToast("请先登录后再提交举报。");
      return;
    }
    setReportBusy(true);
    try {
      await submitReport({
        targetType: reportModalTarget.targetType,
        targetId: reportModalTarget.targetId,
        reason: reportReason,
        detail: reportDetail.trim(),
      });
      setReportModalTarget(null);
      setReportDetail("");
      showToast("举报已提交，管理员将尽快核查处理。");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "举报提交失败，请重试。");
    } finally {
      setReportBusy(false);
    }
  }

  async function handleSubmitAppeal(e: React.FormEvent) {
    e.preventDefault();
    if (!post) return;
    if (appealReason.trim().length < 4) {
      showToast("请填写至少 4 个字的申诉说明。");
      return;
    }
    setAppealBusy(true);
    try {
      await submitAppeal({ postId: post.id, reason: appealReason.trim() });
      setAppealOpen(false);
      setAppealReason("");
      showToast("申诉已提交，审核结果将通过站内通知告知。");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "申诉提交失败。");
    } finally {
      setAppealBusy(false);
    }
  }

  async function handleCheckRecreation() {
    if (!post) return;
    try {
      const auth = await fetchRecreationAuthorization(post.id);
      if (auth.allowed) {
        router.push(`/outfit?inspirationPostId=${encodeURIComponent(post.id)}`);
      } else {
        setRecreationNotice(auth.reason || "暂不支持复刻该作品。");
      }
    } catch (err) {
      setRecreationNotice(err instanceof Error ? err.message : "复刻权限校验失败，请重试。");
    }
  }

  if (authLoading || loading) {
    return (
      <main className="px-4 py-10">
        <div className="glass-card-strong mx-auto max-w-5xl animate-pulse rounded-[24px] p-6">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="aspect-[4/5] rounded-[20px] bg-[#eef6ff]" />
            <div className="space-y-4 py-4">
              <div className="h-6 w-2/3 rounded bg-[#eef6ff]" />
              <div className="h-4 w-1/2 rounded bg-[#eef6ff]/70" />
              <div className="h-24 w-full rounded bg-[#eef6ff]/70" />
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (error || !post) {
    return (
      <main className="px-4 py-12">
        <div className="glass-card-strong mx-auto max-w-md rounded-[24px] p-8 text-center">
          <h1 className="text-lg font-bold text-[#181698]">作品暂时无法访问</h1>
          <p className="mt-2 text-sm text-[#667694]">{error || "帖子不存在或当前不可见。"}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href={adminPreview ? "/admin" : "/community"}
              className="inline-flex min-h-[42px] items-center rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
            >
              {adminPreview ? "返回管理后台" : "返回社区首页"}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const statusMeta = POST_STATUS_META[post.status];
  const isPublished = post.status === "published";

  return (
    <main className="pb-16">
      <div className="mx-auto max-w-5xl px-4 pt-4 sm:pt-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <Link
            href={adminPreview ? "/admin" : "/community"}
            className="inline-flex min-h-[40px] items-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] hover:bg-white"
          >
            ← {adminPreview ? "返回管理后台" : "返回社区"}
          </Link>
        </div>

        {adminPreview && (
          <div className="mb-4 rounded-xl border border-[#81bfe9]/40 bg-[#eef6ff]/90 px-4 py-2.5 text-xs font-medium text-[#181698]">
            当前处于管理员审核预览模式（仅审核员可见待审或下架内容）。
          </div>
        )}

        {!isPublished && statusMeta && (
          <div className="glass-card mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2.5 py-0.5 font-medium ${statusMeta.tone}`}>
                {statusMeta.label}
              </span>
              {post.reviewNote && (
                <span className="text-[#667694]">审核说明：{post.reviewNote}</span>
              )}
            </div>
            {post.viewerState.isAuthor &&
              (post.status === "rejected" || post.status === "removed") &&
              !adminPreview && (
                <button
                  type="button"
                  onClick={() => setAppealOpen(true)}
                  className="min-h-[36px] rounded-full bg-[#578af4] px-3.5 text-xs font-semibold text-white hover:bg-[#181698]"
                >
                  提交申诉
                </button>
              )}
          </div>
        )}

        {toast && (
          <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#181698] px-5 py-2.5 text-xs text-white shadow-[0_16px_36px_rgba(24,22,152,0.28)]">
            {toast}
          </div>
        )}

        <div className="glass-card-strong overflow-hidden rounded-[24px]">
          <div className={mediaList.length > 0 ? "grid lg:grid-cols-[1.15fr_1fr]" : "mx-auto max-w-3xl"}>
            {/* Left: Multi-image Carousel */}
            {mediaList.length > 0 && currentMedia && (
              <div className="relative flex flex-col justify-between bg-[#eef6ff]/55">
                <div className="relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden">
                  <CommunityMediaImage
                    src={currentMedia.url}
                    alt={currentMedia.alt || post.title}
                    isPublic={isPublished}
                    adminPreview={adminPreview}
                    onClick={() => setLightboxOpen(true)}
                    className="h-full w-full cursor-zoom-in bg-[#eef6ff]/55 object-contain"
                  />

                  {mediaList.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="上一张图片"
                        onClick={() =>
                          setActiveImageIndex((idx) => (idx - 1 + mediaList.length) % mediaList.length)
                        }
                        className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[#181698]/65 text-white backdrop-blur-sm hover:bg-[#181698]/85"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        aria-label="下一张图片"
                        onClick={() => setActiveImageIndex((idx) => (idx + 1) % mediaList.length)}
                        className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[#181698]/65 text-white backdrop-blur-sm hover:bg-[#181698]/85"
                      >
                        ›
                      </button>
                      <span className="absolute right-3 top-3 rounded-full bg-[#181698]/72 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
                        {activeImageIndex + 1} / {mediaList.length}
                      </span>
                    </>
                  )}
                </div>

                {mediaList.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto border-t border-[#81bfe9]/20 bg-white/75 px-3 py-2.5">
                    {mediaList.map((media, idx) => (
                      <button
                        key={`${media.url}-${idx}`}
                        type="button"
                        onClick={() => setActiveImageIndex(idx)}
                        className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                          idx === activeImageIndex ? "border-[#578af4] ring-2 ring-[#578af4]/25" : "border-transparent opacity-70 hover:opacity-100"
                        }`}
                      >
                        <CommunityMediaImage
                          src={media.url}
                          alt={media.alt || `缩略图 ${idx + 1}`}
                          isPublic={isPublished}
                          adminPreview={adminPreview}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Right: Content + Interactions + Comments */}
            <div className="flex flex-col justify-between p-5 sm:p-6">
              <div>
                {/* Author bar + Follow + More Menu */}
                <div className="flex items-center justify-between gap-3 border-b border-[#81bfe9]/20 pb-4">
                  <Link
                    href={`/community/users/${post.author.uid}`}
                    className="flex min-w-0 items-center gap-2.5"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#181698] text-sm font-semibold text-white">
                      {(post.author.nickname || "U").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#181698]">
                        {post.author.nickname}
                      </div>
                      {post.author.seasonType && (
                        <div className="text-xs text-[#667694]">
                          {formatSeasonLabel(post.author.seasonType)}
                        </div>
                      )}
                    </div>
                  </Link>

                  <div className="relative flex items-center gap-2">
                    {!post.viewerState.isAuthor && !adminPreview && (
                      <button
                        type="button"
                        disabled={followBusy}
                        onClick={() => void handleToggleFollow()}
                        className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition ${
                          post.viewerState.isFollowingAuthor
                            ? "border border-[#81bfe9]/34 bg-white/75 text-[#667694] hover:bg-white hover:text-[#181698]"
                            : "bg-[#578af4] text-white shadow-[0_10px_24px_rgba(87,138,244,0.22)] hover:bg-[#181698]"
                        }`}
                      >
                        {post.viewerState.isFollowingAuthor ? "已关注" : "+ 关注"}
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label="更多操作"
                      onClick={() => setMoreMenuOpen((prev) => !prev)}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-[#81bfe9]/30 bg-white/70 text-[#667694] hover:bg-white hover:text-[#181698]"
                    >
                      ···
                    </button>

                    {moreMenuOpen && (
                      <div className="absolute right-0 top-12 z-30 w-44 overflow-hidden rounded-2xl border border-[#81bfe9]/30 bg-white/95 py-1.5 text-xs shadow-[0_20px_50px_-15px_rgba(24,22,152,0.2)] backdrop-blur-[20px]">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void navigator.clipboard?.writeText(window.location.href);
                            showToast("已复制作品链接");
                          }}
                          className="block min-h-[40px] w-full px-4 text-left text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                        >
                          复制分享链接
                        </button>

                        {post.viewerState.canEdit && !adminPreview && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                setEditTitle(post.title);
                                setEditContent(post.content);
                                setEditTagsText(post.tags.join(" "));
                                setEditModalOpen(true);
                              }}
                              className="block min-h-[40px] w-full px-4 text-left font-medium text-[#181698] hover:bg-[#eef6ff]"
                            >
                              编辑图文
                            </button>
                            {(post.status === "published" || post.status === "hidden") && (
                              <button
                                type="button"
                                onClick={() => void handleToggleVisibility()}
                                className="block min-h-[40px] w-full px-4 text-left text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                              >
                                {post.status === "hidden" ? "恢复社区公开" : "隐藏作品（仅自己可见）"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleRecreationPermission()}
                              className="block min-h-[40px] w-full px-4 text-left text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                            >
                              {post.allowRecreation ? "关闭复刻授权" : "允许画布复刻"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                setDeleteConfirmOpen(true);
                              }}
                              className="block min-h-[40px] w-full px-4 text-left text-rose-600 hover:bg-rose-50"
                            >
                              删除作品
                            </button>
                          </>
                        )}

                        {!post.viewerState.isAuthor && !adminPreview && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                setReportModalTarget({
                                  targetType: "post",
                                  targetId: post.id,
                                  label: post.title,
                                });
                              }}
                              className="block min-h-[40px] w-full px-4 text-left text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                            >
                              举报此作品
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleBlockAuthor()}
                              className="block min-h-[40px] w-full px-4 text-left text-rose-600 hover:bg-rose-50"
                            >
                              屏蔽该作者
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Title & Body */}
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-bold leading-snug text-[#181698] sm:text-xl">
                      {post.title}
                    </h1>
                    {post.isAiGenerated && (
                      <span className="rounded-full bg-[#eef6ff] px-2.5 py-0.5 text-[11px] font-medium text-[#578af4] ring-1 ring-[#81bfe9]/28">
                        {post.aiLabel || "含 AI 参考"}
                      </span>
                    )}
                  </div>

                  {post.content && (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#181698]/85">
                      {post.content}
                    </p>
                  )}

                  {/* Color Palette / Outfit Items ONLY when genuinely provided */}
                  {post.colorPalette.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-[#8f9bb2]">配色参考</span>
                      {post.colorPalette.map((hex) => (
                        <span
                          key={hex}
                          className="inline-flex items-center gap-1 rounded-full border border-[#81bfe9]/28 bg-[#eef6ff]/70 px-2 py-0.5 text-[11px] text-[#181698]"
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-white shadow-sm"
                            style={{ backgroundColor: hex }}
                          />
                          {hex}
                        </span>
                      ))}
                    </div>
                  )}

                  {post.outfitItems.length > 0 && (
                    <div className="rounded-2xl border border-[#81bfe9]/22 bg-[#eef6ff]/65 p-3 text-xs">
                      <div className="mb-1.5 font-semibold text-[#181698]">穿搭单品清单</div>
                      <ul className="space-y-1 text-[#667694]">
                        {post.outfitItems.map((item, idx) => (
                          <li key={`${item.name}-${idx}`} className="flex items-center justify-between">
                            <span>{item.name}</span>
                            <span className="text-[#8f9bb2]">{item.category}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {post.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {post.tags.map((tag) => (
                        <Link
                          key={tag}
                          href={`/community?tag=${encodeURIComponent(tag)}`}
                          className="rounded-full bg-[#eef6ff] px-3 py-1 text-xs font-medium text-[#181698] ring-1 ring-[#81bfe9]/25 hover:bg-[#578af4] hover:text-white"
                        >
                          #{tag}
                        </Link>
                      ))}
                    </div>
                  )}

                  <div className="text-xs text-[#8f9bb2]">
                    发布于 {formatDateTime(post.publishedAt || post.createdAt)}
                  </div>
                </div>

                {/* Primary Interactions */}
                {!adminPreview && (
                  <div className="mt-5 border-y border-[#81bfe9]/20 py-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike()}
                        className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition ${
                          post.viewerState.liked
                            ? "border-rose-200 bg-rose-50 text-rose-600"
                            : "border-[#81bfe9]/32 bg-white/75 text-[#667694] hover:bg-white hover:text-[#181698]"
                        }`}
                      >
                        <span>{post.viewerState.liked ? "♥" : "♡"}</span>
                        <span>点赞 {post.stats.likes}</span>
                      </button>

                      <button
                        type="button"
                        disabled={favBusy}
                        onClick={() => void handleToggleFavorite()}
                        className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition ${
                          post.viewerState.favorited
                            ? "border-amber-200 bg-amber-50 text-amber-700"
                            : "border-[#81bfe9]/32 bg-white/75 text-[#667694] hover:bg-white hover:text-[#181698]"
                        }`}
                      >
                        <span>{post.viewerState.favorited ? "★" : "☆"}</span>
                        <span>{post.viewerState.favorited ? `已收藏 ${post.stats.favorites}` : `收藏 ${post.stats.favorites}`}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => commentInputRef.current?.focus()}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#81bfe9]/32 bg-white/75 px-4 text-xs font-semibold text-[#667694] hover:bg-white hover:text-[#181698]"
                      >
                        <span>评论 {post.stats.comments}</span>
                      </button>

                      {canShowRecreation && (
                        <button
                          type="button"
                          onClick={() => void handleCheckRecreation()}
                          className="inline-flex min-h-[42px] items-center rounded-full bg-[#578af4] px-4 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(87,138,244,0.22)] hover:bg-[#181698]"
                        >
                          去画布复刻穿搭
                        </button>
                      )}
                    </div>

                    {post.viewerState.favorited && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setFavNoteOpen((prev) => !prev)}
                          className="text-xs font-medium text-[#578af4] underline-offset-2 hover:text-[#181698] hover:underline"
                        >
                          {favNoteOpen ? "收起收藏分类备注" : "编辑收藏分类 / 备注"}
                        </button>
                        {favNoteOpen && (
                          <form
                            onSubmit={handleSaveFavoriteMetadata}
                            className="mt-2 grid gap-2 rounded-xl border border-[#81bfe9]/22 bg-[#eef6ff]/65 p-3 text-xs sm:grid-cols-3"
                          >
                            <select
                              value={favScene}
                              onChange={(e) => setFavScene(e.target.value)}
                              className="rounded-lg border border-[#81bfe9]/32 bg-white px-2.5 py-2 text-[#181698] focus:border-[#578af4] focus:outline-none"
                            >
                              {["日常", ...SCENE_OPTIONS].map((s) => (
                                <option key={s} value={s}>
                                  场景：{s}
                                </option>
                              ))}
                            </select>
                            <select
                              value={favStyle}
                              onChange={(e) => setFavStyle(e.target.value)}
                              className="rounded-lg border border-[#81bfe9]/32 bg-white px-2.5 py-2 text-[#181698] focus:border-[#578af4] focus:outline-none"
                            >
                              {["通用", ...STYLE_OPTIONS].map((s) => (
                                <option key={s} value={s}>
                                  风格：{s}
                                </option>
                              ))}
                            </select>
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                value={favNote}
                                maxLength={200}
                                onChange={(e) => setFavNote(e.target.value)}
                                placeholder="收藏备注（可选）"
                                className="min-w-0 flex-1 rounded-lg border border-[#81bfe9]/32 bg-white px-2.5 py-2 text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={favBusy}
                                className="rounded-lg bg-[#578af4] px-3 font-semibold text-white hover:bg-[#181698]"
                              >
                                保存
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}

                    {recreationNotice && (
                      <p className="mt-2 text-xs text-amber-700">{recreationNotice}</p>
                    )}
                  </div>
                )}

                {/* Comments Section */}
                <section className="mt-5" aria-label="评论区">
                  <h2 className="text-sm font-bold text-[#181698]">
                    全部评论（{post.stats.comments}）
                  </h2>

                  {!adminPreview && (
                    <form onSubmit={handleCommentSubmit} className="mt-3 space-y-2">
                      {replyTarget && (
                        <div className="flex items-center justify-between rounded-lg bg-[#eef6ff] px-3 py-1.5 text-xs text-[#181698]">
                          <span>正在回复 @{replyTarget.userName}</span>
                          <button
                            type="button"
                            onClick={() => setReplyTarget(null)}
                            className="text-[#667694] hover:text-[#181698]"
                          >
                            取消回复
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <textarea
                          ref={commentInputRef}
                          rows={2}
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder={
                            isAuthenticated
                              ? "友善交流搭配心得或色彩建议..."
                              : "登录后即可参与评论交流"
                          }
                          className="min-h-[44px] flex-1 resize-none rounded-xl border border-[#81bfe9]/32 bg-white/78 px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
                        />
                        <button
                          type="submit"
                          disabled={commentSubmitting || !commentText.trim()}
                          className="min-h-[44px] shrink-0 self-end rounded-xl bg-[#578af4] px-4 text-xs font-semibold text-white transition hover:bg-[#181698] disabled:opacity-50"
                        >
                          {commentSubmitting ? "发送中" : "发送"}
                        </button>
                      </div>
                    </form>
                  )}

                  {comments.length === 0 ? (
                    <p className="mt-4 py-4 text-center text-xs text-[#8f9bb2]">
                      还没有评论，快来写下第一条穿搭评价吧
                    </p>
                  ) : (
                    <ul className="mt-4 space-y-4">
                      {comments.map((comment) => (
                        <li key={comment.id} className="border-b border-[#81bfe9]/18 pb-3 last:border-none">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-xs font-semibold text-[#181698]">
                                {comment.userName}
                              </span>
                              <span className="ml-2 text-[11px] text-[#8f9bb2]">
                                {formatDateTime(comment.createdAt)}
                              </span>
                              <p className="mt-1 whitespace-pre-wrap text-sm text-[#181698]/85">
                                {comment.content}
                              </p>
                            </div>
                            {!adminPreview && (
                              <div className="flex shrink-0 items-center gap-2 text-xs text-[#8f9bb2]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTarget(comment);
                                    commentInputRef.current?.focus();
                                  }}
                                  className="min-h-[32px] hover:text-[#181698]"
                                >
                                  回复
                                </button>
                                {comment.canDelete ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteComment(comment.id)}
                                    className="min-h-[32px] text-rose-500 hover:text-rose-700"
                                  >
                                    删除
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReportModalTarget({
                                        targetType: "comment",
                                        targetId: comment.id,
                                        label: comment.content.slice(0, 24),
                                      })
                                    }
                                    className="min-h-[32px] hover:text-[#181698]"
                                  >
                                    举报
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {comment.replies && comment.replies.length > 0 && (
                            <ul className="mt-2.5 space-y-2 border-l-2 border-[#81bfe9]/30 pl-3">
                              {comment.replies.map((reply) => (
                                <li key={reply.id} className="flex items-start justify-between gap-2">
                                  <div>
                                    <span className="text-xs font-semibold text-[#181698]">
                                      {reply.userName}
                                    </span>
                                    <span className="ml-2 text-[11px] text-[#8f9bb2]">
                                      {formatDateTime(reply.createdAt)}
                                    </span>
                                    <p className="mt-0.5 text-xs text-[#181698]/85">{reply.content}</p>
                                  </div>
                                  {reply.canDelete && !adminPreview && (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteComment(reply.id)}
                                      className="text-xs text-rose-500 hover:text-rose-700"
                                    >
                                      删除
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {commentNextCursor !== null && (
                    <button
                      type="button"
                      onClick={() => void handleLoadMoreComments()}
                      className="mt-3 min-h-[38px] w-full rounded-xl bg-[#eef6ff] text-xs font-semibold text-[#181698] hover:bg-[#81bfe9]/25"
                    >
                      查看更多评论
                    </button>
                  )}
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Image Zoom Lightbox */}
      {lightboxOpen && currentMedia && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/75 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-h-[92vh] max-w-4xl overflow-hidden rounded-[20px] border border-[#81bfe9]/30 bg-white/95 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.3)]"
            onClick={(e) => e.stopPropagation()}
          >
            <CommunityMediaImage
              src={currentMedia.url}
              alt={currentMedia.alt || post.title}
              isPublic={isPublished}
              adminPreview={adminPreview}
              className="max-h-[85vh] w-auto rounded-xl object-contain"
            />
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="absolute right-3 top-3 min-h-[40px] rounded-full bg-[#181698]/85 px-4 text-xs font-semibold text-white hover:bg-[#181698]"
            >
              关闭预览
            </button>
          </div>
        </div>
      )}

      {/* Edit Post Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg space-y-4 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]"
          >
            <h3 className="text-base font-bold text-[#181698]">编辑作品内容</h3>
            <p className="text-xs text-[#667694]">
              修改公开作品或已驳回作品后，将重新提交社区审核。
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">标题</label>
              <input
                type="text"
                maxLength={120}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">正文</label>
              <textarea
                rows={4}
                maxLength={5000}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">
                标签（用空格或逗号分隔）
              </label>
              <input
                type="text"
                value={editTagsText}
                onChange={(e) => setEditTagsText(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698] disabled:opacity-60"
              >
                {editBusy ? "保存中..." : "保存并提交"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]">
            <h3 className="text-base font-bold text-[#181698]">确认删除这篇作品？</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#667694]">
              删除后其他用户将无法再看到该作品，相关关联图片也将不再对外提供访问。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] rounded-full bg-rose-600 px-5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleteBusy ? "删除中..." : "确认删除"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md space-y-4 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]"
          >
            <h3 className="text-base font-bold text-[#181698]">举报违规内容</h3>
            <p className="truncate text-xs text-[#667694]">举报对象：{reportModalTarget.label}</p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">举报原因</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">
                补充说明（可选）
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={reportDetail}
                onChange={(e) => setReportDetail(e.target.value)}
                placeholder="简要描述问题所在..."
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportModalTarget(null)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698] disabled:opacity-60"
              >
                {reportBusy ? "提交中..." : "提交举报"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Appeal Modal */}
      {appealOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitAppeal}
            className="w-full max-w-md space-y-4 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]"
          >
            <h3 className="text-base font-bold text-[#181698]">提交内容申诉</h3>
            <p className="text-xs text-[#667694]">
              说明申诉依据，管理员将重新复核此作品；你也可以直接编辑修正后重提。
            </p>
            <textarea
              rows={4}
              maxLength={800}
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              placeholder="请填写申诉原因（不少于 4 个字）..."
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAppealOpen(false)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={appealBusy}
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698] disabled:opacity-60"
              >
                {appealBusy ? "提交中..." : "提交申诉"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

export default function CommunityPostDetailPage() {
  return (
    <div className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <Suspense
        fallback={
          <main className="px-4 py-12 text-center text-sm text-[#667694]">
            正在加载作品详情...
          </main>
        }
      >
        <PostDetailContent />
      </Suspense>
      <FooterGradient />
    </div>
  );
}
