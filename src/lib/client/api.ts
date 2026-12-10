"use client";

import { getCloudBaseAuth } from "@/lib/cloudbase";

/** 站内 API 超时：避免网络异常时页面无限停留在加载态。 */
const API_TIMEOUT_MS = 20_000;
/** 读取登录态超时：CloudBase SDK 在会话失效时可能长时间不返回。 */
const TOKEN_TIMEOUT_MS = 8_000;

/** 获取当前登录态 access token（未登录时为 null）。 */
export async function getAuthToken(): Promise<string | null> {
  const auth = getCloudBaseAuth();
  if (!auth) {
    return null;
  }

  try {
    const result = await Promise.race([
      auth.getAccessToken(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("登录状态读取超时，请重新登录后再试。")), TOKEN_TIMEOUT_MS);
      }),
    ]);
    return result?.accessToken ?? null;
  } catch (error) {
    console.warn("[api] 获取登录态失败", error);
    return null;
  }
}

/** 携带 CloudBase access token 调用站内 API。 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  // 调用方显式传入 signal 时以调用方为准，否则加默认超时。
  const signal = init.signal ?? AbortSignal.timeout(API_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, headers, signal });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("请求超时，请检查网络后重试。");
    }
    throw error;
  }
}

export async function apiJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(input, init);
  const payload = (await response.json().catch(() => null)) as T;
  if (!response.ok) {
    const record = payload && typeof payload === "object" ? (payload as { error?: unknown; message?: unknown }) : null;
    const messageText =
      typeof record?.message === "string" && record.message.trim()
        ? record.message.trim()
        : typeof record?.error === "string" && record.error.trim()
          ? record.error.trim()
          : `请求失败（${response.status}）`;
    const err = new Error(messageText) as Error & { status?: number; code?: string };
    err.status = response.status;
    if (typeof record?.error === "string" && record.error.trim()) {
      err.code = record.error.trim();
    }
    throw err;
  }
  return payload;
}

export async function postJson<T>(input: string, body: unknown): Promise<T> {
  return apiJson<T>(input, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function putJson<T>(input: string, body: unknown): Promise<T> {
  return apiJson<T>(input, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function patchJson<T>(input: string, body: unknown): Promise<T> {
  return apiJson<T>(input, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function deleteJson<T>(input: string): Promise<T> {
  return apiJson<T>(input, {
    method: "DELETE",
  });
}
