"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Lock, ShieldCheck, User } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { AdminApiError, adminLogin, fetchAdminSessionStatus, isValidAdminSession } from "@/lib/client/admin";
import { clearAdminSessionState, setAdminSessionVerified } from "@/lib/client/admin-session-store";

function sanitizeAdminNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw === "/admin/login" || raw.startsWith("/admin/login?")) {
    return "/admin";
  }
  return raw;
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deniedNotice, setDeniedNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const safeNext = sanitizeAdminNextPath(params.get("next"));
    if (params.get("denied") === "1") {
      setDeniedNotice("普通用户会话无权访问管理后台，请使用管理员或审核员账号登录。");
    }

    void fetchAdminSessionStatus()
      .then((res) => {
        if (!active) return;
        if (res.authenticated && isValidAdminSession(res.admin)) {
          setAdminSessionVerified(res.admin, { broadcastCrossTab: false });
          router.replace(safeNext);
          router.refresh();
        } else {
          clearAdminSessionState({ broadcastCrossTab: false });
          setCheckingSession(false);
        }
      })
      .catch(() => {
        if (active) {
          clearAdminSessionState({ broadcastCrossTab: false });
          setCheckingSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("请输入管理员用户名和密码。");
      return;
    }

    setSubmitting(true);
    try {
      await adminLogin(trimmedUser, password);
      const params = new URLSearchParams(window.location.search);
      const safeNext = sanitizeAdminNextPath(params.get("next"));
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      if (err instanceof AdminApiError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "登录失败，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="home-dashboard-shell flex min-h-screen flex-col text-[#181698]">
      <header className="border-b border-[#81bfe9]/18 bg-white/55 backdrop-blur-[20px]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="text-xl font-bold text-[#181698]">
            ColorSense · 管理后台
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/community"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/28 bg-white/70 px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              返回社区
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-[#81bfe9]/28 bg-white/70 px-3 py-1.5 text-xs font-semibold text-[#667694] hover:text-[#181698]"
            >
              返回普通用户登录
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="glass-card-strong rounded-[28px] p-6 sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#81bfe9]/30 bg-white/70 px-3 py-1 text-xs font-semibold text-[#578af4]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin & Moderator Authentication
          </div>
          <h1 className="mt-4 text-2xl font-bold text-[#181698] sm:text-3xl">社区管理后台登录</h1>
          <p className="mt-2 text-sm leading-6 text-[#667694]">
            使用服务端授权的管理员 / 审核员用户名与密码登录，不要求邮箱或手机号，不开放公开注册。
          </p>

          {deniedNotice && (
            <div
              role="status"
              className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium leading-5 text-amber-800"
            >
              {deniedNotice}
            </div>
          )}

          {checkingSession ? (
            <div className="mt-6 rounded-2xl border border-[#81bfe9]/24 bg-white/70 px-4 py-6 text-center text-sm text-[#667694]">
              正在检查管理员会话状态...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {error && (
                <p
                  role="alert"
                  className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"
                >
                  {error}
                </p>
              )}

              <div>
                <label htmlFor="admin-username" className="mb-1.5 block text-sm font-semibold text-[#181698]">
                  管理员用户名
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8f9bb2]" />
                  <input
                    id="admin-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="例如：csadmin"
                    className="w-full rounded-2xl border border-[#81bfe9]/32 bg-white/85 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-[#578af4] focus:ring-4 focus:ring-[#81bfe9]/20"
                    disabled={submitting}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-password" className="mb-1.5 block text-sm font-semibold text-[#181698]">
                  密码
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8f9bb2]" />
                  <input
                    id="admin-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入管理员密码"
                    className="w-full rounded-2xl border border-[#81bfe9]/32 bg-white/85 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-[#578af4] focus:ring-4 focus:ring-[#81bfe9]/20"
                    disabled={submitting}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#181698] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_14px_28px_rgba(24,22,152,0.2)] transition hover:bg-[#578af4] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {submitting ? "正在校验..." : "登录管理后台"}
              </button>
            </form>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#81bfe9]/20 pt-4 text-xs">
            <span className="text-[#667694]">需要登录普通社区账号？</span>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white/80 px-3 py-1.5 font-semibold text-[#181698] transition hover:bg-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              返回普通用户登录
            </Link>
          </div>

          <div className="mt-4 rounded-2xl border border-[#81bfe9]/20 bg-white/60 p-4 text-xs leading-6 text-[#667694]">
            安全提示：连续输错密码 5 次将触发 15 分钟临时锁定；管理员账号仅可通过服务端 CLI 脚本（
            <code className="rounded bg-white px-1 py-0.5 text-[#181698]">npm run admin:create</code>
            ）创建，普通用户无法通过注册或接口提权进入后台。
          </div>
        </div>
      </section>
      <FooterGradient />
    </main>
  );
}
