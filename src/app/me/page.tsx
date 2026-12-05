"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/lib/useAuth";
import {
  deletePostByAuthor,
  fetchMyBlocks,
  fetchMyFavorites,
  fetchMyFollowing,
  fetchMyNotifications,
  fetchMyPosts,
  fetchPersonalDashboard,
  markNotificationsRead,
  patchMyProfile,
  setBlockUser,
  setFollowUser,
  setPostFavorite,
  submitAppeal,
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
import type {
  BlockRecord,
  FavoriteDTO,
  FollowRecord,
  NotificationRecord,
  PersonalCenterDashboardDTO,
  PublicPostDTO,
} from "@/lib/member-c/types";

type MeTab = "posts" | "favorites" | "notifications" | "social";
type PostStatusFilter = "all" | "published" | "pending_review" | "rejected" | "hidden";

const WORK_FILTERS: Array<{ key: PostStatusFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "published", label: "已公开" },
  { key: "pending_review", label: "待审核" },
  { key: "rejected", label: "已驳回" },
  { key: "hidden", label: "已隐藏" },
];

const STATUS_WORDING: Record<string, string> = {
  published: "已审核通过并公开",
  rejected: "未通过审核",
  hidden: "已设为隐藏",
  removed: "已被平台下架",
  pending_review: "已进入待审核状态",
};

function formatNotificationText(item: NotificationRecord): string {
  const payload = item.payload ?? {};
  const actorName = typeof payload.actorName === "string" ? payload.actorName : "社区用户";
  const postTitle = typeof payload.postTitle === "string" ? `《${payload.postTitle}》` : "";
  if (item.type === "like") return `${actorName} 赞了你的作品 ${postTitle}`.trim();
  if (item.type === "comment") return `${actorName} 评论了你的作品 ${postTitle}`.trim();
  if (item.type === "reply") return `${actorName} 回复了你的评论 ${postTitle}`.trim();
  if (item.type === "follow") return `${actorName} 关注了你`;
  if (item.type === "moderation") {
    const rawTo = typeof payload.toStatus === "string" ? payload.toStatus : "";
    const statusText = STATUS_WORDING[rawTo] || "状态有更新";
    const reason = typeof payload.reason === "string" && payload.reason ? `（说明：${payload.reason}）` : "";
    return `你的作品 ${postTitle} ${statusText}${reason}`;
  }
  return "收到一条新的社区动态通知";
}

export default function PersonalCenterPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<MeTab>("posts");
  const [statusFilter, setStatusFilter] = useState<PostStatusFilter>("all");

  const [dashboard, setDashboard] = useState<PersonalCenterDashboardDTO | null>(null);
  const [myPosts, setMyPosts] = useState<PublicPostDTO[]>([]);
  const [favorites, setFavorites] = useState<FavoriteDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [following, setFollowing] = useState<FollowRecord[]>([]);
  const [blocks, setBlocks] = useState<BlockRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Profile editor
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [editNickname, setEditNickname] = useState("");
  const [editBio, setEditBio] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);

  // Quick post edit modal (for rejected / existing posts)
  const [editingPost, setEditingPost] = useState<PublicPostDTO | null>(null);
  const [postTitleInput, setPostTitleInput] = useState("");
  const [postContentInput, setPostContentInput] = useState("");
  const [postSaving, setPostSaving] = useState(false);

  // Appeal modal
  const [appealPost, setAppealPost] = useState<PublicPostDTO | null>(null);
  const [appealText, setAppealText] = useState("");
  const [appealBusy, setAppealBusy] = useState(false);

  // Favorite note edit
  const [editingFav, setEditingFav] = useState<FavoriteDTO | null>(null);
  const [favSceneInput, setFavSceneInput] = useState("日常");
  const [favStyleInput, setFavStyleInput] = useState("通用");
  const [favNoteInput, setFavNoteInput] = useState("");

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  const loadPersonalData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, postsRes, favRes, notifRes, followRes, blockRes] = await Promise.all([
        fetchPersonalDashboard(),
        fetchMyPosts(),
        fetchMyFavorites(),
        fetchMyNotifications(),
        fetchMyFollowing(),
        fetchMyBlocks(),
      ]);
      setDashboard(dashRes);
      setEditNickname(dashRes.account.nickname);
      setEditBio(dashRes.account.bio || "");
      setMyPosts(postsRes);
      setFavorites(favRes);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      setFollowing(followRes);
      setBlocks(blockRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "个人中心数据加载失败，请重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    void loadPersonalData();
  }, [authLoading, isAuthenticated, loadPersonalData]);

  const filteredPosts = useMemo(() => {
    if (statusFilter === "all") return myPosts;
    return myPosts.filter((post) => post.status === statusFilter);
  }, [myPosts, statusFilter]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!editNickname.trim()) {
      showToast("昵称不能为空");
      return;
    }
    setProfileSaving(true);
    try {
      await patchMyProfile({ nickname: editNickname.trim(), bio: editBio.trim() });
      setProfileEditOpen(false);
      await loadPersonalData();
      showToast("个人资料已更新");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "资料保存失败");
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSavePostEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPost) return;
    setPostSaving(true);
    try {
      const updated = await updatePostByAuthor(editingPost.id, {
        title: postTitleInput.trim() || undefined,
        content: postContentInput.trim(),
      });
      setMyPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setEditingPost(null);
      showToast("已保存修改并重新提交审核");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "修改失败，请重试");
    } finally {
      setPostSaving(false);
    }
  }

  async function handleSubmitAppeal(e: React.FormEvent) {
    e.preventDefault();
    if (!appealPost) return;
    if (appealText.trim().length < 4) {
      showToast("申诉说明至少 4 个字");
      return;
    }
    setAppealBusy(true);
    try {
      await submitAppeal({ postId: appealPost.id, reason: appealText.trim() });
      setAppealPost(null);
      setAppealText("");
      showToast("申诉已提交，审核员将尽快处理");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "申诉提交失败");
    } finally {
      setAppealBusy(false);
    }
  }

  async function handleToggleVisibility(post: PublicPostDTO) {
    try {
      const target = post.status === "hidden" ? "visible" : "hidden";
      const updated = await updatePostByAuthor(post.id, { visibility: target });
      setMyPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(target === "hidden" ? "作品已设为仅自己可见" : "作品已恢复公开");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  }

  async function handleDeletePost(postId: string) {
    if (!window.confirm("确认删除该作品吗？删除后无法恢复。")) return;
    try {
      await deletePostByAuthor(postId);
      setMyPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast("作品已删除");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败");
    }
  }

  async function handleRemoveFavorite(postId: string) {
    try {
      await setPostFavorite(postId, false);
      setFavorites((prev) => prev.filter((item) => item.postId !== postId));
      showToast("已移出收藏");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消收藏失败");
    }
  }

  async function handleSaveFavoriteEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFav) return;
    try {
      await setPostFavorite(editingFav.postId, true, {
        sceneCategory: favSceneInput,
        styleCategory: favStyleInput,
        note: favNoteInput.trim(),
      });
      setFavorites((prev) =>
        prev.map((item) =>
          item.postId === editingFav.postId
            ? {
                ...item,
                sceneCategory: favSceneInput,
                styleCategory: favStyleInput,
                note: favNoteInput.trim(),
              }
            : item,
        ),
      );
      setEditingFav(null);
      showToast("收藏备注已更新");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function handleMarkAllRead() {
    try {
      await markNotificationsRead({ markAll: true });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      showToast("已全部标为已读");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  }

  async function handleUnfollow(uid: string) {
    try {
      await setFollowUser(uid, false);
      setFollowing((prev) => prev.filter((item) => item.followingUid !== uid));
      showToast("已取消关注");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消关注失败");
    }
  }

  async function handleUnblock(uid: string) {
    try {
      await setBlockUser(uid, false);
      setBlocks((prev) => prev.filter((item) => item.blockedUid !== uid));
      showToast("已解除屏蔽");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "解除屏蔽失败");
    }
  }

  if (authLoading || loading) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12 text-center text-sm text-[#667694]">
          正在加载个人中心...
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
            <h1 className="text-xl font-bold text-[#181698]">登录后管理你的穿搭作品</h1>
            <p className="mt-2 text-sm font-light text-[#667694]">
              查看投稿审核进度、管理收藏灵感与查看互动通知。
            </p>
            <Link
              href="/login?redirect=/me"
              className="mt-6 inline-flex min-h-[44px] items-center rounded-full bg-[#578af4] px-6 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
            >
              立即登录
            </Link>
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12">
          <div className="glass-card-strong mx-auto max-w-md rounded-[24px] border-rose-200 p-8 text-center">
            <p className="text-sm text-rose-700">{error || "暂无法读取个人中心数据"}</p>
            <button
              type="button"
              onClick={() => void loadPersonalData()}
              className="mt-4 min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
            >
              重试
            </button>
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

  const seasonLabel = dashboard.aestheticArchive.seasonType
    ? formatSeasonLabel(dashboard.aestheticArchive.seasonType)
    : null;

  return (
    <div className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <main className="pb-16">
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#181698] px-5 py-2.5 text-xs text-white shadow-[0_16px_36px_rgba(24,22,152,0.28)]">
          {toast}
        </div>
      )}

      <div className="mx-auto max-w-5xl px-4 pt-5 sm:pt-8">
        {/* Profile Header */}
        <section className="glass-card-strong rounded-[24px] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#181698] text-lg font-semibold text-white shadow-sm">
                {(dashboard.account.nickname || "U").slice(0, 1).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-[#181698] sm:text-xl">
                    {dashboard.account.nickname}
                  </h1>
                  {seasonLabel && (
                    <span className="rounded-full bg-[#eef6ff] px-2.5 py-0.5 text-xs font-semibold text-[#578af4] ring-1 ring-[#81bfe9]/30">
                      {seasonLabel}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs font-light text-[#667694]">
                  {dashboard.account.bio || "记录你的日常色彩搭配与灵感笔记"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setProfileEditOpen((prev) => !prev)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] hover:bg-white"
              >
                {profileEditOpen ? "收起资料编辑" : "编辑资料"}
              </button>
              <Link
                href="/community/publish"
                className="inline-flex min-h-[40px] items-center rounded-full bg-[#578af4] px-4 text-xs font-semibold text-white shadow-[0_12px_26px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
              >
                + 发布新作品
              </Link>
            </div>
          </div>

          {profileEditOpen && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-4 grid gap-3 rounded-2xl border border-[#81bfe9]/22 bg-[#eef6ff]/60 p-4 sm:grid-cols-2"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#181698]">昵称</label>
                <input
                  type="text"
                  maxLength={40}
                  value={editNickname}
                  onChange={(e) => setEditNickname(e.target.value)}
                  className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#181698]">个人简介</label>
                <input
                  type="text"
                  maxLength={300}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="介绍一下你的日常穿搭偏好"
                  className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setProfileEditOpen(false)}
                  className="min-h-[38px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="min-h-[38px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
                >
                  {profileSaving ? "保存中..." : "保存资料"}
                </button>
              </div>
            </form>
          )}

          {/* Metrics strip */}
          <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-[#81bfe9]/20 pt-4 text-center sm:grid-cols-6">
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{dashboard.cDomainSummary.publishedCount}</div>
              <div className="text-[11px] text-[#667694]">已公开</div>
            </div>
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{dashboard.cDomainSummary.pendingCount}</div>
              <div className="text-[11px] text-[#667694]">待审核</div>
            </div>
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{dashboard.cDomainSummary.totalLikes}</div>
              <div className="text-[11px] text-[#667694]">获赞</div>
            </div>
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{favorites.length}</div>
              <div className="text-[11px] text-[#667694]">收藏</div>
            </div>
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{following.length}</div>
              <div className="text-[11px] text-[#667694]">关注</div>
            </div>
            <div className="rounded-xl bg-[#eef6ff]/70 py-2 ring-1 ring-[#81bfe9]/18">
              <div className="text-base font-bold text-[#181698]">{unreadCount}</div>
              <div className="text-[11px] text-[#667694]">未读消息</div>
            </div>
          </div>

          {/* Compact functional tool shortcuts (no placeholder stubs) */}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/wardrobe" className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/72 px-3.5 text-xs font-medium text-[#181698] hover:bg-white">
              衣橱管理
            </Link>
            <Link href="/history" className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/72 px-3.5 text-xs font-medium text-[#181698] hover:bg-white">
              诊断档案
            </Link>
            <Link href="/outfit" className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/72 px-3.5 text-xs font-medium text-[#181698] hover:bg-white">
              穿搭画布
            </Link>
            <Link href="/me/persona" className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/72 px-3.5 text-xs font-medium text-[#181698] hover:bg-white">
              创作者人设与隐私
            </Link>
            <Link href="/settings" className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/72 px-3.5 text-xs font-medium text-[#181698] hover:bg-white">
              账号设置
            </Link>
          </div>
        </section>

        {/* Primary Tabs */}
        <div className="mt-5 flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { key: "posts", label: `我的作品 (${myPosts.length})` },
              { key: "favorites", label: `我的收藏 (${favorites.length})` },
              { key: "notifications", label: unreadCount > 0 ? `消息通知 (${unreadCount})` : "消息通知" },
              { key: "social", label: "关注与屏蔽" },
            ] as Array<{ key: MeTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[42px] shrink-0 rounded-full px-5 text-xs font-semibold transition sm:text-sm ${
                activeTab === tab.key
                  ? "bg-[#181698] text-white shadow-[0_10px_24px_rgba(24,22,152,0.18)]"
                  : "border border-[#81bfe9]/24 bg-white/64 text-[#667694] hover:bg-white hover:text-[#181698]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {activeTab === "posts" && (
          <section className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {WORK_FILTERS.map((filter) => (
                <button
                  key={filter.key}
                  type="button"
                  onClick={() => setStatusFilter(filter.key)}
                  className={`min-h-[36px] rounded-full px-3.5 text-xs font-medium transition ${
                    statusFilter === filter.key
                      ? "bg-[#181698] text-white"
                      : "border border-[#81bfe9]/28 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            {filteredPosts.length === 0 ? (
              <div className="glass-card-strong rounded-[20px] p-10 text-center">
                <p className="text-sm text-[#667694]">当前分组下还没有作品</p>
                <Link
                  href="/community/publish"
                  className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white shadow-[0_12px_26px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
                >
                  发布第一篇穿搭
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredPosts.map((post) => {
                  const statusMeta = POST_STATUS_META[post.status];
                  return (
                    <article
                      key={post.id}
                      className="glass-card flex flex-col justify-between overflow-hidden rounded-[20px]"
                    >
                      <Link href={`/community/posts/${post.id}`} className="block">
                        {post.coverUrl ? (
                          <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#eef6ff]/65">
                            <CommunityMediaImage
                              src={post.coverUrl}
                              alt={post.title}
                              isPublic={post.status === "published"}
                              className="h-full w-full object-cover"
                            />
                            {statusMeta && (
                              <span
                                className={`absolute left-2.5 top-2.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.tone}`}
                              >
                                {statusMeta.label}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between bg-[#eef6ff]/75 px-4 py-3">
                            <span className="text-xs text-[#667694]">纯文字笔记</span>
                            {statusMeta && (
                              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.tone}`}>
                                {statusMeta.label}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="p-4">
                          <h2 className="line-clamp-1 text-sm font-bold text-[#181698]">
                            {post.title}
                          </h2>
                          {post.content && (
                            <p className="mt-1 line-clamp-2 text-xs text-[#667694]">{post.content}</p>
                          )}
                          <div className="mt-2 flex items-center gap-3 text-[11px] text-[#8f9bb2]">
                            <span>♥ {post.stats.likes}</span>
                            <span>★ {post.stats.favorites}</span>
                            <span>💬 {post.stats.comments}</span>
                          </div>
                          {post.reviewNote && (
                            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                              审核反馈：{post.reviewNote}
                            </p>
                          )}
                        </div>
                      </Link>

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[#81bfe9]/18 bg-white/55 px-3 py-2.5 text-xs">
                        <Link
                          href={`/community/posts/${post.id}`}
                          className="inline-flex min-h-[36px] items-center rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 text-[#667694] hover:bg-white hover:text-[#181698]"
                        >
                          查看
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPost(post);
                            setPostTitleInput(post.title);
                            setPostContentInput(post.content);
                          }}
                          className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 font-medium text-[#181698] hover:bg-white"
                        >
                          {post.status === "rejected" ? "修改重提" : "编辑"}
                        </button>
                        {(post.status === "rejected" || post.status === "removed") && (
                          <button
                            type="button"
                            onClick={() => {
                              setAppealPost(post);
                              setAppealText("");
                            }}
                            className="min-h-[36px] rounded-full bg-[#578af4] px-3 font-semibold text-white hover:bg-[#181698]"
                          >
                            申诉
                          </button>
                        )}
                        {(post.status === "published" || post.status === "hidden") && (
                          <button
                            type="button"
                            onClick={() => void handleToggleVisibility(post)}
                            className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 text-[#667694] hover:bg-white hover:text-[#181698]"
                          >
                            {post.status === "hidden" ? "恢复公开" : "隐藏"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeletePost(post.id)}
                          className="ml-auto min-h-[36px] rounded-full px-2.5 text-rose-500 hover:bg-rose-50"
                        >
                          删除
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === "favorites" && (
          <section className="mt-4">
            {favorites.length === 0 ? (
              <div className="glass-card-strong rounded-[20px] p-10 text-center">
                <p className="text-sm text-[#667694]">还没有收藏任何穿搭灵感</p>
                <Link
                  href="/community"
                  className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white shadow-[0_12px_26px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
                >
                  去社区逛逛
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {favorites.map((fav) => (
                  <article
                    key={fav.postId}
                    className="glass-card flex flex-col justify-between overflow-hidden rounded-[20px]"
                  >
                    <Link
                      href={fav.available ? `/community/posts/${fav.postId}` : "#"}
                      className="block"
                    >
                      {fav.snapshot?.coverUrl ? (
                        <div className="aspect-[4/3] w-full overflow-hidden bg-[#eef6ff]/65">
                          <CommunityMediaImage
                            src={fav.snapshot.coverUrl}
                            alt={fav.snapshot.title}
                            isPublic={fav.available}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="bg-[#eef6ff]/75 px-4 py-5 text-xs text-[#667694]">
                          {fav.snapshot?.title || "图文灵感"}
                        </div>
                      )}
                      <div className="p-4">
                        <h3 className="line-clamp-1 text-sm font-bold text-[#181698]">
                          {fav.snapshot?.title || "已收藏作品"}
                        </h3>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded-full bg-[#eef6ff] px-2 py-0.5 font-medium text-[#181698] ring-1 ring-[#81bfe9]/22">
                            场景：{fav.sceneCategory}
                          </span>
                          <span className="rounded-full bg-[#eef6ff] px-2 py-0.5 font-medium text-[#181698] ring-1 ring-[#81bfe9]/22">
                            风格：{fav.styleCategory}
                          </span>
                        </div>
                        {fav.note && <p className="mt-2 text-xs text-[#667694]">备注：{fav.note}</p>}
                        {!fav.available && (
                          <p className="mt-2 text-xs text-amber-700">
                            {fav.unavailableReason || "原作者已隐藏或删除该作品"}
                          </p>
                        )}
                      </div>
                    </Link>

                    <div className="flex items-center justify-between border-t border-[#81bfe9]/18 bg-white/55 px-3 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFav(fav);
                          setFavSceneInput(fav.sceneCategory);
                          setFavStyleInput(fav.styleCategory);
                          setFavNoteInput(fav.note);
                        }}
                        className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 font-medium text-[#181698] hover:bg-white"
                      >
                        编辑分类/备注
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveFavorite(fav.postId)}
                        className="min-h-[36px] rounded-full px-3 text-rose-500 hover:bg-rose-50"
                      >
                        取消收藏
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === "notifications" && (
          <section className="glass-card-strong mt-4 rounded-[20px] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#181698]">站内消息通知</h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="min-h-[36px] rounded-full border border-[#81bfe9]/34 bg-white/80 px-3.5 text-xs font-semibold text-[#181698] hover:bg-white"
                >
                  全部标为已读
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#8f9bb2]">暂无互动或审核消息</p>
            ) : (
              <ul className="divide-y divide-[#81bfe9]/18">
                {notifications.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {!item.isRead && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#578af4]" />
                        )}
                        <p className="text-sm text-[#181698]">{formatNotificationText(item)}</p>
                      </div>
                      <span className="mt-0.5 block text-[11px] text-[#8f9bb2]">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    {item.targetType === "post" && item.targetId && (
                      <Link
                        href={`/community/posts/${item.targetId}`}
                        className="shrink-0 rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-white"
                      >
                        查看
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {activeTab === "social" && (
          <section className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="glass-card-strong rounded-[20px] p-5">
              <h2 className="text-sm font-bold text-[#181698]">我的关注（{following.length}）</h2>
              {following.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#8f9bb2]">还没有关注任何创作者</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#81bfe9]/18">
                  {following.map((item) => (
                    <li key={item.followingUid} className="flex items-center justify-between py-2.5">
                      <Link
                        href={`/community/users/${item.followingUid}`}
                        className="text-sm font-medium text-[#181698] hover:text-[#578af4] hover:underline"
                      >
                        {item.followingUserName || item.followingUid}
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleUnfollow(item.followingUid)}
                        className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 text-xs text-[#667694] hover:bg-white hover:text-[#181698]"
                      >
                        取消关注
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="glass-card-strong rounded-[20px] p-5">
              <h2 className="text-sm font-bold text-[#181698]">屏蔽名单（{blocks.length}）</h2>
              {blocks.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#8f9bb2]">屏蔽名单为空</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#81bfe9]/18">
                  {blocks.map((item) => (
                    <li key={item.blockedUid} className="flex items-center justify-between py-2.5">
                      <span className="text-sm text-[#667694]">
                        {item.blockedUserName || item.blockedUid}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleUnblock(item.blockedUid)}
                        className="min-h-[36px] rounded-full border border-[#81bfe9]/28 bg-white/80 px-3 text-xs font-medium text-[#181698] hover:bg-white"
                      >
                        解除屏蔽
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Edit post modal */}
      {editingPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form onSubmit={handleSavePostEdit} className="w-full max-w-lg space-y-4 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]">
            <h3 className="text-base font-bold text-[#181698]">编辑并重新提交审核</h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">标题</label>
              <input
                type="text"
                maxLength={120}
                value={postTitleInput}
                onChange={(e) => setPostTitleInput(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#181698]">正文</label>
              <textarea
                rows={4}
                maxLength={5000}
                value={postContentInput}
                onChange={(e) => setPostContentInput(e.target.value)}
                className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={postSaving}
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
              >
                {postSaving ? "保存中..." : "保存并送审"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Appeal modal */}
      {appealPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form onSubmit={handleSubmitAppeal} className="w-full max-w-md space-y-4 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]">
            <h3 className="text-base font-bold text-[#181698]">提交申诉：{appealPost.title}</h3>
            <textarea
              rows={4}
              maxLength={800}
              value={appealText}
              onChange={(e) => setAppealText(e.target.value)}
              placeholder="请填写申诉原因（至少 4 个字）"
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAppealPost(null)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={appealBusy}
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
              >
                {appealBusy ? "提交中..." : "提交申诉"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Favorite note modal */}
      {editingFav && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/28 p-4 backdrop-blur-sm">
          <form onSubmit={handleSaveFavoriteEdit} className="w-full max-w-md space-y-3 rounded-[24px] border border-[#81bfe9]/30 bg-white/95 p-6 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.22)]">
            <h3 className="text-base font-bold text-[#181698]">编辑收藏分类与备注</h3>
            <select
              value={favSceneInput}
              onChange={(e) => setFavSceneInput(e.target.value)}
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none"
            >
              {["日常", ...SCENE_OPTIONS].map((s) => (
                <option key={s} value={s}>
                  场景：{s}
                </option>
              ))}
            </select>
            <select
              value={favStyleInput}
              onChange={(e) => setFavStyleInput(e.target.value)}
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] focus:border-[#578af4] focus:outline-none"
            >
              {["通用", ...STYLE_OPTIONS].map((s) => (
                <option key={s} value={s}>
                  风格：{s}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={200}
              value={favNoteInput}
              onChange={(e) => setFavNoteInput(e.target.value)}
              placeholder="添加搭配笔记或参考备注"
              className="w-full rounded-xl border border-[#81bfe9]/32 bg-white px-3 py-2 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingFav(null)}
                className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white px-4 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
              >
                取消
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
              >
                保存
              </button>
            </div>
          </form>
        </div>
      )}
      </main>
      <FooterGradient />
    </div>
  );
}
