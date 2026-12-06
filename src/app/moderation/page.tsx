"use client";

import Link from "next/link";
import { ArrowLeft, CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";
import { POST_STATUS_META, formatDateTime } from "@/components/community/SeasonLabels";
import {
  adminResolveAppeal,
  adminResolveReport,
  adminReviewPost,
  fetchAdminModerationOverview,
} from "@/lib/client/admin";
import { useAdminSession } from "@/lib/client/useAdminSession";
import {
  fetchModerationQueue,
  resolveAppealByModerator,
  resolveReportByModerator,
  reviewPostByModerator,
} from "@/lib/client/member-c";
import type { AppealRecord, ModerationActionRecord, PublicPostDTO, ReportRecord } from "@/lib/member-c/types";
import { useAuth } from "@/lib/useAuth";

export default function ModerationWorkbenchPage() {
  return <ModerationContent />;
}

function ModerationContent() {
  const { isAuthenticated } = useAuth();
  const { adminSession, loading: adminLoading } = useAdminSession();
  const [pendingPosts, setPendingPosts] = useState<PublicPostDTO[]>([]);
  const [flaggedPosts, setFlaggedPosts] = useState<PublicPostDTO[]>([]);
  const [openReports, setOpenReports] = useState<ReportRecord[]>([]);
  const [openAppeals, setOpenAppeals] = useState<AppealRecord[]>([]);
  const [recentActions, setRecentActions] = useState<ModerationActionRecord[]>([]);
  const [reasonInput, setReasonInput] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadQueue = useCallback(async () => {
    if (adminLoading) {
      return;
    }
    setLoading(true);
    setError("");
    setForbidden(false);
    try {
      const res = adminSession
        ? await fetchAdminModerationOverview()
        : isAuthenticated
          ? await fetchModerationQueue()
          : await fetchAdminModerationOverview();
      setPendingPosts(res.pendingPosts);
      setFlaggedPosts(res.flaggedPosts);
      setOpenReports(res.openReports);
      setOpenAppeals(res.openAppeals);
      setRecentActions(res.recentActions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "加载审核队列失败";
      if (msg.includes("审核员") || msg.includes("MODERATOR_REQUIRED") || msg.includes("403") || msg.includes("登录")) {
        setForbidden(true);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [adminLoading, adminSession, isAuthenticated]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function handleReviewPost(postId: string, decision: "approve" | "reject" | "remove" | "restore") {
    const reason = (reasonInput[postId] ?? "").trim() || (decision === "approve" ? "内容合规，准予公开" : "违反社区规范");
    setNotice("");
    try {
      if (adminSession) {
        await adminReviewPost(postId, decision, reason);
      } else {
        await reviewPostByModerator(postId, decision, reason);
      }
      setNotice(`已对帖子执行「${decision}」并记录审核审计日志。`);
      await loadQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "审核操作失败");
    }
  }

  async function handleResolveReport(reportId: string, decision: "dismiss" | "remove_target") {
    const note = (reasonInput[reportId] ?? "").trim() || (decision === "dismiss" ? "经核查未违规" : "确认违规并下架目标内容");
    setNotice("");
    try {
      if (adminSession) {
        await adminResolveReport(reportId, decision, note);
      } else {
        await resolveReportByModerator(reportId, decision, note);
      }
      setNotice("举报工单已处理并留存审计记录。");
      await loadQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "处理举报失败");
    }
  }

  async function handleResolveAppeal(appealId: string, decision: "approve" | "reject") {
    const note = (reasonInput[appealId] ?? "").trim() || (decision === "approve" ? "申诉通过，恢复公开" : "维持原处置决定");
    setNotice("");
    try {
      if (adminSession) {
        await adminResolveAppeal(appealId, decision, note);
      } else {
        await resolveAppealByModerator(appealId, decision, note);
      }
      setNotice("申诉工单已处理。");
      await loadQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "处理申诉失败");
    }
  }

  return (
    <main className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 pt-6 sm:px-6 lg:pt-10">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/community"
            className="inline-flex items-center gap-2 rounded-2xl border border-[#81bfe9]/28 bg-white/70 px-4 py-2 text-sm font-semibold text-[#181698]"
          >
            <ArrowLeft className="h-4 w-4" />
            返回社区
          </Link>
        </div>

        {loading ? (
          <div className="glass-card h-64 animate-pulse rounded-[28px]" />
        ) : forbidden ? (
          <section className="glass-card-strong rounded-[28px] p-8 text-center">
            <ShieldAlert className="mx-auto h-12 w-12 text-rose-600" />
            <h1 className="mt-4 text-2xl font-bold text-[#181698]">无审核权限（403）</h1>
            <p className="mt-2 text-sm text-[#667694]">
              内容审核工作台仅限服务端授权的独立管理员 / 审核员账号访问，普通用户无法通过前端路径或接口参数自助升级权限。
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <Link
                href="/admin/login?next=/admin"
                className="rounded-2xl bg-[#181698] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#578af4]"
              >
                前往管理员独立登录
              </Link>
            </div>
          </section>
        ) : error ? (
          <div className="glass-card rounded-[28px] p-8 text-center text-rose-600">{error}</div>
        ) : (
          <>
            <section className="glass-card-strong rounded-[28px] p-6 sm:p-8">
              <h1 className="flex items-center gap-2 text-2xl font-bold text-[#181698]">
                <ShieldCheck className="h-6 w-6 text-[#578af4]" />
                独立内容审核与治理工作台
              </h1>
              <p className="mt-2 text-sm text-[#667694]">
                所有审核通过、驳回、下架、举报与申诉裁决均实时写入不可篡改审计日志，并同步影响复刻授权与公开检索。
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href="/admin"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#181698] px-4 py-2 text-xs font-semibold text-white hover:bg-[#578af4]"
                >
                  前往主管理后台 (/admin)
                </Link>
                <span className="text-xs text-[#667694]">
                  推荐使用全新集成管理后台处理审核、举报、申诉及管理员账号。
                </span>
              </div>
            </section>

            {notice && (
              <div className="rounded-2xl border border-[#81bfe9]/34 bg-white/90 px-4 py-3 text-sm font-medium text-[#181698]">
                {notice}
              </div>
            )}

            {/* Pending Posts */}
            <section className="glass-card rounded-[28px] p-6">
              <h2 className="text-lg font-bold text-[#181698]">待审核投稿（{pendingPosts.length}）</h2>
              <div className="mt-4 space-y-3">
                {pendingPosts.length === 0 ? (
                  <p className="text-sm text-[#8f9bb2]">当前没有待审核的投稿。</p>
                ) : (
                  pendingPosts.map((post) => (
                    <div key={post.id} className="rounded-2xl border border-amber-200 bg-white/80 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#181698]">{post.title}</p>
                          <p className="text-xs text-[#667694]">
                            作者：{post.author.nickname} · 来源：{post.sourceType} · {post.isAiGenerated ? "AI 标识已开启" : "普通内容"}
                          </p>
                        </div>
                        <Link href={`/community/posts/${post.id}?adminPreview=1`} className="text-xs font-semibold text-[#578af4] hover:underline">
                          查看完整详情
                        </Link>
                      </div>
                      <p className="mt-2 text-sm text-slate-700">{post.content}</p>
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
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          value={reasonInput[post.id] ?? ""}
                          onChange={(e) => setReasonInput({ ...reasonInput, [post.id]: e.target.value })}
                          placeholder="审核意见（如：合规通过 / 缺少授权说明）"
                          className="min-w-60 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReviewPost(post.id, "approve")}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          审核通过并公开
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewPost(post.id, "reject")}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          驳回
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Open Reports */}
            <section className="glass-card rounded-[28px] p-6">
              <h2 className="text-lg font-bold text-[#181698]">待处理举报（{openReports.length}）</h2>
              <div className="mt-4 space-y-3">
                {openReports.length === 0 ? (
                  <p className="text-sm text-[#8f9bb2]">当前没有待处理的举报工单。</p>
                ) : (
                  openReports.map((r) => (
                    <div key={r.id} className="rounded-2xl border border-rose-200 bg-white/80 p-4 text-xs">
                      <p className="font-bold text-[#181698]">
                        目标 [{r.targetType}] {r.targetId} · 原因：{r.reason}
                      </p>
                      {r.detail && <p className="mt-1 text-slate-600">补充说明：{r.detail}</p>}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          value={reasonInput[r.id] ?? ""}
                          onChange={(e) => setReasonInput({ ...reasonInput, [r.id]: e.target.value })}
                          placeholder="处置说明"
                          className="min-w-60 flex-1 rounded-xl border border-slate-200 px-3 py-1.5"
                        />
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(r.id, "remove_target")}
                          className="rounded-xl bg-rose-700 px-3 py-1.5 font-semibold text-white"
                        >
                          下架目标内容
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(r.id, "dismiss")}
                          className="rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700"
                        >
                          忽略举报
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Open Appeals */}
            <section className="glass-card rounded-[28px] p-6">
              <h2 className="text-lg font-bold text-[#181698]">待处理申诉（{openAppeals.length}）</h2>
              <div className="mt-4 space-y-3">
                {openAppeals.length === 0 ? (
                  <p className="text-sm text-[#8f9bb2]">当前没有待处理申诉。</p>
                ) : (
                  openAppeals.map((a) => (
                    <div key={a.id} className="rounded-2xl border border-indigo-200 bg-white/80 p-4 text-xs">
                      <p className="font-bold text-[#181698]">帖子 ID：{a.postId}</p>
                      <p className="mt-1 text-slate-700">申诉理由：{a.reason}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          value={reasonInput[a.id] ?? ""}
                          onChange={(e) => setReasonInput({ ...reasonInput, [a.id]: e.target.value })}
                          placeholder="申诉处理意见"
                          className="min-w-60 flex-1 rounded-xl border border-slate-200 px-3 py-1.5"
                        />
                        <button
                          type="button"
                          onClick={() => void handleResolveAppeal(a.id, "approve")}
                          className="rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                        >
                          通过并恢复公开
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveAppeal(a.id, "reject")}
                          className="rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white"
                        >
                          驳回申诉
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Flagged Posts & Audit Logs */}
            <section className="grid gap-6 md:grid-cols-2">
              <div className="glass-card rounded-[28px] p-6">
                <h2 className="text-base font-bold text-[#181698]">近期已处置/下架作品（{flaggedPosts.length}）</h2>
                <div className="mt-3 space-y-2 text-xs">
                  {flaggedPosts.map((p) => (
                    <div key={p.id} className="flex items-center justify-between rounded-xl bg-white/75 px-3 py-2">
                      <span>
                        {p.title} ({POST_STATUS_META[p.status]?.label ?? p.status})
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleReviewPost(p.id, "restore")}
                        className="font-semibold text-[#578af4] hover:underline"
                      >
                        恢复公开
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass-card rounded-[28px] p-6">
                <h2 className="text-base font-bold text-[#181698]">最近审核审计日志（{recentActions.length}）</h2>
                <div className="mt-3 space-y-2 text-xs">
                  {recentActions.map((act) => (
                    <div key={act.id} className="rounded-xl bg-white/75 px-3 py-2">
                      <p className="font-semibold text-[#181698]">
                        [{act.targetType}] {act.action} ({act.fromStatus ?? "-"} → {act.toStatus ?? "-"})
                      </p>
                      <p className="text-slate-600">原因：{act.reason} · {formatDateTime(act.createdAt)}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
      <FooterGradient />
    </main>
  );
}
