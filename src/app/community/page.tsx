"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PenLine } from "lucide-react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/lib/useAuth";
import { fetchCommunityFeed, setPostLike } from "@/lib/client/member-c";
import { buildCreateHref } from "@/lib/create-workbench";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";
import {
  COLOR_OPTIONS,
  SCENE_OPTIONS,
  STYLE_OPTIONS,
  formatSeasonLabel,
} from "@/components/community/SeasonLabels";
import type { FeedTab, PublicPostDTO } from "@/lib/member-c/types";

const FEED_TABS: Array<{ key: FeedTab; label: string }> = [
  { key: "recommended", label: "推荐" },
  { key: "same_season", label: "同季型" },
  { key: "latest", label: "最新" },
  { key: "hot", label: "热门" },
  { key: "following", label: "关注" },
];

const SEASON_FILTERS = [
  { key: "", label: "全部季型" },
  { key: "spring", label: "春季型" },
  { key: "summer", label: "夏季型" },
  { key: "autumn", label: "秋季型" },
  { key: "winter", label: "冬季型" },
];

const COLOR_SWATCH_MAP: Record<string, string> = {
  蓝: "#4f7cc4",
  粉: "#e88da5",
  绿: "#588b76",
  驼: "#b9936c",
  白: "#f7f5f0",
  黑: "#374151",
};

function CommunityFeedContent() {
  const searchParams = useSearchParams();
  const initialTag = (searchParams.get("tag") ?? "").trim().replace(/^#/, "");
  const initialKeyword = (searchParams.get("keyword") ?? "").trim();

  const { isAuthenticated, loading: authLoading } = useAuth();

  const [activeFeed, setActiveFeed] = useState<FeedTab>("recommended");
  const [keywordInput, setKeywordInput] = useState(initialKeyword);
  const [appliedKeyword, setAppliedKeyword] = useState(initialKeyword);
  const [selectedTag, setSelectedTag] = useState(initialTag);
  const [selectedSeason, setSelectedSeason] = useState("");
  const [selectedScene, setSelectedScene] = useState("");
  const [selectedStyle, setSelectedStyle] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [aiOnly, setAiOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [posts, setPosts] = useState<PublicPostDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [feedNotice, setFeedNotice] = useState<string | null>(null);
  const [viewerSeason, setViewerSeason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [likeToast, setLikeToast] = useState<string | null>(null);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedSeason) count += 1;
    if (selectedScene) count += 1;
    if (selectedStyle) count += 1;
    if (selectedColor) count += 1;
    if (aiOnly) count += 1;
    return count;
  }, [selectedSeason, selectedScene, selectedStyle, selectedColor, aiOnly]);

  const topicChips = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const post of posts) {
      for (const raw of post.tags) {
        const clean = raw.trim().replace(/^#/, "");
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          list.push(clean);
        }
      }
    }
    return list.slice(0, 10);
  }, [posts]);

  const loadFeed = useCallback(
    async (cursor = 0, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const res = await fetchCommunityFeed({
          feed: activeFeed,
          keyword: appliedKeyword || undefined,
          tag: selectedTag || undefined,
          season: selectedSeason || undefined,
          scene: selectedScene || undefined,
          style: selectedStyle || undefined,
          color: selectedColor || undefined,
          aiOnly: aiOnly || undefined,
          cursor,
          limit: 16,
        });
        setPosts((prev) => (append ? [...prev, ...res.posts] : res.posts));
        setNextCursor(res.nextCursor);
        setFeedNotice(res.feedNotice ?? null);
        setViewerSeason(res.viewerSeason ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "社区内容加载失败，请稍后重试。");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      activeFeed,
      appliedKeyword,
      selectedTag,
      selectedSeason,
      selectedScene,
      selectedStyle,
      selectedColor,
      aiOnly,
    ],
  );

  useEffect(() => {
    if (authLoading) return;
    void loadFeed(0, false);
  }, [authLoading, loadFeed]);

  function resetAllFilters() {
    setKeywordInput("");
    setAppliedKeyword("");
    setSelectedTag("");
    setSelectedSeason("");
    setSelectedScene("");
    setSelectedStyle("");
    setSelectedColor("");
    setAiOnly(false);
  }

  async function handleToggleLike(post: PublicPostDTO) {
    if (!isAuthenticated) {
      setLikeToast("请先登录后再点赞收藏喜欢的穿搭作品。");
      window.setTimeout(() => setLikeToast(null), 2600);
      return;
    }

    const nextLiked = !post.viewerState.liked;
    setPosts((prev) =>
      prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              stats: {
                ...item.stats,
                likes: Math.max(0, item.stats.likes + (nextLiked ? 1 : -1)),
              },
              viewerState: { ...item.viewerState, liked: nextLiked },
            }
          : item,
      ),
    );

    try {
      const res = await setPostLike(post.id, nextLiked);
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? {
                ...item,
                stats: { ...item.stats, likes: res.likeCount },
                viewerState: { ...item.viewerState, liked: res.liked },
              }
            : item,
        ),
      );
    } catch (err) {
      // Revert optimistic toggle on error.
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? {
                ...item,
                stats: { ...item.stats, likes: post.stats.likes },
                viewerState: { ...item.viewerState, liked: post.viewerState.liked },
              }
            : item,
        ),
      );
      setLikeToast(err instanceof Error ? err.message : "点赞失败，请重试。");
      window.setTimeout(() => setLikeToast(null), 2600);
    }
  }

  return (
    <main className="pb-16">
      {/* Compact translucent community top bar */}
      <div className="border-b border-[#81bfe9]/20 bg-white/64 backdrop-blur-[20px]">
        <div className="mx-auto max-w-6xl px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-bold text-[#181698] sm:text-xl">穿搭社区</h1>
              {viewerSeason && (
                <span className="rounded-full bg-[#eef6ff] px-2.5 py-0.5 text-xs font-semibold text-[#181698] ring-1 ring-[#81bfe9]/30">
                  我的季型：{formatSeasonLabel(viewerSeason)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Link
                href={buildCreateHref({ source: "community", mode: "manual" })}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#81bfe9]/34 bg-white/75 px-4 text-xs font-semibold text-[#181698] transition hover:bg-white sm:text-sm"
              >
                <PenLine className="h-3.5 w-3.5" />去创作
              </Link>
              <Link
                href="/community/publish"
                className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-[#578af4] px-4 text-xs font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] transition hover:bg-[#181698] sm:text-sm"
              >
                + 发布作品
              </Link>
            </div>
          </div>

          {/* Search + Filter Toggle */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedKeyword(keywordInput.trim());
            }}
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            <div className="relative min-w-[200px] flex-1">
              <input
                type="search"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="搜索穿搭关键词、#标签或作者"
                className="min-h-[40px] w-full rounded-full border border-[#81bfe9]/32 bg-white/78 px-4 text-sm text-[#181698] placeholder:text-[#8f9bb2] focus:border-[#578af4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#578af4]/20"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] rounded-full bg-[#578af4] px-4 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(87,138,244,0.2)] transition hover:bg-[#181698]"
            >
              搜索
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition ${
                filtersOpen || activeFilterCount > 0
                  ? "border-[#578af4] bg-[#eef6ff] text-[#181698]"
                  : "border-[#81bfe9]/34 bg-white/72 text-[#181698] hover:bg-white"
              }`}
            >
              <span>筛选</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#578af4] px-1 text-[10px] text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </form>

          {/* Feed Tabs */}
          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {FEED_TABS.map((tab) => {
              const active = activeFeed === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveFeed(tab.key)}
                  className={`min-h-[38px] shrink-0 rounded-full px-4 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? "bg-[#181698] text-white shadow-[0_10px_24px_rgba(24,22,152,0.18)]"
                      : "border border-[#81bfe9]/24 bg-white/58 text-[#667694] hover:bg-white hover:text-[#181698]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Collapsible Filters Drawer */}
          {filtersOpen && (
            <div className="glass-card mt-3 space-y-3 rounded-[20px] p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-semibold text-[#181698]">季型</span>
                {SEASON_FILTERS.map((item) => (
                  <button
                    key={item.key || "all"}
                    type="button"
                    onClick={() => setSelectedSeason(item.key)}
                    className={`min-h-[34px] rounded-full px-3 font-medium transition ${
                      selectedSeason === item.key
                        ? "bg-[#181698] text-white"
                        : "border border-[#81bfe9]/22 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-semibold text-[#181698]">场景</span>
                <button
                  type="button"
                  onClick={() => setSelectedScene("")}
                  className={`min-h-[34px] rounded-full px-3 font-medium transition ${
                    !selectedScene
                      ? "bg-[#181698] text-white"
                      : "border border-[#81bfe9]/22 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                  }`}
                >
                  不限
                </button>
                {SCENE_OPTIONS.map((scene) => (
                  <button
                    key={scene}
                    type="button"
                    onClick={() => setSelectedScene(selectedScene === scene ? "" : scene)}
                    className={`min-h-[34px] rounded-full px-3 font-medium transition ${
                      selectedScene === scene
                        ? "bg-[#181698] text-white"
                        : "border border-[#81bfe9]/22 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                    }`}
                  >
                    {scene}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-semibold text-[#181698]">风格</span>
                <button
                  type="button"
                  onClick={() => setSelectedStyle("")}
                  className={`min-h-[34px] rounded-full px-3 font-medium transition ${
                    !selectedStyle
                      ? "bg-[#181698] text-white"
                      : "border border-[#81bfe9]/22 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                  }`}
                >
                  不限
                </button>
                {STYLE_OPTIONS.map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setSelectedStyle(selectedStyle === style ? "" : style)}
                    className={`min-h-[34px] rounded-full px-3 font-medium transition ${
                      selectedStyle === style
                        ? "bg-[#181698] text-white"
                        : "border border-[#81bfe9]/22 bg-white/72 text-[#667694] hover:bg-white hover:text-[#181698]"
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#181698]">主色</span>
                  {COLOR_OPTIONS.map((color) => {
                    const active = selectedColor === color.value;
                    return (
                      <button
                        key={color.value}
                        type="button"
                        onClick={() => setSelectedColor(active ? "" : color.value)}
                        title={color.label}
                        className={`h-7 w-7 rounded-full border-2 transition ${
                          active ? "scale-110 border-[#181698] ring-2 ring-[#578af4]/35" : "border-white/90 shadow-sm"
                        }`}
                        style={{ backgroundColor: COLOR_SWATCH_MAP[color.value] || "#d1d5db" }}
                        aria-label={`按 ${color.label} 筛选`}
                      />
                    );
                  })}
                  <label className="ml-2 inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 text-[#667694]">
                    <input
                      type="checkbox"
                      checked={aiOnly}
                      onChange={(e) => setAiOnly(e.target.checked)}
                      className="h-4 w-4 accent-[#578af4]"
                    />
                    <span>仅看 AI 参考</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[34px] rounded-full px-3 font-medium text-[#667694] hover:bg-white hover:text-[#181698]"
                >
                  重置全部筛选
                </button>
              </div>
            </div>
          )}

          {/* Real topic chips from feed */}
          {(topicChips.length > 0 || selectedTag || appliedKeyword) && (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag("")}
                  className="min-h-[36px] shrink-0 rounded-full bg-[#181698] px-3 text-xs font-semibold text-white"
                >
                  #{selectedTag} ×
                </button>
              )}
              {appliedKeyword && (
                <button
                  type="button"
                  onClick={() => {
                    setKeywordInput("");
                    setAppliedKeyword("");
                  }}
                  className="min-h-[36px] shrink-0 rounded-full bg-[#eef6ff] px-3 text-xs font-semibold text-[#181698] ring-1 ring-[#81bfe9]/30"
                >
                  关键词：{appliedKeyword} ×
                </button>
              )}
              {topicChips
                .filter((tag) => tag !== selectedTag)
                .map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(tag)}
                    className="min-h-[36px] shrink-0 rounded-full border border-[#81bfe9]/28 bg-white/72 px-3 text-xs font-medium text-[#667694] hover:border-[#578af4] hover:bg-white hover:text-[#181698]"
                  >
                    #{tag}
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Waterfall Content */}
      <div className="mx-auto max-w-6xl px-3 pt-4 sm:px-4 sm:pt-6">
        {feedNotice && (
          <div className="glass-card mb-4 rounded-xl px-4 py-2.5 text-xs text-[#667694]">
            {feedNotice}
          </div>
        )}

        {likeToast && (
          <div className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#181698] px-4 py-2 text-xs text-white shadow-[0_16px_36px_rgba(24,22,152,0.28)]">
            {likeToast}
          </div>
        )}

        {error ? (
          <div className="glass-card-strong rounded-[20px] border-rose-200 p-8 text-center">
            <p className="text-sm text-rose-700">{error}</p>
            <button
              type="button"
              onClick={() => void loadFeed(0, false)}
              className="mt-4 min-h-[40px] rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white hover:bg-[#181698]"
            >
              重新加载
            </button>
          </div>
        ) : loading ? (
          <div className="columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="glass-card mb-3 break-inside-avoid overflow-hidden rounded-[20px] sm:mb-4"
              >
                <div className={`animate-pulse bg-[#eef6ff] ${idx % 2 === 0 ? "aspect-[3/4]" : "aspect-[4/5]"}`} />
                <div className="space-y-2 p-3">
                  <div className="h-3.5 w-4/5 animate-pulse rounded bg-[#eef6ff]" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-[#eef6ff]/70" />
                </div>
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="glass-card-strong rounded-[20px] p-10 text-center">
            <p className="text-base font-bold text-[#181698]">暂无符合条件的公开穿搭</p>
            <p className="mt-1.5 text-xs font-light text-[#667694]">
              可以尝试重置筛选条件，或者发布你的第一组配色灵感。
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {(activeFilterCount > 0 || appliedKeyword || selectedTag) && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[40px] rounded-full border border-[#81bfe9]/34 bg-white/70 px-5 text-xs font-semibold text-[#181698] hover:bg-white"
                >
                  清空筛选
                </button>
              )}
              <Link
                href="/community/publish"
                className="inline-flex min-h-[40px] items-center rounded-full bg-[#578af4] px-5 text-xs font-semibold text-white shadow-[0_14px_30px_rgba(87,138,244,0.24)] hover:bg-[#181698]"
              >
                去发一条笔记
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4">
              {posts.map((post) => {
                const seasonBadge = post.adaptedSeasons[0]
                  ? formatSeasonLabel(post.adaptedSeasons[0])
                  : post.author.seasonType
                    ? formatSeasonLabel(post.author.seasonType)
                    : null;

                return (
                  <article
                    key={post.id}
                    className="glass-card mb-3 break-inside-avoid overflow-hidden rounded-[20px] transition hover:-translate-y-0.5 hover:shadow-[0_24px_54px_-24px_rgba(24,22,152,0.16)] sm:mb-4"
                  >
                    <Link href={`/community/posts/${post.id}`} className="block">
                      {post.coverUrl ? (
                        <div className="relative min-h-[160px] overflow-hidden bg-[#eef6ff]/65">
                          <CommunityMediaImage
                            src={post.coverUrl}
                            alt={post.title}
                            isPublic
                            className="w-full object-cover"
                          />
                          {post.media.length > 1 && (
                            <span className="absolute right-2 top-2 rounded-full bg-[#181698]/72 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                              1/{post.media.length}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="bg-gradient-to-br from-[#eef6ff]/90 to-white/75 px-3.5 py-5">
                          <p className="line-clamp-4 text-xs leading-relaxed text-[#181698]/85 sm:text-sm">
                            {post.content}
                          </p>
                        </div>
                      )}

                      <div className="px-3 pt-2.5">
                        <h2 className="line-clamp-2 text-xs font-semibold leading-snug text-[#181698] sm:text-sm">
                          {post.title}
                        </h2>
                        {seasonBadge && (
                          <span className="mt-1.5 inline-block rounded-full bg-[#eef6ff] px-2 py-0.5 text-[10px] font-semibold text-[#578af4] ring-1 ring-[#81bfe9]/28">
                            {seasonBadge}
                          </span>
                        )}
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-2">
                      <Link
                        href={`/community/users/${post.author.uid}`}
                        className="flex min-h-[36px] min-w-0 items-center gap-1.5 text-xs text-[#667694] hover:text-[#181698]"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#578af4]/15 text-[10px] font-semibold text-[#181698]">
                          {(post.author.nickname || "U").slice(0, 1).toUpperCase()}
                        </span>
                        <span className="truncate">{post.author.nickname}</span>
                      </Link>

                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        aria-label={post.viewerState.liked ? "取消点赞" : "点赞"}
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs transition ${
                          post.viewerState.liked
                            ? "text-rose-600"
                            : "text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                        }`}
                      >
                        <span>{post.viewerState.liked ? "♥" : "♡"}</span>
                        <span>{post.stats.likes}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {nextCursor !== null && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadFeed(nextCursor, true)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-[#81bfe9]/34 bg-white/75 px-7 text-xs font-semibold text-[#181698] hover:bg-white disabled:opacity-60"
                >
                  {loadingMore ? "加载更多穿搭..." : "加载更多"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default function CommunityFeedPage() {
  return (
    <div className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <Suspense
        fallback={
          <main className="px-4 py-12 text-center text-sm text-[#667694]">
            正在加载穿搭社区...
          </main>
        }
      >
        <CommunityFeedContent />
      </Suspense>
      <FooterGradient />
    </div>
  );
}
