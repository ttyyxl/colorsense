"use client";

import type {
  AdminAccountPublicDTO,
  AdminOperationsAnalyticsDTO,
  AdminSessionDTO,
  AnalyticsTimeRange,
  AppealRecord,
  ModerationActionRecord,
  PublicPostDTO,
  ReportRecord,
} from "@/lib/member-c/types";
import {
  ADMIN_SESSION_EVENT,
  clearAdminSessionState,
  isValidAdminSession,
  setAdminSessionVerified,
} from "./admin-session-store";

export { ADMIN_SESSION_EVENT, isValidAdminSession };

export function emitAdminSessionChange(admin: AdminSessionDTO | null): void {
  setAdminSessionVerified(admin, { broadcastCrossTab: false });
}

export class AdminApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
  }
}

async function adminJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Admin-Context", "1");
  const response = await fetch(input, {
    ...init,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as
    | ({ success?: boolean; error?: string; message?: string } & T)
    | null;

  if (!response.ok) {
    throw new AdminApiError(
      response.status,
      payload?.error ?? "REQUEST_FAILED",
      payload?.message ?? `请求失败（${response.status}）`,
    );
  }
  return payload as T;
}

export async function adminLogin(username: string, password: string): Promise<AdminSessionDTO> {
  const res = await adminJson<{ success: boolean; admin: AdminSessionDTO }>("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!isValidAdminSession(res.admin)) {
    clearAdminSessionState({ broadcastCrossTab: false });
    throw new AdminApiError(403, "INVALID_ADMIN_SESSION", "服务端返回的管理员会话无效。");
  }
  setAdminSessionVerified(res.admin, { broadcastCrossTab: true });
  return res.admin;
}

export async function adminLogout(): Promise<void> {
  clearAdminSessionState({ broadcastCrossTab: false });
  try {
    await adminJson<{ success: boolean }>("/api/admin/auth/logout", {
      method: "POST",
    });
  } finally {
    clearAdminSessionState({ broadcastCrossTab: true });
  }
}

export async function fetchAdminSession(): Promise<AdminSessionDTO> {
  try {
    const res = await adminJson<{ success: boolean; admin: AdminSessionDTO }>("/api/admin/auth/me");
    if (!isValidAdminSession(res.admin)) {
      clearAdminSessionState({ broadcastCrossTab: false });
      throw new AdminApiError(401, "ADMIN_UNAUTHORIZED", "管理员会话无效，请重新登录。");
    }
    return res.admin;
  } catch (err) {
    if (err instanceof AdminApiError && (err.status === 401 || err.status === 403)) {
      clearAdminSessionState({ broadcastCrossTab: false });
    }
    throw err;
  }
}

export async function fetchAdminSessionStatus(): Promise<{
  authenticated: boolean;
  admin: AdminSessionDTO | null;
}> {
  const res = await adminJson<{ authenticated?: unknown; admin?: unknown }>("/api/admin/auth/session", {
    headers: {
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
  });
  if (res?.authenticated === true && isValidAdminSession(res.admin)) {
    return { authenticated: true, admin: res.admin };
  }
  return { authenticated: false, admin: null };
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<void> {
  await adminJson<{ success: boolean }>("/api/admin/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export interface AdminModerationOverview {
  pendingPosts: PublicPostDTO[];
  publishedPosts: PublicPostDTO[];
  flaggedPosts: PublicPostDTO[];
  rejectedPosts: PublicPostDTO[];
  removedPosts: PublicPostDTO[];
  openReports: ReportRecord[];
  resolvedReports: ReportRecord[];
  openAppeals: AppealRecord[];
  resolvedAppeals: AppealRecord[];
  recentActions: ModerationActionRecord[];
  counts: {
    pending: number;
    published: number;
    rejected: number;
    removed: number;
    openReports: number;
    openAppeals: number;
    actions: number;
  };
}

export async function fetchAdminModerationOverview(): Promise<AdminModerationOverview> {
  return adminJson<AdminModerationOverview>("/api/community/moderation/queue");
}

export async function adminReviewPost(
  postId: string,
  decision: "approve" | "reject" | "remove" | "restore",
  reason: string,
) {
  return adminJson<{ success: boolean; post: PublicPostDTO }>(
    `/api/community/moderation/posts/${encodeURIComponent(postId)}/review`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    },
  );
}

export async function adminResolveReport(
  reportId: string,
  decision: "dismiss" | "remove_target",
  note: string,
) {
  return adminJson<{ success: boolean; report: ReportRecord }>(
    `/api/community/moderation/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note }),
    },
  );
}

export async function adminResolveAppeal(
  appealId: string,
  decision: "approve" | "reject",
  note: string,
) {
  return adminJson<{ success: boolean; appeal: AppealRecord }>(
    `/api/community/moderation/appeals/${encodeURIComponent(appealId)}/resolve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note }),
    },
  );
}

export async function fetchAdminAccounts(): Promise<AdminAccountPublicDTO[]> {
  const res = await adminJson<{ success: boolean; accounts: AdminAccountPublicDTO[] }>("/api/admin/accounts");
  return res.accounts;
}

export async function setAdminAccountActive(id: string, isActive: boolean): Promise<AdminAccountPublicDTO> {
  const res = await adminJson<{ success: boolean; account: AdminAccountPublicDTO }>(
    `/api/admin/accounts/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive }),
    },
  );
  return res.account;
}

export async function fetchAdminAnalytics(range: AnalyticsTimeRange = "30d"): Promise<AdminOperationsAnalyticsDTO> {
  const res = await adminJson<{ success: boolean; analytics: AdminOperationsAnalyticsDTO }>(
    `/api/admin/analytics?range=${encodeURIComponent(range)}`,
  );
  return res.analytics;
}
