"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { fetchAdminSessionStatus } from "@/lib/client/admin";
import {
  attachCrossTabSync,
  getAdminSessionSnapshot,
  getServerAdminSessionSnapshot,
  shouldShowAdminEntry,
  subscribeAdminSession,
  verifyAdminSession,
} from "@/lib/client/admin-session-store";

export function useAdminSession() {
  const pathname = usePathname();
  const state = useSyncExternalStore(
    subscribeAdminSession,
    getAdminSessionSnapshot,
    getServerAdminSessionSnapshot,
  );

  const refreshAdminSession = useCallback(async () => {
    const next = await verifyAdminSession(fetchAdminSessionStatus);
    return next.adminSession;
  }, []);

  useEffect(() => {
    void verifyAdminSession(fetchAdminSessionStatus);
  }, [pathname]);

  useEffect(() => {
    const revalidate = () => {
      void verifyAdminSession(fetchAdminSessionStatus);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        revalidate();
      }
    };

    const detachCrossTab = attachCrossTabSync(revalidate);
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      detachCrossTab();
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return {
    status: state.status,
    authenticated: state.authenticated,
    adminSession: state.adminSession,
    loading: state.loading,
    canShowAdminNav: shouldShowAdminEntry(state),
    refreshAdminSession,
  };
}
