"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Flag,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";
import { POST_STATUS_META, formatDateTime, formatSeasonLabel } from "@/components/community/SeasonLabels";
import {
  AdminApiError,
  adminLogout,
  adminResolveAppeal,
  adminResolveReport,
  adminReviewPost,
  changeAdminPassword,
  fetchAdminAccounts,
  fetchAdminAnalytics,
  fetchAdminModerationOverview,
  fetchAdminSession,
  setAdminAccountActive,
  type AdminModerationOverview,
} from "@/lib/client/admin";
import { clearAdminSessionState, setAdminSessionVerified } from "@/lib/client/admin-session-store";
import type {
  AdminAccountPublicDTO,
  AdminOperationsAnalyticsDTO,
  AdminSessionDTO,
  AnalyticsTimeRange,
  PublicPostDTO,
} from "@/lib/member-c/types";

type AdminSection =
  | "overview"
  | "analytics"
  | "pending"
  | "posts"
  | "reports"
  | "appeals"
  | "logs"
  | "accounts"
  | "profile";

type AdminTrendMetric =
  | "newUsers"
  | "newPosts"
  | "views"
  | "likes"
  | "comments"
  | "favorites"
  | "recreations"
  | "moderationActions";

const ANALYTICS_RANGES: Array<{ key: AnalyticsTimeRange; label: string }> = [
  { key: "7d", label: "近 7 天" },
  { key: "30d", label: "近 30 天" },
  { key: "90d", label: "近 90 天" },
  { key: "all", label: "全部" },
];

const ADMIN_TREND_METRICS: Array<{ key: AdminTrendMetric; label: string }> = [
  { key: "views", label: "浏览" },
  { key: "likes", label: "点赞" },
  { key: "comments", label: "评论" },
  { key: "favorites", label: "收藏" },
  { key: "recreations", label: "复刻" },
  { key: "newPosts", label: "新增作品" },
  { key: "newUsers", label: "新增用户" },
  { key: "moderationActions", label: "治理操作" },
];

type PostSubFilter = "published" | "rejected" | "removed" | "flagged";
type LogTargetFilter = "all" | "post" | "report" | "appeal";

interface NavItemConfig {
  id: AdminSection;
  label: string;
  group: "overview" | "governance" | "system";
  icon: ReactNode;
  badge?: number;
  adminOnly?: boolean;
}

const SECTION_META: Record<AdminSection, { title: string; subtitle: string }> = {
  overview: {
    title: "工作台概览",
    subtitle: "基于 CloudBase 实时数据的社区内容审核、举报申诉与治理总览。",
  },
  analytics: {
    title: "运营看板",
    subtitle: "仅超级管理员可查看的全站社区增长、互动趋势、治理审计分布与跨模块接入状态。",
  },
  pending: {
    title: "内容审核",
    subtitle: "审核用户投稿作品，核查内容合规性并填写明确的通过或拒绝理由。",
  },
  posts: {
    title: "帖子管理",
    subtitle: "按状态检索与管理已发布、已拒绝和已下架作品，支持违规下架与恢复公开。",
  },
  reports: {
    title: "举报处理",
    subtitle: "核查社区用户提交的违规举报工单，并联动下架目标内容或驳回举报。",
  },
  appeals: {
    title: "作者申诉",
    subtitle: "复核作者针对驳回或下架决定提交的申诉工单，支持通过恢复或维持原判。",
  },
  logs: {
    title: "审核日志",
    subtitle: "不可篡改的后台治理与内容状态流转审计轨迹。",
  },
  accounts: {
    title: "账号管理",
    subtitle: "仅超级管理员可查看和管理独立管理员 / 审核员账号的启用状态。",
  },
  profile: {
    title: "个人账号设置",
    subtitle: "查看当前独立管理员会话信息、角色权限范围并修改登录密码。",
  },
};

export default function AdminConsolePage() {
  const router = useRouter();
  const [session, setSession] = useState<AdminSessionDTO | null>(null);
  const [overview, setOverview] = useState<AdminModerationOverview | null>(null);
  const [accounts, setAccounts] = useState<AdminAccountPublicDTO[]>([]);
  const [activeTab, setActiveTab] = useState<AdminSection>("overview");
  const [postFilter, setPostFilter] = useState<PostSubFilter>("published");
  const [logTargetFilter, setLogTargetFilter] = useState<LogTargetFilter>("all");
  const [logSearchQuery, setLogSearchQuery] = useState("");
  const [reasonInputs, setReasonInputs] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // C10 Admin Analytics
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsTimeRange>("30d");
  const [analyticsTrendMetric, setAnalyticsTrendMetric] = useState<AdminTrendMetric>("views");
  const [analytics, setAnalytics] = useState<AdminOperationsAnalyticsDTO | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");

  // Change password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwPending, setPwPending] = useState(false);

  const isSuperAdmin = session?.role === "admin";

  // Sync initial ?tab= without useSearchParams (safe for Next.js 14 prerender)
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (
      tab === "overview" ||
      tab === "analytics" ||
      tab === "pending" ||
      tab === "posts" ||
      tab === "reports" ||
      tab === "appeals" ||
      tab === "logs" ||
      tab === "accounts" ||
      tab === "profile"
    ) {
      setActiveTab(tab);
    } else if (tab === "published") {
      setActiveTab("posts");
      setPostFilter("published");
    } else if (tab === "flagged") {
      setActiveTab("posts");
      setPostFilter("flagged");
    } else if (tab === "security") {
      setActiveTab("profile");
    }
  }, []);

  const selectSection = useCallback((nextTab: AdminSection, nextPostFilter?: PostSubFilter) => {
    setActiveTab(nextTab);
    if (nextPostFilter) {
      setPostFilter(nextPostFilter);
    }
    setMobileMenuOpen(false);
    if (typeof window !== "undefined") {
      const targetUrl = nextTab === "overview" ? "/admin" : `/admin?tab=${nextTab}`;
      window.history.replaceState(null, "", targetUrl);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const admin = await fetchAdminSession();
      setAdminSessionVerified(admin, { broadcastCrossTab: false });
      setSession(admin);

      const data = await fetchAdminModerationOverview();
      setOverview(data);

      if (admin.role === "admin") {
        const list = await fetchAdminAccounts().catch(() => []);
        setAccounts(list);
      } else {
        setAccounts([]);
      }
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.status === 403) {
          clearAdminSessionState({ broadcastCrossTab: true });
          router.replace("/admin/login?next=%2Fadmin&denied=1");
          return;
        }
        if (err.status === 401) {
          clearAdminSessionState({ broadcastCrossTab: true });
          router.replace("/admin/login?next=%2Fadmin");
          return;
        }
      }
      const msg = err instanceof Error ? err.message : "需要管理员登录";
      if (msg.includes("未登录") || msg.includes("失效") || msg.includes("无权") || msg.includes("ADMIN_")) {
        clearAdminSessionState({ broadcastCrossTab: true });
        router.replace("/admin/login?next=%2Fadmin");
        return;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [router]);

  const loadAnalytics = useCallback(async (range: AnalyticsTimeRange) => {
    setAnalyticsLoading(true);
    setAnalyticsError("");
    try {
      const data = await fetchAdminAnalytics(range);
      setAnalytics(data);
    } catch (err) {
      setAnalyticsError(err instanceof Error ? err.message : "运营看板数据加载失败");
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeTab === "analytics" && session?.role === "admin") {
      void loadAnalytics(analyticsRange);
    }
  }, [activeTab, analyticsRange, loadAnalytics, session?.role]);

  async function handleLogout() {
    await adminLogout().catch(() => undefined);
    router.replace("/admin/login");
    router.refresh();
  }

  async function handleReviewPost(postId: string, decision: "approve" | "reject" | "remove" | "restore") {
    const defaultReasons: Record<typeof decision, string> = {
      approve: "内容合规，准予公开展示",
      reject: "不符合社区规范，审核不通过",
      remove: "经核查违规，执行下架处理",
      restore: "复核通过，恢复公开展示",
    };
    const reason = (reasonInputs[postId] ?? "").trim() || defaultReasons[decision];
    setBusyId(postId);
    setNotice("");
    setError("");
    try {
      await adminReviewPost(postId, decision, reason);
      setNotice(`操作成功：已将帖子流转为「${decision}」，并记录审计日志。`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "审核操作失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveReport(reportId: string, decision: "dismiss" | "remove_target") {
    const note =
      (reasonInputs[reportId] ?? "").trim() ||
      (decision === "dismiss" ? "经核查未违反社区规范" : "确认违规并下架目标内容");
    setBusyId(reportId);
    setNotice("");
    setError("");
    try {
      await adminResolveReport(reportId, decision, note);
      setNotice("举报工单已处理并写入审计日志。");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "举报处理失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveAppeal(appealId: string, decision: "approve" | "reject") {
    const note =
      (reasonInputs[appealId] ?? "").trim() ||
      (decision === "approve" ? "申诉复核通过，恢复公开" : "维持原处置结果");
    setBusyId(appealId);
    setNotice("");
    setError("");
    try {
      await adminResolveAppeal(appealId, decision, note);
      setNotice("申诉工单已裁决。");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "申诉处理失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");
    if (!currentPassword || !newPassword) {
      setError("请填写当前密码和新密码。");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致。");
      return;
    }
    setPwPending(true);
    try {
      await changeAdminPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("管理员密码已修改并刷新会话，旧凭证已自动吊销。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改密码失败");
    } finally {
      setPwPending(false);
    }
  }

  async function handleToggleAccount(account: AdminAccountPublicDTO) {
    setBusyId(account.id);
    setError("");
    setNotice("");
    try {
      await setAdminAccountActive(account.id, !account.isActive);
      setNotice(`已${account.isActive ? "禁用" : "启用"}账号 ${account.username}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "账号状态更新失败");
    } finally {
      setBusyId(null);
    }
  }

  const filterPosts = useCallback(
    (list: PublicPostDTO[]) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return list;
      return list.filter((p) =>
        `${p.title} ${p.content} ${p.author.nickname} ${p.id}`.toLowerCase().includes(q),
      );
    },
    [searchQuery],
  );

  const filteredPending = useMemo(() => filterPosts(overview?.pendingPosts ?? []), [filterPosts, overview?.pendingPosts]);
  const filteredPublished = useMemo(
    () => filterPosts(overview?.publishedPosts ?? []),
    [filterPosts, overview?.publishedPosts],
  );
  const filteredRejected = useMemo(
    () => filterPosts(overview?.rejectedPosts ?? []),
    [filterPosts, overview?.rejectedPosts],
  );
  const filteredRemoved = useMemo(
    () => filterPosts(overview?.removedPosts ?? []),
    [filterPosts, overview?.removedPosts],
  );
  const filteredFlagged = useMemo(() => filterPosts(overview?.flaggedPosts ?? []), [filterPosts, overview?.flaggedPosts]);

  const currentManagedPosts = useMemo(() => {
    switch (postFilter) {
      case "published":
        return filteredPublished;
      case "rejected":
        return filteredRejected;
      case "removed":
        return filteredRemoved;
      case "flagged":
        return filteredFlagged;
    }
  }, [filteredFlagged, filteredPublished, filteredRejected, filteredRemoved, postFilter]);

  const filteredActions = useMemo(() => {
    const actions = overview?.recentActions ?? [];
    const q = logSearchQuery.trim().toLowerCase();
    return actions.filter((act) => {
      if (logTargetFilter !== "all" && act.targetType !== logTargetFilter) {
        return false;
      }
      if (!q) return true;
      return `${act.targetType} ${act.action} ${act.targetId} ${act.moderatorUid} ${act.reason}`
        .toLowerCase()
        .includes(q);
    });
  }, [logSearchQuery, logTargetFilter, overview?.recentActions]);

  const navItems = useMemo<NavItemConfig[]>(() => {
    const all: NavItemConfig[] = [
      {
        id: "overview",
        label: "工作台概览",
        group: "overview",
        icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
      },
      {
        id: "analytics",
        label: "运营看板",
        group: "overview",
        icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
        adminOnly: true,
      },
      {
        id: "pending",
        label: "内容审核",
        group: "governance",
        icon: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
        badge: overview?.counts.pending ?? 0,
      },
      {
        id: "posts",
        label: "帖子管理",
        group: "governance",
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        badge: overview ? overview.counts.published + overview.counts.rejected + overview.counts.removed : 0,
      },
      {
        id: "reports",
        label: "举报处理",
        group: "governance",
        icon: <Flag className="h-4 w-4" aria-hidden="true" />,
        badge: overview?.counts.openReports ?? 0,
      },
      {
        id: "appeals",
        label: "作者申诉",
        group: "governance",
        icon: <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />,
        badge: overview?.counts.openAppeals ?? 0,
      },
      {
        id: "logs",
        label: "审核日志",
        group: "governance",
        icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
      },
      {
        id: "accounts",
        label: "账号管理",
        group: "system",
        icon: <Users className="h-4 w-4" aria-hidden="true" />,
        badge: accounts.length,
        adminOnly: true,
      },
      {
        id: "profile",
        label: "个人账号设置",
        group: "system",
        icon: <UserCog className="h-4 w-4" aria-hidden="true" />,
      },
    ];
    return all.filter((item) => !item.adminOnly || isSuperAdmin);
  }, [accounts.length, isSuperAdmin, overview]);

  const activeAccountCount = useMemo(() => accounts.filter((a) => a.isActive).length, [accounts]);

  if (loading && !session) {
    return (
      <main className="home-dashboard-shell flex min-h-screen items-center justify-center px-6">
        <div className="glass-card rounded-2xl px-6 py-4 text-sm font-semibold text-[#181698]">
          正在校验管理员会话...
        </div>
      </main>
    );
  }

  const sectionInfo = SECTION_META[activeTab];

  return (
    <main className="home-dashboard-shell flex min-h-screen flex-col text-[#181698]">
      {/* Dedicated Admin Topbar */}
      <header className="sticky top-0 z-40 border-b border-[#81bfe9]/20 bg-white/75 backdrop-blur-[20px]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "关闭后台导航菜单" : "打开后台导航菜单"}
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#81bfe9]/28 bg-white text-[#181698] hover:bg-[#eef6ff] lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#181698] sm:h-6 sm:w-6" aria-hidden="true" />
            <span className="truncate text-base font-bold text-[#181698] sm:text-lg">ColorSense 管理后台</span>
            {session && (
              <span className="hidden rounded-full bg-[#eef6ff] px-3 py-0.5 text-xs font-semibold text-[#578af4] sm:inline-block">
                {session.role === "admin" ? "超级管理员" : "内容审核员"} · {session.username}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/community"
              className="hidden items-center gap-1 rounded-xl border border-[#81bfe9]/28 bg-white px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff] sm:inline-flex"
            >
              返回社区
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1 rounded-xl border border-[#81bfe9]/28 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff] sm:px-3"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">刷新</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 sm:px-3"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              退出登录
            </button>
          </div>
        </div>

        {/* Mobile Collapsible Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-[#81bfe9]/20 bg-white/95 px-4 py-4 shadow-lg backdrop-blur-xl lg:hidden">
            {session && (
              <div className="mb-3 flex items-center justify-between rounded-2xl border border-[#81bfe9]/20 bg-[#f4f8fe] px-3.5 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-[#181698]">{session.nickname}</p>
                  <p className="text-[#667694]">
                    {session.role === "admin" ? "超级管理员" : "内容审核员"} · @{session.username}
                  </p>
                </div>
                <Link
                  href="/community"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-[#578af4]"
                >
                  社区首页
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            )}
            <AdminSidebarNavList items={navItems} activeTab={activeTab} onSelect={(tab) => selectSection(tab)} />
          </div>
        )}
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-3 pb-16 pt-5 sm:px-6 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:pt-8">
        {/* Desktop Persistent Sidebar */}
        <aside className="hidden lg:sticky lg:top-24 lg:block">
          <div className="glass-card-strong rounded-[26px] p-4">
            {session && (
              <div className="mb-4 rounded-2xl border border-[#81bfe9]/22 bg-white/75 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-[#181698]">{session.nickname}</span>
                  <span className="shrink-0 rounded-full bg-[#eef6ff] px-2 py-0.5 text-[11px] font-semibold text-[#578af4]">
                    {session.role === "admin" ? "admin" : "moderator"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#667694]">账号：@{session.username}</p>
                <p className="mt-0.5 text-[11px] text-[#8f9bb2]">会话隔离：cs_admin_session</p>
              </div>
            )}

            <AdminSidebarNavList items={navItems} activeTab={activeTab} onSelect={(tab) => selectSection(tab)} />
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="min-w-0 space-y-5">
          {/* Mobile Quick Switch Strip */}
          <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden" aria-label="后台模块快速切换">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "bg-[#181698] text-white shadow-sm"
                      : "border border-[#81bfe9]/25 bg-white/80 text-[#181698]"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {typeof item.badge === "number" && item.badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active ? "bg-white/20 text-white" : "bg-[#eef6ff] text-[#578af4]"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Section Header */}
          <section className="glass-card-strong rounded-[26px] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-[#181698] sm:text-2xl">{sectionInfo.title}</h1>
                <p className="mt-1 text-xs leading-5 text-[#667694] sm:text-sm">{sectionInfo.subtitle}</p>
              </div>
              {session && (
                <div className="text-right text-xs text-[#667694]">
                  <p>
                    操作身份：<strong className="text-[#181698]">{session.username}</strong>（
                    {session.role === "admin" ? "超级管理员" : "内容审核员"}）
                  </p>
                  <p className="mt-0.5">最近登录：{formatDateTime(session.lastLoginAt)}</p>
                </div>
              )}
            </div>
          </section>

          {error && (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
              {notice}
            </div>
          )}

          {/* Overview Section (Real CloudBase Data Only) */}
          {activeTab === "overview" && overview && session && (
            <div className="space-y-5">
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                <CountCard
                  label="待审核帖子"
                  value={overview.counts.pending}
                  hint="点击进入内容审核"
                  tone="text-amber-700"
                  onClick={() => selectSection("pending")}
                />
                <CountCard
                  label="已发布帖子"
                  value={overview.counts.published}
                  hint="公开社区可见作品"
                  tone="text-emerald-700"
                  onClick={() => selectSection("posts", "published")}
                />
                <CountCard
                  label="已拒绝 / 已下架"
                  value={overview.counts.rejected + overview.counts.removed}
                  hint={`拒绝 ${overview.counts.rejected} · 下架 ${overview.counts.removed}`}
                  tone="text-rose-700"
                  onClick={() => selectSection("posts", "flagged")}
                />
                <CountCard
                  label="待处理举报"
                  value={overview.counts.openReports}
                  hint={`已结案 ${overview.resolvedReports.length} 条`}
                  tone="text-rose-600"
                  onClick={() => selectSection("reports")}
                />
                <CountCard
                  label="待处理申诉"
                  value={overview.counts.openAppeals}
                  hint={`已裁决 ${overview.resolvedAppeals.length} 条`}
                  tone="text-indigo-700"
                  onClick={() => selectSection("appeals")}
                />
                <CountCard
                  label="审核审计日志"
                  value={overview.counts.actions}
                  hint="最近 100 条可追溯记录"
                  tone="text-[#181698]"
                  onClick={() => selectSection("logs")}
                />
                {isSuperAdmin && (
                  <CountCard
                    label="后台授权账号"
                    value={accounts.length}
                    hint={`启用中 ${activeAccountCount} · 仅管理员可见`}
                    tone="text-[#578af4]"
                    onClick={() => selectSection("accounts")}
                  />
                )}
              </section>

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Pending Queue Preview */}
                <section className="glass-card rounded-[26px] p-5">
                  <div className="flex items-center justify-between gap-2 border-b border-[#81bfe9]/18 pb-3">
                    <h2 className="text-sm font-bold text-[#181698]">待处理内容与工单</h2>
                    <button
                      type="button"
                      onClick={() => selectSection("pending")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#578af4] hover:underline"
                    >
                      去审核
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {overview.pendingPosts.length === 0 ? (
                      <EmptyState text="当前没有待审核帖子。" />
                    ) : (
                      overview.pendingPosts.slice(0, 3).map((post) => (
                        <div key={post.id} className="rounded-2xl border border-[#81bfe9]/20 bg-white/80 p-3.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-bold text-[#181698]">{post.title}</p>
                            <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                              待审核
                            </span>
                          </div>
                          <p className="mt-1 text-[#667694]">
                            作者：{post.author.nickname} · {formatDateTime(post.createdAt)}
                          </p>
                        </div>
                      ))
                    )}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => selectSection("reports")}
                        className="flex items-center justify-between rounded-xl border border-[#81bfe9]/24 bg-white/75 px-3 py-2.5 text-xs font-semibold text-[#181698] hover:bg-white"
                      >
                        <span>待核查举报</span>
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{overview.counts.openReports}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => selectSection("appeals")}
                        className="flex items-center justify-between rounded-xl border border-[#81bfe9]/24 bg-white/75 px-3 py-2.5 text-xs font-semibold text-[#181698] hover:bg-white"
                      >
                        <span>待裁决申诉</span>
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">{overview.counts.openAppeals}</span>
                      </button>
                    </div>
                  </div>
                </section>

                {/* Recent Audit Logs Preview */}
                <section className="glass-card rounded-[26px] p-5">
                  <div className="flex items-center justify-between gap-2 border-b border-[#81bfe9]/18 pb-3">
                    <h2 className="text-sm font-bold text-[#181698]">最近审核动态</h2>
                    <button
                      type="button"
                      onClick={() => selectSection("logs")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#578af4] hover:underline"
                    >
                      查看全部日志
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {overview.recentActions.length === 0 ? (
                      <EmptyState text="暂无审核审计动态。" />
                    ) : (
                      overview.recentActions.slice(0, 5).map((act) => (
                        <div key={act.id} className="rounded-2xl border border-[#81bfe9]/18 bg-white/80 px-3.5 py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#181698]">
                              [{act.targetType}] {act.action}
                            </span>
                            <span className="text-[#8f9bb2]">{formatDateTime(act.createdAt)}</span>
                          </div>
                          <p className="mt-1 truncate text-slate-600">
                            {act.fromStatus ?? "-"} → {act.toStatus ?? "-"} · 操作人：{act.moderatorUid} · {act.reason}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* Pending Content Moderation */}
          {activeTab === "pending" && (
            <section className="glass-card rounded-[26px] p-5 sm:p-6">
              <div className="flex flex-col gap-3 border-b border-[#81bfe9]/18 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-bold text-[#181698]">
                  待审核队列（{filteredPending.length}）
                </p>
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索帖子标题、正文、作者或 ID..."
                  className="w-full rounded-xl border border-[#81bfe9]/28 bg-white px-3 py-2 text-xs text-slate-800 sm:w-72"
                />
              </div>

              <div className="mt-5 space-y-4">
                {filteredPending.length === 0 ? (
                  <EmptyState text="当前没有待审核的帖子。" />
                ) : (
                  filteredPending.map((post) => (
                    <PostModerationCard
                      key={post.id}
                      post={post}
                      reasonValue={reasonInputs[post.id] ?? ""}
                      onReasonChange={(val) => setReasonInputs({ ...reasonInputs, [post.id]: val })}
                      busy={busyId === post.id}
                      actions={
                        <>
                          <button
                            type="button"
                            disabled={busyId === post.id}
                            onClick={() => void handleReviewPost(post.id, "approve")}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            审核通过并公开
                          </button>
                          <button
                            type="button"
                            disabled={busyId === post.id}
                            onClick={() => void handleReviewPost(post.id, "reject")}
                            className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            审核拒绝
                          </button>
                        </>
                      }
                    />
                  ))
                )}
              </div>
            </section>
          )}

          {/* Post Management */}
          {activeTab === "posts" && (
            <section className="glass-card rounded-[26px] p-5 sm:p-6">
              <div className="flex flex-col gap-3 border-b border-[#81bfe9]/18 pb-4 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap gap-2">
                  <SubFilterButton
                    active={postFilter === "published"}
                    onClick={() => setPostFilter("published")}
                    label={`已发布 (${overview?.counts.published ?? 0})`}
                  />
                  <SubFilterButton
                    active={postFilter === "rejected"}
                    onClick={() => setPostFilter("rejected")}
                    label={`已拒绝 (${overview?.counts.rejected ?? 0})`}
                  />
                  <SubFilterButton
                    active={postFilter === "removed"}
                    onClick={() => setPostFilter("removed")}
                    label={`已下架 (${overview?.counts.removed ?? 0})`}
                  />
                  <SubFilterButton
                    active={postFilter === "flagged"}
                    onClick={() => setPostFilter("flagged")}
                    label={`全部拒绝/下架 (${(overview?.counts.rejected ?? 0) + (overview?.counts.removed ?? 0)})`}
                  />
                </div>
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索帖子标题、正文、作者或 ID..."
                  className="w-full rounded-xl border border-[#81bfe9]/28 bg-white px-3 py-2 text-xs text-slate-800 md:w-64"
                />
              </div>

              <div className="mt-5 space-y-4">
                {currentManagedPosts.length === 0 ? (
                  <EmptyState text="当前筛选条件下暂无帖子记录。" />
                ) : (
                  currentManagedPosts.map((post) => (
                    <PostModerationCard
                      key={post.id}
                      post={post}
                      reasonValue={reasonInputs[post.id] ?? ""}
                      onReasonChange={(val) => setReasonInputs({ ...reasonInputs, [post.id]: val })}
                      busy={busyId === post.id}
                      actions={
                        post.status === "published" ? (
                          <button
                            type="button"
                            disabled={busyId === post.id}
                            onClick={() => void handleReviewPost(post.id, "remove")}
                            className="inline-flex items-center gap-1 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            违规下架
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === post.id}
                            onClick={() => void handleReviewPost(post.id, "restore")}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#181698] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#578af4] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            恢复公开
                          </button>
                        )
                      }
                    />
                  ))
                )}
              </div>
            </section>
          )}

          {/* Reports */}
          {activeTab === "reports" && (
            <section className="glass-card rounded-[26px] p-5 sm:p-6">
              <div className="space-y-6">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#181698]">
                    <Flag className="h-4 w-4 text-rose-600" />
                    待处理举报（{overview?.openReports.length ?? 0}）
                  </h2>
                  <div className="mt-3 space-y-3">
                    {(overview?.openReports ?? []).length === 0 ? (
                      <EmptyState text="当前没有待处理举报。" />
                    ) : (
                      overview!.openReports.map((r) => (
                        <div key={r.id} className="rounded-2xl border border-rose-200 bg-white/85 p-4 text-xs">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-bold text-[#181698]">
                              目标 [{r.targetType}] {r.targetId} · 原因：{r.reason}
                            </span>
                            <span className="text-[#8f9bb2]">{formatDateTime(r.createdAt)}</span>
                          </div>
                          {r.detail && <p className="mt-1.5 text-slate-600">补充说明：{r.detail}</p>}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input
                              value={reasonInputs[r.id] ?? ""}
                              onChange={(e) => setReasonInputs({ ...reasonInputs, [r.id]: e.target.value })}
                              placeholder="填写处理备注..."
                              className="min-w-56 flex-1 rounded-xl border border-slate-200 px-3 py-2"
                            />
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => void handleResolveReport(r.id, "remove_target")}
                              className="rounded-xl bg-rose-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
                            >
                              下架目标内容
                            </button>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => void handleResolveReport(r.id, "dismiss")}
                              className="rounded-xl bg-slate-100 px-3 py-2 font-semibold text-slate-700 disabled:opacity-50"
                            >
                              忽略举报
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {(overview?.resolvedReports ?? []).length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase text-[#667694]">已处理举报记录</h3>
                    <div className="mt-2 space-y-2">
                      {overview!.resolvedReports.slice(0, 20).map((r) => (
                        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/75 px-3 py-2 text-xs">
                          <span>
                            [{r.targetType}] {r.targetId} · {r.reason} → <strong>{r.status}</strong> ({r.resolutionNote})
                          </span>
                          <span className="text-[#8f9bb2]">{formatDateTime(r.resolvedAt)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Appeals */}
          {activeTab === "appeals" && (
            <section className="glass-card rounded-[26px] p-5 sm:p-6">
              <div className="space-y-6">
                <div>
                  <h2 className="text-sm font-bold text-[#181698]">待处理作者申诉（{overview?.openAppeals.length ?? 0}）</h2>
                  <div className="mt-3 space-y-3">
                    {(overview?.openAppeals ?? []).length === 0 ? (
                      <EmptyState text="当前没有待处理申诉。" />
                    ) : (
                      overview!.openAppeals.map((a) => (
                        <div key={a.id} className="rounded-2xl border border-indigo-200 bg-white/85 p-4 text-xs">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-bold text-[#181698]">帖子 ID：{a.postId}</span>
                            <span className="text-[#8f9bb2]">{formatDateTime(a.createdAt)}</span>
                          </div>
                          <p className="mt-1.5 text-slate-700">申诉理由：{a.reason}</p>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input
                              value={reasonInputs[a.id] ?? ""}
                              onChange={(e) => setReasonInputs({ ...reasonInputs, [a.id]: e.target.value })}
                              placeholder="填写申诉裁决说明..."
                              className="min-w-56 flex-1 rounded-xl border border-slate-200 px-3 py-2"
                            />
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => void handleResolveAppeal(a.id, "approve")}
                              className="rounded-xl bg-emerald-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
                            >
                              通过并恢复公开
                            </button>
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => void handleResolveAppeal(a.id, "reject")}
                              className="rounded-xl bg-rose-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
                            >
                              驳回申诉
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {(overview?.resolvedAppeals ?? []).length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase text-[#667694]">已处理申诉记录</h3>
                    <div className="mt-2 space-y-2">
                      {overview!.resolvedAppeals.slice(0, 20).map((a) => (
                        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/75 px-3 py-2 text-xs">
                          <span>
                            帖子 {a.postId} → <strong>{a.status}</strong> ({a.resolutionNote})
                          </span>
                          <span className="text-[#8f9bb2]">{formatDateTime(a.resolvedAt)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Audit Logs */}
          {activeTab === "logs" && (
            <section className="glass-card rounded-[26px] p-5 sm:p-6">
              <div className="flex flex-col gap-3 border-b border-[#81bfe9]/18 pb-4 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <SubFilterButton active={logTargetFilter === "all"} onClick={() => setLogTargetFilter("all")} label="全部类型" />
                  <SubFilterButton active={logTargetFilter === "post"} onClick={() => setLogTargetFilter("post")} label="帖子审核" />
                  <SubFilterButton active={logTargetFilter === "report"} onClick={() => setLogTargetFilter("report")} label="举报处置" />
                  <SubFilterButton active={logTargetFilter === "appeal"} onClick={() => setLogTargetFilter("appeal")} label="申诉裁决" />
                </div>
                <input
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  placeholder="筛选目标 ID、操作人或理由..."
                  className="w-full rounded-xl border border-[#81bfe9]/28 bg-white px-3 py-2 text-xs text-slate-800 md:w-64"
                />
              </div>

              <div className="mt-5 space-y-2">
                <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-[#181698]">
                  <ClipboardList className="h-4 w-4 text-[#578af4]" />
                  审核与治理审计日志（匹配 {filteredActions.length} 条）
                </h2>
                {filteredActions.length === 0 ? (
                  <EmptyState text="暂无符合条件的审核操作日志。" />
                ) : (
                  filteredActions.map((act) => (
                    <div
                      key={act.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#81bfe9]/18 bg-white/80 px-4 py-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-[#181698]">
                          [{act.targetType}] {act.action}
                        </span>{" "}
                        <span className="text-slate-600">
                          ({act.fromStatus ?? "-"} → {act.toStatus ?? "-"}) · 目标 {act.targetId}
                        </span>
                        <p className="mt-1 text-slate-600">
                          操作人：{act.moderatorUid} · 理由：{act.reason}
                        </p>
                      </div>
                      <span className="text-[#8f9bb2]">{formatDateTime(act.createdAt)}</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {/* Admin Operations Analytics (Admin Only + 403 Guard for Moderator) */}
          {activeTab === "analytics" && (
            isSuperAdmin ? (
              <div className="space-y-5">
                <section className="glass-card-strong rounded-[26px] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="flex items-center gap-2 text-base font-bold text-[#181698]">
                        <BarChart3 className="h-4 w-4 text-[#578af4]" />
                        全站运营看板（实时聚合 · 仅超级管理员）
                      </h2>
                      <p className="mt-0.5 text-xs text-[#667694]">
                        时间窗内所有趋势分桶之和与下方汇总严格对账；未接入的跨模块统计明确标记为不可用。
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap gap-1">
                        {ANALYTICS_RANGES.map((r) => (
                          <button
                            key={r.key}
                            type="button"
                            onClick={() => setAnalyticsRange(r.key)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                              analyticsRange === r.key
                                ? "bg-[#181698] text-white"
                                : "border border-[#81bfe9]/30 bg-white/80 text-[#667694] hover:text-[#181698]"
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={analyticsLoading}
                        onClick={() => void loadAnalytics(analyticsRange)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${analyticsLoading ? "animate-spin" : ""}`} />
                        刷新看板
                      </button>
                    </div>
                  </div>

                  {analyticsError && (
                    <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                      {analyticsError}
                    </div>
                  )}

                  {analyticsLoading && !analytics ? (
                    <div className="mt-4 h-44 animate-pulse rounded-2xl bg-[#eef6ff]/60" />
                  ) : analytics ? (
                    <>
                      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-2xl border border-[#81bfe9]/24 bg-[#eef6ff]/70 p-4">
                          <p className="text-xs font-semibold text-[#667694]">站内注册用户 / 窗口新增</p>
                          <p className="mt-1 text-2xl font-bold text-[#181698]">
                            {analytics.userSummary.totalUsers}
                            <span className="ml-2 text-xs font-semibold text-[#578af4]">
                              +{analytics.userSummary.newUsersInRange} ({analytics.rangeLabel})
                            </span>
                          </p>
                          <p className="mt-1 text-[11px] text-[#667694]">
                            窗口内站内行为去重用户：{analytics.userSummary.activeIntraSiteUsersInRange} 人
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[#81bfe9]/24 bg-[#eef6ff]/70 p-4">
                          <p className="text-xs font-semibold text-[#667694]">站内作品（非删除）/ AI 标记</p>
                          <p className="mt-1 text-2xl font-bold text-[#181698]">
                            {analytics.postSummary.totalNonDeleted}
                            <span className="ml-2 text-xs font-semibold text-[#578af4]">
                              +{analytics.postSummary.newPostsInRange} ({analytics.rangeLabel})
                            </span>
                          </p>
                          <p className="mt-1 text-[11px] text-[#667694]">
                            公开 {analytics.postSummary.publishedTotal} · 待审 {analytics.postSummary.pendingReview} · AI{" "}
                            {analytics.postSummary.aiGeneratedTotal}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[#81bfe9]/24 bg-[#eef6ff]/70 p-4">
                          <p className="text-xs font-semibold text-[#667694]">窗口期互动总量</p>
                          <p className="mt-1 text-2xl font-bold text-[#181698]">
                            {analytics.engagementSummary.inRange.views +
                              analytics.engagementSummary.inRange.likes +
                              analytics.engagementSummary.inRange.comments +
                              analytics.engagementSummary.inRange.favorites +
                              analytics.engagementSummary.inRange.recreations}
                          </p>
                          <p className="mt-1 text-[11px] text-[#667694]">
                            浏览 {analytics.engagementSummary.inRange.views} · 赞{" "}
                            {analytics.engagementSummary.inRange.likes} · 评{" "}
                            {analytics.engagementSummary.inRange.comments} · 藏{" "}
                            {analytics.engagementSummary.inRange.favorites} · 复刻{" "}
                            {analytics.engagementSummary.inRange.recreations}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[#81bfe9]/24 bg-[#eef6ff]/70 p-4">
                          <p className="text-xs font-semibold text-[#667694]">治理与风控工作量</p>
                          <p className="mt-1 text-2xl font-bold text-[#181698]">
                            {analytics.governanceSummary.moderationActionsInRange}
                            <span className="ml-1.5 text-xs font-medium text-[#667694]">次操作</span>
                          </p>
                          <p className="mt-1 text-[11px] text-[#667694]">
                            待审 {analytics.governanceSummary.pendingPosts} · 待处理举报{" "}
                            {analytics.governanceSummary.openReports} · 待处理申诉{" "}
                            {analytics.governanceSummary.openAppeals}
                          </p>
                        </div>
                      </div>

                      {/* Trend Visualization */}
                      <div className="mt-5 rounded-2xl border border-[#81bfe9]/24 bg-white/85 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-bold text-[#181698]">
                              运营趋势（{analytics.rangeLabel}）
                            </h3>
                            <p className="text-[11px] text-[#8f9bb2]">
                              展示真实数据库记录时间分布，无模拟补零或跨模块伪造值
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {ADMIN_TREND_METRICS.map((m) => (
                              <button
                                key={m.key}
                                type="button"
                                onClick={() => setAnalyticsTrendMetric(m.key)}
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                  analyticsTrendMetric === m.key
                                    ? "bg-[#578af4] text-white"
                                    : "bg-[#eef6ff] text-[#667694] hover:text-[#181698]"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {(() => {
                          const points = analytics.trend;
                          const maxVal = Math.max(1, ...points.map((pt) => pt[analyticsTrendMetric]));
                          return (
                            <div className="mt-4">
                              <div className="flex h-32 items-end gap-1 overflow-x-auto pb-1">
                                {points.map((pt) => {
                                  const val = pt[analyticsTrendMetric];
                                  const pct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 3;
                                  return (
                                    <div
                                      key={pt.date}
                                      title={`${pt.date}: ${val}`}
                                      className="group flex h-full min-w-[10px] flex-1 flex-col items-center justify-end gap-1"
                                    >
                                      <span className="text-[9px] font-semibold text-[#578af4] opacity-0 transition group-hover:opacity-100">
                                        {val}
                                      </span>
                                      <div className="flex w-full flex-1 items-end">
                                        <div
                                          style={{ height: `${pct}%` }}
                                          className={`w-full rounded-t-md transition ${
                                            val > 0 ? "bg-[#578af4] group-hover:bg-[#181698]" : "bg-[#81bfe9]/25"
                                          }`}
                                        />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              {points.length > 0 && (
                                <div className="mt-1 flex justify-between text-[10px] text-[#8f9bb2]">
                                  <span>{points[0].date}</span>
                                  <span>累计全时段：赞 {analytics.engagementSummary.allTime.likes} / 藏 {analytics.engagementSummary.allTime.favorites} / 关注 {analytics.engagementSummary.allTime.follows}</span>
                                  <span>{points[points.length - 1].date}</span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Data Sources & Role/Action Breakdown */}
                      <div className="mt-5 grid gap-4 lg:grid-cols-2">
                        <div className="rounded-2xl border border-[#81bfe9]/24 bg-white/85 p-4">
                          <h3 className="text-xs font-bold text-[#181698]">账号角色分布与数据源口径</h3>
                          <div className="mt-2 flex flex-wrap gap-2 text-xs">
                            <span className="rounded-full bg-[#eef6ff] px-3 py-1 font-semibold text-[#181698]">
                              普通用户：{analytics.userSummary.roleDistribution.user}
                            </span>
                            <span className="rounded-full bg-[#eef6ff] px-3 py-1 font-semibold text-[#578af4]">
                              审核员：{analytics.userSummary.roleDistribution.moderator}
                            </span>
                            <span className="rounded-full bg-[#181698] px-3 py-1 font-semibold text-white">
                              超级管理员：{analytics.userSummary.roleDistribution.admin}
                            </span>
                          </div>
                          <ul className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-[#667694]">
                            {Object.entries(analytics.dataSources).map(([key, desc]) => (
                              <li key={key}>
                                <strong className="text-[#181698]">{key}：</strong>
                                {desc}
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/75 p-4">
                          <h3 className="text-xs font-bold text-amber-900">
                            跨模块与外部数据接入状态（显式不可用）
                          </h3>
                          <ul className="mt-2 space-y-2">
                            {analytics.unavailableModules.map((mod) => (
                              <li key={mod.key} className="rounded-xl bg-white/85 px-3 py-2 text-[11px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#181698]">
                                    {mod.label}（{mod.ownerMember}）
                                  </span>
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                    不可用 / 未接入
                                  </span>
                                </div>
                                <p className="mt-1 text-[#667694]">{mod.reason}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </>
                  ) : null}
                </section>
              </div>
            ) : (
              <section className="glass-card-strong rounded-[26px] p-8 text-center">
                <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
                <h2 className="mt-3 text-lg font-bold text-[#181698]">无权访问运营看板（403）</h2>
                <p className="mt-2 text-xs leading-6 text-[#667694]">
                  当前账号角色为「内容审核员（moderator）」，运营看板仅对超级管理员（admin）开放；服务端 /api/admin/analytics 同样强制拦截。
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectSection("overview")}
                    className="rounded-xl bg-[#181698] px-4 py-2 text-xs font-semibold text-white hover:bg-[#578af4]"
                  >
                    返回工作台概览
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSection("pending")}
                    className="rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-xs font-semibold text-[#181698]"
                  >
                    前往内容审核
                  </button>
                </div>
              </section>
            )
          )}

          {/* Admin Accounts Management (Admin Only + 403 Guard for Moderator) */}
          {activeTab === "accounts" && (
            isSuperAdmin ? (
              <section className="glass-card rounded-[26px] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#181698]">
                    <Users className="h-4 w-4 text-[#578af4]" />
                    管理员 / 审核员账号列表（{accounts.length}）
                  </h2>
                  <span className="rounded-full bg-[#eef6ff] px-3 py-1 text-xs font-semibold text-[#578af4]">
                    仅超级管理员可见
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#667694]">
                  新建后台账号或重置密码请通过受信任的服务端命令{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[#181698]">npm run admin:create</code>
                  ，不开放公开注册。
                </p>

                <div className="mt-4 space-y-2.5">
                  {accounts.length === 0 ? (
                    <EmptyState text="暂无管理员账号记录。" />
                  ) : (
                    accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/90 px-4 py-3 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#181698]">
                            {acc.username} ·{" "}
                            <span className="text-[#578af4]">
                              {acc.role === "admin" ? "超级管理员 (admin)" : "内容审核员 (moderator)"}
                            </span>
                            {acc.id === session?.adminAccountId && (
                              <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                当前登录
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#667694]">
                            状态：{acc.isActive ? "启用" : "已禁用"} · 最近登录：{formatDateTime(acc.lastLoginAt)} ·
                            失败次数：{acc.failedLoginAttempts}
                          </p>
                        </div>
                        {acc.id !== session?.adminAccountId && (
                          <button
                            type="button"
                            disabled={busyId === acc.id}
                            onClick={() => void handleToggleAccount(acc)}
                            className={`rounded-xl px-3.5 py-1.5 font-semibold disabled:opacity-50 ${
                              acc.isActive
                                ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            {acc.isActive ? "禁用账号" : "启用账号"}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : (
              <section className="glass-card-strong rounded-[26px] p-8 text-center">
                <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
                <h2 className="mt-3 text-lg font-bold text-[#181698]">无权访问账号管理（403）</h2>
                <p className="mt-2 text-xs leading-6 text-[#667694]">
                  当前账号角色为「内容审核员（moderator）」，无权访问管理员账号管理功能；服务端同样强制拦截此类请求。
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectSection("overview")}
                    className="rounded-xl bg-[#181698] px-4 py-2 text-xs font-semibold text-white hover:bg-[#578af4]"
                  >
                    返回工作台概览
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSection("pending")}
                    className="rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-xs font-semibold text-[#181698]"
                  >
                    前往内容审核
                  </button>
                </div>
              </section>
            )
          )}

          {/* Personal Admin Account Settings */}
          {activeTab === "profile" && session && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="glass-card rounded-[26px] p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-base font-bold text-[#181698]">
                  <UserCog className="h-4 w-4 text-[#578af4]" />
                  当前后台账号信息
                </h2>
                <dl className="mt-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-xl bg-white/80 px-3.5 py-2.5">
                    <dt className="text-[#667694]">用户名</dt>
                    <dd className="font-bold text-[#181698]">{session.username}</dd>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-white/80 px-3.5 py-2.5">
                    <dt className="text-[#667694]">显示昵称</dt>
                    <dd className="font-semibold text-[#181698]">{session.nickname}</dd>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-white/80 px-3.5 py-2.5">
                    <dt className="text-[#667694]">角色权限</dt>
                    <dd className="font-semibold text-[#578af4]">
                      {session.role === "admin"
                        ? "超级管理员（审核 + 治理 + 账号管理）"
                        : "内容审核员（内容审核 + 举报 + 申诉 + 日志）"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-white/80 px-3.5 py-2.5">
                    <dt className="text-[#667694]">最近登录时间</dt>
                    <dd className="font-medium text-slate-700">{formatDateTime(session.lastLoginAt)}</dd>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-white/80 px-3.5 py-2.5">
                    <dt className="text-[#667694]">会话机制</dt>
                    <dd className="font-medium text-slate-700">独立 HttpOnly Cookie (cs_admin_session)</dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-2 border-t border-[#81bfe9]/18 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出管理后台
                  </button>
                  <Link
                    href="/community"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/28 bg-white px-4 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
                  >
                    返回公开社区
                  </Link>
                </div>
              </section>

              <form onSubmit={handlePasswordSubmit} className="glass-card rounded-[26px] p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-base font-bold text-[#181698]">
                  <KeyRound className="h-4 w-4 text-[#578af4]" />
                  修改当前管理员密码
                </h2>
                <p className="mt-1 text-xs text-[#667694]">
                  至少 8 位且同时包含字母与数字；修改后自动轮换会话 Cookie，旧会话立即失效。
                </p>
                <div className="mt-4 space-y-3">
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="当前密码"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="新密码（8–128 位，含字母与数字）"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="确认新密码"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={pwPending}
                    className="rounded-xl bg-[#181698] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#578af4] disabled:opacity-60"
                  >
                    {pwPending ? "更新中..." : "更新密码"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
      <FooterGradient />
    </main>
  );
}

function AdminSidebarNavList({
  items,
  activeTab,
  onSelect,
}: {
  items: NavItemConfig[];
  activeTab: AdminSection;
  onSelect: (tab: AdminSection) => void;
}) {
  const groups: Array<{ key: NavItemConfig["group"]; label: string }> = [
    { key: "overview", label: "概览" },
    { key: "governance", label: "内容治理" },
    { key: "system", label: "系统与账号" },
  ];

  return (
    <nav className="space-y-4" aria-label="管理后台导航">
      {groups.map((group) => {
        const groupItems = items.filter((item) => item.group === group.key);
        if (groupItems.length === 0) return null;
        return (
          <div key={group.key}>
            <p className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-[#8f9bb2]">
              {group.label}
            </p>
            <div className="space-y-1">
              {groupItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                      active
                        ? "bg-[#181698] text-white shadow-sm"
                        : "text-[#181698] hover:bg-white/80"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === "number" && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          active ? "bg-white/20 text-white" : "bg-[#eef6ff] text-[#578af4]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function CountCard({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="glass-card rounded-2xl p-4 text-left transition hover:bg-white"
    >
      <p className="text-xs font-semibold text-[#667694]">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
      <p className="mt-1 truncate text-[11px] text-[#8f9bb2]">{hint}</p>
    </button>
  );
}

function SubFilterButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
        active ? "bg-[#181698] text-white" : "bg-white/75 text-[#667694] hover:bg-white hover:text-[#181698]"
      }`}
    >
      {label}
    </button>
  );
}

function PostModerationCard({
  post,
  reasonValue,
  onReasonChange,
  busy,
  actions,
}: {
  post: PublicPostDTO;
  reasonValue: string;
  onReasonChange: (v: string) => void;
  busy: boolean;
  actions: ReactNode;
}) {
  const statusMeta = POST_STATUS_META[post.status];
  return (
    <div className="rounded-2xl border border-[#81bfe9]/24 bg-white/85 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-[#181698]">{post.title}</h3>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta?.tone ?? "bg-slate-100"}`}>
              {statusMeta?.label ?? post.status}
            </span>
            {post.isAiGenerated && (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                {post.aiLabel || "AI 生成"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#667694]">
            作者：{post.author.nickname} ({post.author.uid}) · 来源：{post.sourceType} · 适配季型：
            {post.adaptedSeasons.length > 0 ? post.adaptedSeasons.map(formatSeasonLabel).join("/") : "未标注"} · 创建于{" "}
            {formatDateTime(post.createdAt)}
          </p>
        </div>
        <Link
          href={`/community/posts/${post.id}?adminPreview=1`}
          className="text-xs font-semibold text-[#578af4] hover:underline"
        >
          查看详情页
        </Link>
      </div>

      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{post.content}</p>

      {post.media.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {post.media.map((m, idx) => (
            <CommunityMediaImage
              key={`${m.url}-${idx}`}
              src={m.url}
              alt={m.alt}
              adminPreview
              className="h-20 w-20 rounded-xl object-cover ring-1 ring-slate-200"
            />
          ))}
        </div>
      )}

      {post.reviewNote && (
        <p className="mt-2 text-xs text-rose-600">最近审核备注：{post.reviewNote}</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <input
          value={reasonValue}
          onChange={(e) => onReasonChange(e.target.value)}
          disabled={busy}
          placeholder="填写审核/拒绝/下架原因（拒绝或下架建议明确写明原因）"
          className="min-w-60 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
        />
        {actions}
      </div>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="rounded-2xl bg-white/60 py-8 text-center text-sm text-[#8f9bb2]">{text}</div>;
}
