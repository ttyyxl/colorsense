"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  ChevronDown,
  FileUser,
  LayoutDashboard,
  LogOut,
  PenSquare,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { shouldShowNavbarAdminEntry } from "@/lib/client/admin-session-store";
import { useAdminSession } from "@/lib/client/useAdminSession";
import { fetchMe, fetchMyNotifications } from "@/lib/client/member-c";
import type { UserRole } from "@/lib/member-c/types";
import { useAuth } from "@/lib/useAuth";

const navItems = [
  { href: "/", label: "返回首页" },
  { href: "/community", label: "美学社区" },
  { href: "/create", label: "创作工作台" },
  { href: "/upload", label: "开始诊断" },
  { href: "/wardrobe", label: "我的衣橱" },
  { href: "/studio", label: "搭配创作" },
  { href: "/history", label: "历史记录" },
  { href: "/me", label: "个人中心" },
];

export function Navbar() {
  const router = useRouter();
  const menuRef = useRef<HTMLDivElement>(null);
  const { accountLabel, currentUser, isAuthenticated, loading: authLoading, logout: authLogout } = useAuth();
  const { adminSession, authenticated: adminAuthenticated, loading: adminLoading, status: adminStatus, canShowAdminNav } =
    useAdminSession();
  const showAdminNav =
    canShowAdminNav &&
    shouldShowNavbarAdminEntry({
      authLoading,
      isAuthenticated,
      adminState: {
        status: adminStatus,
        authenticated: adminAuthenticated,
        adminSession,
        loading: adminLoading,
      },
    });
  const [menuOpen, setMenuOpen] = useState(false);
  const [userRole, setUserRole] = useState<UserRole>("user");
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setUserRole("user");
      setUnreadCount(0);
      return;
    }

    let active = true;
    void fetchMe()
      .then((me) => {
        if (active) {
          setUserRole(me.role);
        }
      })
      .catch(() => undefined);

    void fetchMyNotifications()
      .then((res) => {
        if (active) {
          setUnreadCount(res.unreadCount);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  async function logout() {
    setMenuOpen(false);
    await authLogout();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="relative z-[100] overflow-visible border-b border-[#81bfe9]/14 bg-white/48 backdrop-blur-[20px]">
      <nav className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 overflow-visible px-3 sm:px-6">
        <Link href="/" className="inline-flex min-h-[40px] shrink-0 items-center text-lg font-bold text-[#181698] sm:text-xl">
          ColorSense
        </Link>
        <div className="hidden items-center gap-1.5 md:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-[#667694]/85 hover:bg-white/48 hover:text-[#181698]"
            >
              {item.label}
              {item.href === "/me" && isAuthenticated && unreadCount > 0 && (
                <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#578af4] px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Link>
          ))}
          {showAdminNav && adminSession && (
            <Link
              href="/admin"
              title={`${adminSession.role === "admin" ? "超级管理员" : "内容审核员"} · ${adminSession.username}`}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#578af4]/35 bg-[#eef6ff] px-3 py-2 text-sm font-semibold text-[#181698] shadow-sm transition hover:bg-[#dfefff]"
            >
              <ShieldCheck className="h-4 w-4 text-[#578af4]" aria-hidden="true" />
              管理后台
            </Link>
          )}
          {isAuthenticated ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((value) => !value)}
                className="flex max-w-56 items-center gap-2 rounded-xl border border-[#81bfe9]/22 bg-white/46 px-3 py-2 text-sm font-semibold text-[#181698] shadow-sm hover:bg-white/66"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                {currentUser?.photoURL ? (
                  // eslint-disable-next-line @next/next/next-icon, @next/next/no-img-element
                  <img src={currentUser.photoURL} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : (
                  <UserCircle className="h-5 w-5 text-[#578af4]" aria-hidden="true" />
                )}
                <span className="max-w-32 truncate">{accountLabel}</span>
                <ChevronDown className={`h-4 w-4 transition ${menuOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>

              {menuOpen && (
                <div role="menu" className="absolute right-0 z-[120] mt-3 w-64 overflow-hidden rounded-2xl border border-[#81bfe9]/24 bg-white shadow-xl">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="text-xs font-semibold text-slate-500">当前账户</p>
                    <p className="mt-1 truncate text-sm font-semibold text-slate-900">{accountLabel}</p>
                  </div>
                  <div className="p-2">
                    <AccountMenuLink href="/me" label="个人中心" icon={<LayoutDashboard className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    <AccountMenuLink href="/me/persona" label="创作人设与隐私" icon={<Sparkles className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    <AccountMenuLink href="/community/publish" label="发布社区作品" icon={<PenSquare className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    <AccountMenuLink href="/me?tab=notifications" label={`消息通知${unreadCount > 0 ? ` (${unreadCount})` : ""}`} icon={<Bell className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    <AccountMenuLink href="/profile/portrait" label="查看个人肖像档案" icon={<FileUser className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    {(userRole === "moderator" || userRole === "admin") && (
                      <AccountMenuLink href="/moderation" label="内容审核工作台" icon={<ShieldCheck className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                    )}
                    <AccountMenuLink href="/settings" label="设置" icon={<Settings className="h-4 w-4" />} onClick={() => setMenuOpen(false)} />
                  </div>
                  <div className="border-t border-slate-100 p-2">
                    <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold text-rose-600 hover:bg-rose-50">
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      退出登录
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Link href="/login" className="rounded-xl border border-[#81bfe9]/28 bg-white/38 px-4 py-2 text-sm font-semibold text-[#181698] shadow-sm hover:bg-white/66">
              登录/注册
            </Link>
          )}
        </div>
        <div className="flex items-center gap-1.5 md:hidden">
          {showAdminNav && adminSession && (
            <Link
              href="/admin"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-xl border border-[#578af4]/35 bg-[#eef6ff] px-2.5 text-xs font-semibold text-[#181698] shadow-sm"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#578af4]" aria-hidden="true" />
              管理后台
            </Link>
          )}
          <Link href="/studio" className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl border border-[#81bfe9]/28 bg-white/46 px-3 text-xs font-semibold text-[#181698] shadow-sm">
            搭配创作
          </Link>
          <Link href="/community" className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl border border-[#81bfe9]/28 bg-white/46 px-3 text-xs font-semibold text-[#181698] shadow-sm">
            社区
          </Link>
          <Link href={isAuthenticated ? "/me" : "/login"} className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl border border-[#81bfe9]/28 bg-white/46 px-3 text-xs font-semibold text-[#181698] shadow-sm">
            {isAuthenticated ? "我的" : "登录"}
          </Link>
          <Link href="/upload" className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl bg-[#181698] px-3 text-xs font-semibold text-white shadow-sm">
            诊断
          </Link>
        </div>
      </nav>
    </header>
  );
}

function AccountMenuLink({
  href,
  label,
  icon,
  onClick,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <Link href={href} role="menuitem" onClick={onClick} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-[#eef6ff] hover:text-[#181698]">
      {icon}
      {label}
    </Link>
  );
}
