import { randomUUID } from "crypto";
import { byId, byUser, pgDelete, pgSelect, pgSelectOne, pgUpsert, type Filter } from "./pg";
import {
  DraftPayloadSchema,
  type DraftDetail,
  type DraftPayload,
  type DraftSaveInput,
  type DraftSummary,
} from "@/lib/creation-draft-schema";

/**
 * 创作草稿服务端访问层。
 * 所有写入都用 DraftSaveInputSchema 校验；查询按 user_id 过滤，保证越权读不到。
 */

const TABLE = "cs_creation_drafts";
const PREVIEW_LENGTH = 80;

interface DraftRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  mode: string;
  payload: DraftPayload | null;
  created_at: string;
  updated_at: string;
}

function toSummary(row: DraftRow): DraftSummary {
  return {
    id: row.id,
    title: row.title ?? "",
    mode: row.mode === "ai" ? "ai" : "manual",
    preview: (row.content ?? "").slice(0, PREVIEW_LENGTH),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
  };
}

function safePayload(row: DraftRow): DraftPayload {
  if (!row.payload) {
    return { material: { kind: "none" } };
  }
  const parsed = DraftPayloadSchema.safeParse(row.payload);
  return parsed.success ? parsed.data : { material: { kind: "none" } };
}

function toDetail(row: DraftRow): DraftDetail {
  return {
    ...toSummary(row),
    content: row.content ?? "",
    payload: safePayload(row),
    createdAt: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
  };
}

export async function listUserDrafts(userId: string): Promise<DraftSummary[]> {
  const rows = await pgSelect<DraftRow>(TABLE, {
    filters: [byUser(userId)],
    order: "updated_at.desc",
    select: "id, title, content, mode, updated_at",
  });
  return rows.map(toSummary);
}

export async function getUserDraft(id: string, userId: string): Promise<DraftDetail | null> {
  const row = await pgSelectOne<DraftRow>(TABLE, { filters: byId(id) });
  if (!row || row.user_id !== userId) {
    return null;
  }
  return toDetail(row);
}

export async function saveUserDraft(userId: string, input: DraftSaveInput): Promise<DraftDetail> {
  const id = input.id ?? randomUUID();
  const inserted = await pgUpsert<DraftRow>(
    TABLE,
    {
      id,
      user_id: userId,
      title: input.title,
      content: input.content,
      mode: input.mode,
      payload: input.payload,
    },
    { select: "*", onConflict: "id" },
  );
  const row = inserted[0];
  if (!row) {
    throw new Error("SAVE_FAILED");
  }
  return toDetail(row);
}

export async function deleteUserDraft(id: string, userId: string): Promise<void> {
  const filters: Filter[] = [...byId(id), byUser(userId)];
  const deleted = await pgDelete<{ id: string }>(TABLE, filters, { select: "id" });
  if (deleted.length === 0) {
    throw new Error("NOT_FOUND_OR_FORBIDDEN");
  }
}
