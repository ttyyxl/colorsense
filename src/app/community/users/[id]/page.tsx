"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/lib/useAuth";
import {
  fetchPublicUserProfile,
  setBlockUser,
  setFollowUser,
  submitReport,
} from "@/lib/client/member-c";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";
import { formatSeasonLabel } from "@/components/community/SeasonLabels";
import type { PublicPostDTO, PublicUserProfileDTO } from "@/lib/member-c/types";

export default function CommunityPublicUserPage() {
  const params = useParams<{ id: string }>();
  const targetUid = typeof params?.id === "string" ? params.id : "";
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [profile, setProfile] = useState<PublicUserProfileDTO | null>(null);
  const [posts, setPosts] = useState<PublicPostDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  const loadProfile = useCallback(async () => {
    if (!targetUid) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPublicUserProfile(targetUid);
      setProfile(res.profile);
      setPosts(res.posts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "用户信息加载失败");
    } finally {
      setLoading(false);
    }
  }, [targetUid]);

  useEffect(() => {
    if (authLoading) return;
    void loadProfile();
  }, [authLoading, loadProfile]);

  async function handleToggleFollow() {
    if (!profile) return;
    if (!isAuthenticated) {
      showToast("请先登录后再关注作者");
      return;
    }
    setBusy(true);
    const next = !profile.viewerState.isFollowing;
    try {
      const res = await setFollowUser(profile.uid, next);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              stats: prev.stats ? { ...prev.stats, followers: res.followerCount } : prev.stats,
              viewerState: { ...prev.viewerState, isFollowing: res.following },
            }
          : prev,
      );
      showToast(res.following ? "关注成功" : "已取消关注");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleBlock() {
    if (!profile) return;
    if (!isAuthenticated) {
      showToast("请先登录后操作");
      return;
    }
    setBusy(true);
    const next = !profile.viewerState.isBlocked;
    try {
      await setBlockUser(profile.uid, next);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              viewerState: { ...prev.viewerState, isBlocked: next },
            }
          : prev,
      );
      showToast(next ? "已屏蔽该用户" : "已解除屏蔽");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleReportUser() {
    if (!profile) return;
    if (!isAuthenticated) {
      showToast("请先登录后再举报");
      return;
    }
    try {
      await submitReport({
        targetType: "user",
        targetId: profile.uid,
        reason: "用户主页内容不当",
        detail: "来自创作者公开主页举报",
      });
      showToast("已提交举报，感谢反馈");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "举报失败");
    }
  }

  if (authLoading || loading) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12 text-center text-sm text-[#667694]">
          正在加载创作者主页...
        </main>
        <FooterGradient />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <main className="px-4 py-12">
          <div className="glass-card-strong mx-auto max-w-md rounded-[24px] p-8 text-center">
            <p className="text-sm text-[#667694]">{error || "未找到该用户"}</p>
            <Link
              href="/community"
              className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
            >
              返回社区
            </Link>
          </div>
        </main>
        <FooterGradient />
      </div>
    );
  }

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
        <div className="mb-4">
          <Link
            href="/community"
            className="inline-flex min-h-[40px] items-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] hover:bg-white"
          >
            ← 返回社区
          </Link>
        </div>

        <section className="glass-card-strong rounded-[24px] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#181698] text-lg font-semibold text-white shadow-sm">
                {(profile.nickname || "U").slice(0, 1).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-[#181698] sm:text-xl">
                    {profile.nickname}
                  </h1>
                  {profile.seasonType && (
                    <span className="rounded-full bg-[#eef6ff] px-2.5 py-0.5 text-xs font-semibold text-[#578af4] ring-1 ring-[#81bfe9]/30">
                      {formatSeasonLabel(profile.seasonType)}
                    </span>
                  )}
                </div>

                {profile.bio && (
                  <p className="mt-1 text-xs font-light leading-relaxed text-[#667694]">{profile.bio}</p>
                )}

                {profile.positioning && profile.positioning.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {profile.positioning.map((item) => (
                      <span
                        key={item}
                        className="rounded-full bg-[#eef6ff]/75 px-2.5 py-0.5 text-[11px] font-medium text-[#181698] ring-1 ring-[#81bfe9]/22"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                )}

                {profile.colorPalette && profile.colorPalette.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <span className="text-[11px] text-[#8f9bb2]">常穿色系</span>
                    {profile.colorPalette.map((hex) => (
                      <span
                        key={hex}
                        className="h-4 w-4 rounded-full border border-white shadow-sm ring-1 ring-[#81bfe9]/30"
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {profile.viewerState.isSelf ? (
              <Link
                href="/me"
                className="inline-flex min-h-[40px] items-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] hover:bg-white"
              >
                进入我的主页
              </Link>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleFollow()}
                  className={`min-h-[40px] rounded-full px-5 text-xs font-semibold transition ${
                    profile.viewerState.isFollowing
                      ? "border border-[#81bfe9]/34 bg-white/75 text-[#667694] hover:bg-white hover:text-[#181698]"
                      : "bg-[#578af4] text-white shadow-[0_10px_24px_rgba(87,138,244,0.22)] hover:bg-[#181698]"
                  }`}
                >
                  {profile.viewerState.isFollowing ? "已关注" : "+ 关注"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleBlock()}
                  className="min-h-[40px] rounded-full border border-[#81bfe9]/30 bg-white/70 px-3.5 text-xs font-medium text-[#667694] hover:bg-white hover:text-[#181698]"
                >
                  {profile.viewerState.isBlocked ? "解除屏蔽" : "屏蔽"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleReportUser()}
                  className="min-h-[40px] rounded-full border border-[#81bfe9]/30 bg-white/70 px-3.5 text-xs font-medium text-[#667694] hover:bg-white hover:text-[#181698]"
                >
                  举报
                </button>
              </div>
            )}
          </div>

          {profile.stats && (
            <div className="mt-5 grid grid-cols-4 gap-2 border-t border-[#81bfe9]/20 pt-4 text-center text-xs">
              <div>
                <div className="text-base font-bold text-[#181698]">
                  {profile.stats.publishedPosts}
                </div>
                <div className="text-[#8f9bb2]">公开作品</div>
              </div>
              <div>
                <div className="text-base font-bold text-[#181698]">
                  {profile.stats.followers}
                </div>
                <div className="text-[#8f9bb2]">粉丝</div>
              </div>
              <div>
                <div className="text-base font-bold text-[#181698]">
                  {profile.stats.following}
                </div>
                <div className="text-[#8f9bb2]">关注</div>
              </div>
              <div>
                <div className="text-base font-bold text-[#181698]">
                  {profile.stats.totalLikes}
                </div>
                <div className="text-[#8f9bb2]">获赞</div>
              </div>
            </div>
          )}
        </section>

        <section className="mt-6">
          <h2 className="mb-3 text-sm font-bold text-[#181698]">公开穿搭作品</h2>
          {posts.length === 0 ? (
            <div className="glass-card-strong rounded-[20px] p-10 text-center text-xs text-[#667694]">
              该作者暂未公开展示穿搭作品
            </div>
          ) : (
            <div className="columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4">
              {posts.map((post) => (
                <article
                  key={post.id}
                  className="glass-card mb-3 break-inside-avoid overflow-hidden rounded-[20px] transition hover:-translate-y-0.5 hover:shadow-[0_24px_54px_-24px_rgba(24,22,152,0.16)] sm:mb-4"
                >
                  <Link href={`/community/posts/${post.id}`} className="block">
                    {post.coverUrl ? (
                      <CommunityMediaImage
                        src={post.coverUrl}
                        alt={post.title}
                        isPublic
                        className="w-full object-cover"
                      />
                    ) : (
                      <div className="bg-gradient-to-br from-[#eef6ff]/90 to-white/75 px-3.5 py-5 text-xs text-[#181698]/85">
                        {post.content}
                      </div>
                    )}
                    <div className="p-3">
                      <h3 className="line-clamp-2 text-xs font-semibold text-[#181698] sm:text-sm">
                        {post.title}
                      </h3>
                      <div className="mt-1.5 text-[11px] text-[#8f9bb2]">♥ {post.stats.likes}</div>
                    </div>
                  </Link>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
      </main>
      <FooterGradient />
    </div>
  );
}
