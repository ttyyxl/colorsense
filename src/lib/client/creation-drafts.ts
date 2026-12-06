"use client";

import { apiFetch, apiJson, putJson } from "./api";
import type { DraftDetail, DraftSaveInput, DraftSummary } from "@/lib/creation-draft-schema";

interface ListResponse {
  success?: boolean;
  drafts?: DraftSummary[];
}

interface DetailResponse {
  success?: boolean;
  draft?: DraftDetail;
}

/** 列出当前用户的草稿摘要（按更新时间倒序）。 */
export async function listDrafts(): Promise<DraftSummary[]> {
  const payload = await apiJson<ListResponse>("/api/creation-drafts");
  return Array.isArray(payload.drafts) ? payload.drafts : [];
}

/** 读取单条草稿的完整内容（用于载入工作台）。 */
export async function getDraft(id: string): Promise<DraftDetail | null> {
  try {
    const payload = await apiJson<DetailResponse>(`/api/creation-drafts/${encodeURIComponent(id)}`);
    return payload.draft ?? null;
  } catch {
    return null;
  }
}

/** 新建或更新草稿，返回服务端落库后的完整草稿。 */
export async function saveDraft(input: DraftSaveInput): Promise<DraftDetail | null> {
  try {
    const payload = await putJson<DetailResponse>("/api/creation-drafts", input);
    return payload.draft ?? null;
  } catch {
    return null;
  }
}

/** 删除草稿；越权或不存在时返回 false。 */
export async function deleteDraft(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/creation-drafts/${encodeURIComponent(id)}`, { method: "DELETE" });
  return response.ok;
}
