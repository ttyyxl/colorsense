"use client";

import type { AdminSessionDTO } from "@/lib/member-c/types";

export const ADMIN_SESSION_EVENT = "cs-admin-session-changed";
export const ADMIN_SESSION_SYNC_KEY = "cs_admin_session_sync";
const ADMIN_SESSION_CHANNEL = "cs_admin_session_channel";

export type AdminSessionStatus = "checking" | "authenticated" | "unauthenticated";

export interface AdminSessionState {
  status: AdminSessionStatus;
  authenticated: boolean;
  adminSession: AdminSessionDTO | null;
  loading: boolean;
}

export const SERVER_ADMIN_SESSION_SNAPSHOT: AdminSessionState = Object.freeze({
  status: "checking",
  authenticated: false,
  adminSession: null,
  loading: true,
});

export function isValidAdminSession(value: unknown): value is AdminSessionDTO {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<AdminSessionDTO>;
  return (
    typeof candidate.adminAccountId === "string" &&
    candidate.adminAccountId.trim().length > 0 &&
    typeof candidate.uid === "string" &&
    candidate.uid.trim().length > 0 &&
    typeof candidate.username === "string" &&
    candidate.username.trim().length > 0 &&
    (candidate.role === "admin" || candidate.role === "moderator")
  );
}

export function shouldShowAdminEntry(state: AdminSessionState): boolean {
  return (
    state.status === "authenticated" &&
    !state.loading &&
    state.authenticated === true &&
    isValidAdminSession(state.adminSession)
  );
}

/**
 * 普通社区导航栏中的管理入口显隐规则：
 * - 普通用户登录态加载中或已登录普通用户时，绝不展示管理后台按钮（防止双会话身份混淆）；
 * - 仅当无普通用户会话且存在已验证的独立管理员会话时展示。
 */
export function shouldShowNavbarAdminEntry(params: {
  authLoading: boolean;
  isAuthenticated: boolean;
  adminState: AdminSessionState;
}): boolean {
  if (params.authLoading || params.isAuthenticated) {
    return false;
  }
  return shouldShowAdminEntry(params.adminState);
}

let snapshot: AdminSessionState = SERVER_ADMIN_SESSION_SNAPSHOT;
let stateEpoch = 0;
let inFlight: Promise<AdminSessionState> | null = null;
let inFlightEpoch = -1;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of Array.from(listeners)) {
    listener();
  }
}

function isSameAdmin(a: AdminSessionDTO | null, b: AdminSessionDTO | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.adminAccountId === b.adminAccountId &&
    a.uid === b.uid &&
    a.username === b.username &&
    a.role === b.role &&
    a.nickname === b.nickname &&
    a.lastLoginAt === b.lastLoginAt
  );
}

function commitSnapshot(next: AdminSessionState): void {
  if (
    snapshot.status === next.status &&
    snapshot.authenticated === next.authenticated &&
    snapshot.loading === next.loading &&
    isSameAdmin(snapshot.adminSession, next.adminSession)
  ) {
    return;
  }
  snapshot = next;
  notifyListeners();
}

function emitWindowSessionEvent(admin: AdminSessionDTO | null): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<AdminSessionDTO | null>(ADMIN_SESSION_EVENT, { detail: admin }));
  }
}

function broadcastCrossTabPing(type: "login" | "logout"): void {
  if (typeof window === "undefined") {
    return;
  }
  const payload = { type, ts: Date.now(), nonce: Math.random().toString(36).slice(2) };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(ADMIN_SESSION_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
  try {
    window.localStorage.setItem(ADMIN_SESSION_SYNC_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function subscribeAdminSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAdminSessionSnapshot(): AdminSessionState {
  return snapshot;
}

export function getServerAdminSessionSnapshot(): AdminSessionState {
  return SERVER_ADMIN_SESSION_SNAPSHOT;
}

export function setAdminSessionVerified(
  admin: AdminSessionDTO | null,
  options: { broadcastCrossTab?: boolean } = {},
): AdminSessionState {
  stateEpoch += 1;
  inFlight = null;
  inFlightEpoch = -1;

  const validAdmin = isValidAdminSession(admin) ? admin : null;
  const next: AdminSessionState = validAdmin
    ? {
        status: "authenticated",
        authenticated: true,
        adminSession: validAdmin,
        loading: false,
      }
    : {
        status: "unauthenticated",
        authenticated: false,
        adminSession: null,
        loading: false,
      };

  commitSnapshot(next);
  emitWindowSessionEvent(validAdmin);

  if (options.broadcastCrossTab) {
    broadcastCrossTabPing(validAdmin ? "login" : "logout");
  }

  return snapshot;
}

export function clearAdminSessionState(
  options: { broadcastCrossTab?: boolean } = {},
): AdminSessionState {
  return setAdminSessionVerified(null, options);
}

export async function verifyAdminSession(
  fetcher: () => Promise<{ authenticated: boolean; admin: AdminSessionDTO | null }>,
): Promise<AdminSessionState> {
  if (inFlight && inFlightEpoch === stateEpoch) {
    return inFlight;
  }

  const reqEpoch = stateEpoch;
  let request: Promise<AdminSessionState>;
  request = fetcher()
    .then((res) => {
      if (reqEpoch !== stateEpoch) {
        return snapshot;
      }
      const validAdmin = res?.authenticated === true && isValidAdminSession(res.admin) ? res.admin : null;
      const next: AdminSessionState = validAdmin
        ? {
            status: "authenticated",
            authenticated: true,
            adminSession: validAdmin,
            loading: false,
          }
        : {
            status: "unauthenticated",
            authenticated: false,
            adminSession: null,
            loading: false,
          };
      commitSnapshot(next);
      return snapshot;
    })
    .catch(() => {
      if (reqEpoch !== stateEpoch) {
        return snapshot;
      }
      commitSnapshot({
        status: "unauthenticated",
        authenticated: false,
        adminSession: null,
        loading: false,
      });
      return snapshot;
    })
    .finally(() => {
      if (inFlight === request) {
        inFlight = null;
        inFlightEpoch = -1;
      }
    });

  inFlight = request;
  inFlightEpoch = reqEpoch;
  return request;
}

export function attachCrossTabSync(onRevalidate: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handlePing = (raw: unknown) => {
    if (!raw || typeof raw !== "object") {
      return;
    }
    const ping = raw as { type?: unknown };
    if (ping.type === "logout") {
      clearAdminSessionState({ broadcastCrossTab: false });
      onRevalidate();
    } else if (ping.type === "login") {
      onRevalidate();
    }
  };

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(ADMIN_SESSION_CHANNEL);
      channel.onmessage = (event) => {
        handlePing(event.data);
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== ADMIN_SESSION_SYNC_KEY || !event.newValue) {
      return;
    }
    try {
      handlePing(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed cross-tab ping
    }
  };

  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener("storage", handleStorage);
    if (channel) {
      channel.close();
    }
  };
}

/** 仅限自动化测试重置模块状态。 */
export function resetAdminSessionStoreForTests(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("resetAdminSessionStoreForTests is only allowed in NODE_ENV=test");
  }
  snapshot = SERVER_ADMIN_SESSION_SNAPSHOT;
  stateEpoch = 0;
  inFlight = null;
  inFlightEpoch = -1;
  listeners.clear();
}
