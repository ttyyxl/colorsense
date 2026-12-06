import { getCommunityUserName } from "@/lib/community-types";
import { isExecutableDiagnosisStatus, resolveDiagnosisStatusOf } from "@/lib/diagnosis-status";
import {
  DEFAULT_PRIVACY_SETTINGS,
  type AdminAccountRecord,
  type AppealRecord,
  type BlockRecord,
  type CommunityCommentRecord,
  type CommunityPostRecord,
  type CreatorPersona,
  type CreatorPersonaProfile,
  type DiagnosisSnapshot,
  type EngagementEventRecord,
  type FavoriteRecord,
  type FollowRecord,
  type ModerationActionRecord,
  type NotificationRecord,
  type OutfitSnapshotItem,
  type PostMediaItem,
  type PostSourceType,
  type PostStatus,
  type PrivacySettings,
  type ReportRecord,
  type UserAccountRecord,
  type UserRole,
} from "@/lib/member-c/types";
import { asValidSeason } from "@/lib/member-c/dto";
import { listUserDiagnoses } from "@/lib/server/diagnoses";
import { listUserOutfitRecords } from "@/lib/server/outfit-records";
import {
  PostgrestError,
  byId,
  pgDelete,
  pgInsert,
  pgSelect,
  pgSelectOne,
  pgUpdate,
  pgUpsert,
  type Filter,
} from "@/lib/server/pg";
import { listUserWardrobeItems } from "@/lib/server/wardrobe";
import { MemberCError } from "./errors";
import type { CrossModuleCounts, MemberCStore, PostLikeRecord } from "./store";

interface PgUserRow {
  user_id: string;
  email: string;
  nickname: string;
  bio?: string | null;
  avatar_url?: string | null;
  role?: string | null;
  legacy_role?: string | null;
  onboarding_completed?: boolean | null;
  persona_skipped?: boolean | null;
  active_persona_id?: string | null;
  profile?: UserAccountRecord["profile"] | null;
  persona?: CreatorPersona | null;
  privacy_settings?: PrivacySettings | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface PgCreatorPersonaRow {
  id: string;
  user_id: string;
  name: string;
  description?: string | null;
  persona?: CreatorPersona | null;
  is_default?: boolean | null;
  created_at: string;
  updated_at: string;
}

interface PgPostRow {
  id: string;
  uid: string;
  user_email: string;
  user_name: string;
  title?: string | null;
  content: string;
  cover_url?: string | null;
  media?: PostMediaItem[] | null;
  author_season?: string | null;
  adapted_seasons?: string[] | null;
  season_type?: string | null;
  color_palette?: string[] | null;
  tags?: string[] | null;
  scenes?: string[] | null;
  styles?: string[] | null;
  outfit_items?: OutfitSnapshotItem[] | null;
  source_type?: string | null;
  source_id?: string | null;
  source_version?: string | null;
  is_ai_generated?: boolean | null;
  ai_label?: string | null;
  status?: string | null;
  allow_recreation?: boolean | null;
  user_confirmed_at?: string | null;
  published_at?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  idempotency_key?: string | null;
  payload_hash?: string | null;
  revision?: number | null;
  view_count?: number | null;
  like_count?: number | null;
  comment_count?: number | null;
  favorite_count?: number | null;
  recreation_count?: number | null;
  created_at: string;
  updated_at: string;
}

interface PgCommentRow {
  id: string;
  post_id: string;
  uid: string;
  user_email: string;
  user_name: string;
  parent_id?: string | null;
  content: string;
  status?: string | null;
  created_at: string;
  updated_at?: string | null;
}

interface PgFavoriteRow {
  post_id: string;
  uid: string;
  scene_category: string;
  style_category: string;
  note: string;
  snapshot: FavoriteRecord["snapshot"];
  created_at: string;
  updated_at: string;
}

interface PgReportRow {
  id: string;
  reporter_uid: string;
  target_type: ReportRecord["targetType"];
  target_id: string;
  reason: string;
  detail: string;
  status: ReportRecord["status"];
  resolved_by: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface PgAppealRow {
  id: string;
  post_id: string;
  author_uid: string;
  reason: string;
  status: AppealRecord["status"];
  resolved_by: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface PgActionRow {
  id: string;
  moderator_uid: string;
  target_type: ModerationActionRecord["targetType"];
  target_id: string;
  action: string;
  from_status: string | null;
  to_status: string | null;
  reason: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface PgNotificationRow {
  id: string;
  recipient_uid: string;
  actor_uid: string;
  type: NotificationRecord["type"];
  target_type: string;
  target_id: string;
  dedupe_key: string;
  payload: Record<string, unknown> | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

interface PgEngagementRow {
  id: string;
  post_id: string;
  event_type: EngagementEventRecord["eventType"];
  actor_uid: string | null;
  dedupe_key: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface PgAdminAccountRow {
  id: string;
  username: string;
  password_hash: string;
  user_id: string;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: string | null;
  token_version: number;
  last_login_at: string | null;
  password_changed_at: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function isSchemaMissingError(error: unknown): boolean {
  if (!(error instanceof PostgrestError)) {
    return false;
  }
  const code = error.code ?? "";
  const message = `${error.message} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the")
  );
}

function wrapSchemaError(error: unknown): never {
  if (isSchemaMissingError(error)) {
    throw new Error("SCHEMA_MIGRATION_REQUIRED");
  }
  throw error;
}

function wrapC10SchemaError(error: unknown): never {
  if (isSchemaMissingError(error)) {
    throw new MemberCError(
      503,
      "SCHEMA_MIGRATION_REQUIRED",
      "数据库尚未执行 C10 多套人设增量迁移脚本（db/migrations/20261206_member_c_c10_up.sql），请先在 CloudBase SQL 编辑器执行迁移。",
    );
  }
  throw error;
}

function chunkIds(ids: string[], size = 100): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

function normalizeRole(value: string | null | undefined): UserRole {
  if (value === "moderator" || value === "admin") {
    return value;
  }
  return "user";
}

function normalizeStatus(value: string | null | undefined): PostStatus {
  if (
    value === "pending_review" ||
    value === "published" ||
    value === "rejected" ||
    value === "hidden" ||
    value === "removed" ||
    value === "deleted"
  ) {
    return value;
  }
  return "published";
}

function normalizeSourceType(value: string | null | undefined): PostSourceType {
  if (value === "manual" || value === "ai_draft" || value === "canvas_snapshot" || value === "legacy") {
    return value;
  }
  return "legacy";
}

function mapUserRow(row: PgUserRow): UserAccountRecord {
  const privacy = row.privacy_settings;
  return {
    userId: row.user_id,
    email: row.email ?? "",
    nickname: row.nickname ?? "",
    bio: typeof row.bio === "string" ? row.bio : "",
    avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : "",
    role: normalizeRole(row.role),
    legacyRole: typeof row.legacy_role === "string" ? row.legacy_role : null,
    onboardingCompleted: row.onboarding_completed === true,
    personaSkipped: row.persona_skipped === true,
    activePersonaId: typeof row.active_persona_id === "string" ? row.active_persona_id : null,
    profile: row.profile ?? null,
    persona: row.persona ?? null,
    privacySettings: privacy
      ? {
          noFace: typeof privacy.noFace === "boolean" ? privacy.noFace : DEFAULT_PRIVACY_SETTINGS.noFace,
          preserveSkinTone:
            typeof privacy.preserveSkinTone === "boolean"
              ? privacy.preserveSkinTone
              : DEFAULT_PRIVACY_SETTINGS.preserveSkinTone,
          noUnauthorizedPortrait:
            typeof privacy.noUnauthorizedPortrait === "boolean"
              ? privacy.noUnauthorizedPortrait
              : DEFAULT_PRIVACY_SETTINGS.noUnauthorizedPortrait,
          publicFields: Array.isArray(privacy.publicFields)
            ? privacy.publicFields
            : [...DEFAULT_PRIVACY_SETTINGS.publicFields],
        }
      : { ...DEFAULT_PRIVACY_SETTINGS, publicFields: [...DEFAULT_PRIVACY_SETTINGS.publicFields] },
    createdAt: row.created_at ?? new Date().toISOString(),
    updatedAt: row.updated_at ?? new Date().toISOString(),
  };
}

function mapPostRow(row: PgPostRow): CommunityPostRecord {
  const adapted = Array.isArray(row.adapted_seasons)
    ? row.adapted_seasons.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : row.season_type?.trim()
      ? [row.season_type.trim()]
      : [];

  return {
    id: row.id,
    uid: row.uid,
    userEmail: row.user_email ?? "",
    userName: row.user_name?.trim() || getCommunityUserName(row.user_email),
    title: typeof row.title === "string" ? row.title : "",
    content: row.content ?? "",
    coverUrl: typeof row.cover_url === "string" && row.cover_url.trim() ? row.cover_url : null,
    media: Array.isArray(row.media) ? row.media : [],
    authorSeason: typeof row.author_season === "string" && row.author_season.trim() ? row.author_season : null,
    adaptedSeasons: adapted,
    seasonType: row.season_type ?? adapted[0] ?? null,
    colorPalette: Array.isArray(row.color_palette) ? row.color_palette : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    scenes: Array.isArray(row.scenes) ? row.scenes : [],
    styles: Array.isArray(row.styles) ? row.styles : [],
    outfitItems: Array.isArray(row.outfit_items) ? row.outfit_items : [],
    sourceType: normalizeSourceType(row.source_type),
    sourceId: row.source_id ?? null,
    sourceVersion: row.source_version ?? null,
    isAiGenerated: row.is_ai_generated === true,
    aiLabel: typeof row.ai_label === "string" ? row.ai_label : "",
    status: normalizeStatus(row.status),
    allowRecreation: row.allow_recreation !== false,
    userConfirmedAt: row.user_confirmed_at ?? null,
    publishedAt: row.published_at ?? row.created_at ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    payloadHash: row.payload_hash ?? null,
    revision: typeof row.revision === "number" ? row.revision : 1,
    viewCount: Math.max(0, Number(row.view_count ?? 0)),
    likeCount: Math.max(0, Number(row.like_count ?? 0)),
    commentCount: Math.max(0, Number(row.comment_count ?? 0)),
    favoriteCount: Math.max(0, Number(row.favorite_count ?? 0)),
    recreationCount: Math.max(0, Number(row.recreation_count ?? 0)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCommentRow(row: PgCommentRow): CommunityCommentRecord {
  return {
    id: row.id,
    postId: row.post_id,
    uid: row.uid,
    userEmail: row.user_email ?? "",
    userName: row.user_name?.trim() || getCommunityUserName(row.user_email),
    parentId: row.parent_id ?? null,
    content: row.content ?? "",
    status: row.status === "deleted" || row.status === "removed" ? row.status : "published",
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
  };
}

export class PgMemberCStore implements MemberCStore {
  async getUser(uid: string): Promise<UserAccountRecord | null> {
    const row = await pgSelectOne<PgUserRow>("cs_users", {
      filters: [["user_id", "eq", uid]],
    });
    return row ? mapUserRow(row) : null;
  }

  async getUsersByIds(uids: string[]): Promise<Map<string, UserAccountRecord>> {
    const unique = Array.from(new Set(uids.filter(Boolean)));
    const map = new Map<string, UserAccountRecord>();
    if (unique.length === 0) {
      return map;
    }
    const rows = await pgSelect<PgUserRow>("cs_users", {
      filters: [["user_id", "in", `(${unique.join(",")})`]],
    });
    for (const row of rows) {
      map.set(row.user_id, mapUserRow(row));
    }
    return map;
  }

  async upsertUser(uid: string, patch: Partial<UserAccountRecord> & { email?: string }): Promise<UserAccountRecord> {
    const now = new Date().toISOString();
    const payload: Record<string, unknown> = {
      user_id: uid,
      updated_at: now,
    };
    if (patch.email !== undefined) payload.email = patch.email;
    if (patch.nickname !== undefined) payload.nickname = patch.nickname;
    if (patch.bio !== undefined) payload.bio = patch.bio;
    if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;
    if (patch.role !== undefined) payload.role = patch.role;
    if (patch.legacyRole !== undefined) payload.legacy_role = patch.legacyRole;
    if (patch.onboardingCompleted !== undefined) payload.onboarding_completed = patch.onboardingCompleted;
    if (patch.personaSkipped !== undefined) payload.persona_skipped = patch.personaSkipped;
    if (patch.activePersonaId !== undefined) payload.active_persona_id = patch.activePersonaId;
    if (patch.profile !== undefined) payload.profile = patch.profile;
    if (patch.persona !== undefined) payload.persona = patch.persona;
    if (patch.privacySettings !== undefined) payload.privacy_settings = patch.privacySettings;

    try {
      const rows = await pgUpsert<PgUserRow>("cs_users", payload, { onConflict: "user_id" });
      if (rows[0]) {
        return mapUserRow(rows[0]);
      }
      const fetched = await this.getUser(uid);
      if (fetched) {
        return fetched;
      }
      throw new Error("USER_UPSERT_FAILED");
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getLatestDiagnosis(uid: string): Promise<DiagnosisSnapshot | null> {
    const diagnoses = await listUserDiagnoses(uid);
    const executable = diagnoses
      .map((diagnosis) => ({
        diagnosis,
        status: resolveDiagnosisStatusOf(diagnosis),
      }))
      .find(({ status }) => isExecutableDiagnosisStatus(status));

    if (!executable) {
      return null;
    }

    return {
      id: executable.diagnosis.id,
      seasonType: asValidSeason(executable.diagnosis.seasonType),
      confidence: executable.diagnosis.confidence ?? null,
      colorPalette: executable.diagnosis.colorPalette ?? [],
      diagnosisStatus: executable.status,
      hasValidSeasonResult: executable.diagnosis.hasValidSeasonResult !== false,
      createdAt: executable.diagnosis.createdAt ?? null,
    };
  }

  async listPosts(options: { statuses?: string[]; uid?: string; limit?: number } = {}): Promise<CommunityPostRecord[]> {
    const filters: Filter[] = [];
    if (options.uid) {
      filters.push(["uid", "eq", options.uid]);
    }
    if (options.statuses && options.statuses.length > 0) {
      filters.push(["status", "in", `(${options.statuses.join(",")})`]);
    }
    const limit = options.limit ?? 300;
    try {
      const rows = await pgSelect<PgPostRow>("cs_community_posts", {
        filters,
        order: "created_at.desc",
        limit,
      });
      return rows.map(mapPostRow);
    } catch (error) {
      if (isSchemaMissingError(error)) {
        // 如果数据库尚未执行增量迁移，对基础列兼容读取（不包含未迁移字段）
        const fallbackRows = await pgSelect<PgPostRow>("cs_community_posts", {
          select: "id,uid,user_email,user_name,content,season_type,tags,created_at,updated_at",
          order: "created_at.desc",
          limit,
        });
        return fallbackRows.map(mapPostRow);
      }
      throw error;
    }
  }

  async getPostById(id: string): Promise<CommunityPostRecord | null> {
    const row = await pgSelectOne<PgPostRow>("cs_community_posts", { filters: byId(id) });
    return row ? mapPostRow(row) : null;
  }

  async findPostByIdempotencyKey(uid: string, key: string): Promise<CommunityPostRecord | null> {
    try {
      const row = await pgSelectOne<PgPostRow>("cs_community_posts", {
        filters: [
          ["uid", "eq", uid],
          ["idempotency_key", "eq", key],
        ],
      });
      return row ? mapPostRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createPost(
    post: Omit<CommunityPostRecord, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<CommunityPostRecord> {
    const now = new Date().toISOString();
    try {
      const rows = await pgInsert<PgPostRow>("cs_community_posts", {
        ...(post.id ? { id: post.id } : {}),
        uid: post.uid,
        user_email: post.userEmail,
        user_name: post.userName,
        title: post.title,
        content: post.content,
        cover_url: post.coverUrl,
        media: post.media,
        author_season: post.authorSeason,
        adapted_seasons: post.adaptedSeasons,
        season_type: post.seasonType ?? post.adaptedSeasons[0] ?? null,
        color_palette: post.colorPalette,
        tags: post.tags,
        scenes: post.scenes,
        styles: post.styles,
        outfit_items: post.outfitItems,
        source_type: post.sourceType,
        source_id: post.sourceId,
        source_version: post.sourceVersion,
        is_ai_generated: post.isAiGenerated,
        ai_label: post.aiLabel,
        status: post.status,
        allow_recreation: post.allowRecreation,
        user_confirmed_at: post.userConfirmedAt,
        published_at: post.publishedAt,
        reviewed_by: post.reviewedBy,
        reviewed_at: post.reviewedAt,
        review_note: post.reviewNote,
        idempotency_key: post.idempotencyKey,
        payload_hash: post.payloadHash,
        revision: post.revision,
        view_count: post.viewCount,
        like_count: post.likeCount,
        comment_count: post.commentCount,
        favorite_count: post.favoriteCount,
        recreation_count: post.recreationCount,
        created_at: now,
        updated_at: now,
      });
      return mapPostRow(rows[0]);
    } catch (error) {
      if (error instanceof PostgrestError && error.code === "23505" && post.idempotencyKey) {
        const existing = await this.findPostByIdempotencyKey(post.uid, post.idempotencyKey);
        if (existing) {
          return existing;
        }
      }
      wrapSchemaError(error);
    }
  }

  async updatePost(id: string, patch: Partial<CommunityPostRecord>): Promise<CommunityPostRecord | null> {
    const body: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.content !== undefined) body.content = patch.content;
    if (patch.coverUrl !== undefined) body.cover_url = patch.coverUrl;
    if (patch.media !== undefined) body.media = patch.media;
    if (patch.adaptedSeasons !== undefined) {
      body.adapted_seasons = patch.adaptedSeasons;
      body.season_type = patch.adaptedSeasons[0] ?? null;
    }
    if (patch.colorPalette !== undefined) body.color_palette = patch.colorPalette;
    if (patch.tags !== undefined) body.tags = patch.tags;
    if (patch.scenes !== undefined) body.scenes = patch.scenes;
    if (patch.styles !== undefined) body.styles = patch.styles;
    if (patch.outfitItems !== undefined) body.outfit_items = patch.outfitItems;
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.allowRecreation !== undefined) body.allow_recreation = patch.allowRecreation;
    if (patch.publishedAt !== undefined) body.published_at = patch.publishedAt;
    if (patch.reviewedBy !== undefined) body.reviewed_by = patch.reviewedBy;
    if (patch.reviewedAt !== undefined) body.reviewed_at = patch.reviewedAt;
    if (patch.reviewNote !== undefined) body.review_note = patch.reviewNote;
    if (patch.revision !== undefined) body.revision = patch.revision;
    if (patch.viewCount !== undefined) body.view_count = patch.viewCount;
    if (patch.likeCount !== undefined) body.like_count = patch.likeCount;
    if (patch.commentCount !== undefined) body.comment_count = patch.commentCount;
    if (patch.favoriteCount !== undefined) body.favorite_count = patch.favoriteCount;
    if (patch.recreationCount !== undefined) body.recreation_count = patch.recreationCount;

    try {
      const rows = await pgUpdate<PgPostRow>("cs_community_posts", byId(id), body);
      return rows[0] ? mapPostRow(rows[0]) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getLike(postId: string, uid: string): Promise<boolean> {
    const row = await pgSelectOne<{ uid: string }>("cs_post_likes", {
      select: "uid",
      filters: [
        ["post_id", "eq", postId],
        ["uid", "eq", uid],
      ],
    });
    return Boolean(row);
  }

  async getLikedPostIds(uid: string, postIds: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    if (!uid || postIds.length === 0) {
      return set;
    }
    const rows = await pgSelect<{ post_id: string }>("cs_post_likes", {
      select: "post_id",
      filters: [
        ["uid", "eq", uid],
        ["post_id", "in", `(${postIds.join(",")})`],
      ],
    });
    for (const row of rows) {
      set.add(row.post_id);
    }
    return set;
  }

  async countPostLikes(postId: string): Promise<number> {
    const rows = await pgSelect<{ post_id: string }>("cs_post_likes", {
      select: "post_id",
      filters: [["post_id", "eq", postId]],
    });
    return rows.length;
  }

  async setLike(postId: string, uid: string, email: string, liked: boolean): Promise<{ changed: boolean; count: number }> {
    const existing = await this.getLike(postId, uid);
    let changed = false;
    if (liked && !existing) {
      await pgUpsert(
        "cs_post_likes",
        { post_id: postId, uid, user_email: email },
        { onConflict: "post_id,uid" },
      );
      changed = true;
    } else if (!liked && existing) {
      const deleted = await pgDelete<{ uid: string }>("cs_post_likes", [
        ["post_id", "eq", postId],
        ["uid", "eq", uid],
      ]);
      changed = deleted.length > 0;
    }
    const count = await this.countPostLikes(postId);
    await this.updatePost(postId, { likeCount: count }).catch(() => undefined);
    return { changed, count };
  }

  async listComments(postId: string): Promise<CommunityCommentRecord[]> {
    try {
      const rows = await pgSelect<PgCommentRow>("cs_post_comments", {
        filters: [["post_id", "eq", postId]],
        order: "created_at.asc",
      });
      return rows.map(mapCommentRow);
    } catch (error) {
      if (isSchemaMissingError(error)) {
        const rows = await pgSelect<PgCommentRow>("cs_post_comments", {
          select: "id,post_id,uid,user_email,user_name,content,created_at",
          filters: [["post_id", "eq", postId]],
          order: "created_at.asc",
        });
        return rows.map(mapCommentRow);
      }
      throw error;
    }
  }

  async getCommentById(commentId: string): Promise<CommunityCommentRecord | null> {
    const row = await pgSelectOne<PgCommentRow>("cs_post_comments", { filters: byId(commentId) });
    return row ? mapCommentRow(row) : null;
  }

  async createComment(
    comment: Omit<CommunityCommentRecord, "id" | "createdAt" | "updatedAt">,
  ): Promise<CommunityCommentRecord> {
    const now = new Date().toISOString();
    try {
      const rows = await pgInsert<PgCommentRow>("cs_post_comments", {
        post_id: comment.postId,
        uid: comment.uid,
        user_email: comment.userEmail,
        user_name: comment.userName,
        parent_id: comment.parentId,
        content: comment.content,
        status: comment.status,
        created_at: now,
        updated_at: now,
      });
      const created = mapCommentRow(rows[0]);
      const count = await this.countPublishedComments(comment.postId);
      await this.updatePost(comment.postId, { commentCount: count }).catch(() => undefined);
      return created;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async updateComment(
    commentId: string,
    patch: Partial<CommunityCommentRecord>,
  ): Promise<CommunityCommentRecord | null> {
    const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.content !== undefined) body.content = patch.content;
    try {
      const rows = await pgUpdate<PgCommentRow>("cs_post_comments", byId(commentId), body);
      if (!rows[0]) {
        return null;
      }
      const updated = mapCommentRow(rows[0]);
      const count = await this.countPublishedComments(updated.postId);
      await this.updatePost(updated.postId, { commentCount: count }).catch(() => undefined);
      return updated;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async countPublishedComments(postId: string): Promise<number> {
    const rows = await pgSelect<{ id: string; status?: string }>("cs_post_comments", {
      select: "id,status",
      filters: [["post_id", "eq", postId]],
    });
    return rows.filter((r) => !r.status || r.status === "published").length;
  }

  async getFavorite(postId: string, uid: string): Promise<FavoriteRecord | null> {
    try {
      const row = await pgSelectOne<PgFavoriteRow>("cs_post_favorites", {
        filters: [
          ["post_id", "eq", postId],
          ["uid", "eq", uid],
        ],
      });
      if (!row) return null;
      return {
        postId: row.post_id,
        uid: row.uid,
        sceneCategory: row.scene_category,
        styleCategory: row.style_category,
        note: row.note,
        snapshot: row.snapshot,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getFavoritedPostIds(uid: string, postIds: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    if (!uid || postIds.length === 0) {
      return set;
    }
    try {
      const rows = await pgSelect<{ post_id: string }>("cs_post_favorites", {
        select: "post_id",
        filters: [
          ["uid", "eq", uid],
          ["post_id", "in", `(${postIds.join(",")})`],
        ],
      });
      for (const row of rows) {
        set.add(row.post_id);
      }
      return set;
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return set;
      }
      throw error;
    }
  }

  async listUserFavorites(uid: string): Promise<FavoriteRecord[]> {
    try {
      const rows = await pgSelect<PgFavoriteRow>("cs_post_favorites", {
        filters: [["uid", "eq", uid]],
        order: "created_at.desc",
      });
      return rows.map((row) => ({
        postId: row.post_id,
        uid: row.uid,
        sceneCategory: row.scene_category,
        styleCategory: row.style_category,
        note: row.note,
        snapshot: row.snapshot,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async countPostFavorites(postId: string): Promise<number> {
    const rows = await pgSelect<{ post_id: string }>("cs_post_favorites", {
      select: "post_id",
      filters: [["post_id", "eq", postId]],
    });
    return rows.length;
  }

  async setFavorite(
    fav: Omit<FavoriteRecord, "createdAt" | "updatedAt">,
  ): Promise<{ created: boolean; record: FavoriteRecord; count: number }> {
    try {
      const existing = await this.getFavorite(fav.postId, fav.uid);
      const now = new Date().toISOString();
      const rows = await pgUpsert<PgFavoriteRow>(
        "cs_post_favorites",
        {
          post_id: fav.postId,
          uid: fav.uid,
          scene_category: fav.sceneCategory,
          style_category: fav.styleCategory,
          note: fav.note,
          snapshot: fav.snapshot,
          ...(!existing ? { created_at: now } : {}),
          updated_at: now,
        },
        { onConflict: "post_id,uid" },
      );
      const row = rows[0];
      const count = await this.countPostFavorites(fav.postId);
      await this.updatePost(fav.postId, { favoriteCount: count }).catch(() => undefined);
      return {
        created: !existing,
        record: {
          postId: row.post_id,
          uid: row.uid,
          sceneCategory: row.scene_category,
          styleCategory: row.style_category,
          note: row.note,
          snapshot: row.snapshot,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
        count,
      };
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async removeFavorite(postId: string, uid: string): Promise<{ removed: boolean; count: number }> {
    try {
      const deleted = await pgDelete<{ post_id: string }>("cs_post_favorites", [
        ["post_id", "eq", postId],
        ["uid", "eq", uid],
      ]);
      const count = await this.countPostFavorites(postId);
      await this.updatePost(postId, { favoriteCount: count }).catch(() => undefined);
      return { removed: deleted.length > 0, count };
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listBlocksForUser(uid: string): Promise<BlockRecord[]> {
    try {
      const rows = await pgSelect<{ blocker_uid: string; blocked_uid: string; created_at: string }>("cs_user_blocks", {
        filters: [["blocker_uid", "eq", uid]],
        order: "created_at.desc",
      });
      return rows.map((row) => ({
        blockerUid: row.blocker_uid,
        blockedUid: row.blocked_uid,
        createdAt: row.created_at,
      }));
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return [];
      }
      throw error;
    }
  }

  async listAllBlocksInvolving(uid: string): Promise<BlockRecord[]> {
    if (!uid) {
      return [];
    }
    try {
      const [asBlocker, asBlocked] = await Promise.all([
        pgSelect<{ blocker_uid: string; blocked_uid: string; created_at: string }>("cs_user_blocks", {
          filters: [["blocker_uid", "eq", uid]],
        }),
        pgSelect<{ blocker_uid: string; blocked_uid: string; created_at: string }>("cs_user_blocks", {
          filters: [["blocked_uid", "eq", uid]],
        }),
      ]);
      return [...asBlocker, ...asBlocked].map((row) => ({
        blockerUid: row.blocker_uid,
        blockedUid: row.blocked_uid,
        createdAt: row.created_at,
      }));
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return [];
      }
      throw error;
    }
  }

  async addBlock(blockerUid: string, blockedUid: string): Promise<void> {
    try {
      await pgUpsert(
        "cs_user_blocks",
        { blocker_uid: blockerUid, blocked_uid: blockedUid },
        { onConflict: "blocker_uid,blocked_uid" },
      );
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async removeBlock(blockerUid: string, blockedUid: string): Promise<void> {
    try {
      await pgDelete("cs_user_blocks", [
        ["blocker_uid", "eq", blockerUid],
        ["blocked_uid", "eq", blockedUid],
      ]);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async findOpenReport(
    reporterUid: string,
    targetType: ReportRecord["targetType"],
    targetId: string,
  ): Promise<ReportRecord | null> {
    try {
      const row = await pgSelectOne<PgReportRow>("cs_community_reports", {
        filters: [
          ["reporter_uid", "eq", reporterUid],
          ["target_type", "eq", targetType],
          ["target_id", "eq", targetId],
          ["status", "eq", "open"],
        ],
      });
      return row ? mapReportRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createReport(report: Omit<ReportRecord, "id" | "createdAt">): Promise<ReportRecord> {
    try {
      const rows = await pgInsert<PgReportRow>("cs_community_reports", {
        reporter_uid: report.reporterUid,
        target_type: report.targetType,
        target_id: report.targetId,
        reason: report.reason,
        detail: report.detail,
        status: report.status,
      });
      return mapReportRow(rows[0]);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getReportById(id: string): Promise<ReportRecord | null> {
    try {
      const row = await pgSelectOne<PgReportRow>("cs_community_reports", { filters: byId(id) });
      return row ? mapReportRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listReports(status?: ReportRecord["status"]): Promise<ReportRecord[]> {
    try {
      const rows = await pgSelect<PgReportRow>("cs_community_reports", {
        filters: status ? [["status", "eq", status]] : [],
        order: "created_at.desc",
        limit: 100,
      });
      return rows.map(mapReportRow);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async updateReport(id: string, patch: Partial<ReportRecord>): Promise<ReportRecord | null> {
    try {
      const body: Record<string, unknown> = {};
      if (patch.status !== undefined) body.status = patch.status;
      if (patch.resolvedBy !== undefined) body.resolved_by = patch.resolvedBy;
      if (patch.resolutionNote !== undefined) body.resolution_note = patch.resolutionNote;
      if (patch.resolvedAt !== undefined) body.resolved_at = patch.resolvedAt;
      const rows = await pgUpdate<PgReportRow>("cs_community_reports", byId(id), body);
      return rows[0] ? mapReportRow(rows[0]) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createAppeal(appeal: Omit<AppealRecord, "id" | "createdAt">): Promise<AppealRecord> {
    try {
      const rows = await pgInsert<PgAppealRow>("cs_moderation_appeals", {
        post_id: appeal.postId,
        author_uid: appeal.authorUid,
        reason: appeal.reason,
        status: appeal.status,
      });
      return mapAppealRow(rows[0]);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getAppealById(id: string): Promise<AppealRecord | null> {
    try {
      const row = await pgSelectOne<PgAppealRow>("cs_moderation_appeals", { filters: byId(id) });
      return row ? mapAppealRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listAppeals(options: { authorUid?: string; status?: AppealRecord["status"] } = {}): Promise<AppealRecord[]> {
    try {
      const filters: Filter[] = [];
      if (options.authorUid) filters.push(["author_uid", "eq", options.authorUid]);
      if (options.status) filters.push(["status", "eq", options.status]);
      const rows = await pgSelect<PgAppealRow>("cs_moderation_appeals", {
        filters,
        order: "created_at.desc",
        limit: 100,
      });
      return rows.map(mapAppealRow);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async updateAppeal(id: string, patch: Partial<AppealRecord>): Promise<AppealRecord | null> {
    try {
      const body: Record<string, unknown> = {};
      if (patch.status !== undefined) body.status = patch.status;
      if (patch.resolvedBy !== undefined) body.resolved_by = patch.resolvedBy;
      if (patch.resolutionNote !== undefined) body.resolution_note = patch.resolutionNote;
      if (patch.resolvedAt !== undefined) body.resolved_at = patch.resolvedAt;
      const rows = await pgUpdate<PgAppealRow>("cs_moderation_appeals", byId(id), body);
      return rows[0] ? mapAppealRow(rows[0]) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createModerationAction(
    action: Omit<ModerationActionRecord, "id" | "createdAt">,
  ): Promise<ModerationActionRecord> {
    try {
      const rows = await pgInsert<PgActionRow>("cs_moderation_actions", {
        moderator_uid: action.moderatorUid,
        target_type: action.targetType,
        target_id: action.targetId,
        action: action.action,
        from_status: action.fromStatus,
        to_status: action.toStatus,
        reason: action.reason,
        metadata: action.metadata,
      });
      return mapActionRow(rows[0]);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listModerationActions(limit = 50): Promise<ModerationActionRecord[]> {
    try {
      const rows = await pgSelect<PgActionRow>("cs_moderation_actions", {
        order: "created_at.desc",
        limit,
      });
      return rows.map(mapActionRow);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async isFollowing(followerUid: string, followingUid: string): Promise<boolean> {
    try {
      const row = await pgSelectOne<{ follower_uid: string }>("cs_user_follows", {
        select: "follower_uid",
        filters: [
          ["follower_uid", "eq", followerUid],
          ["following_uid", "eq", followingUid],
        ],
      });
      return Boolean(row);
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return false;
      }
      throw error;
    }
  }

  async listFollowing(followerUid: string): Promise<FollowRecord[]> {
    try {
      const rows = await pgSelect<{ follower_uid: string; following_uid: string; created_at: string }>(
        "cs_user_follows",
        {
          filters: [["follower_uid", "eq", followerUid]],
          order: "created_at.desc",
        },
      );
      return rows.map((r) => ({
        followerUid: r.follower_uid,
        followingUid: r.following_uid,
        createdAt: r.created_at,
      }));
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return [];
      }
      throw error;
    }
  }

  async countFollowers(followingUid: string): Promise<number> {
    try {
      const rows = await pgSelect<{ follower_uid: string }>("cs_user_follows", {
        select: "follower_uid",
        filters: [["following_uid", "eq", followingUid]],
      });
      return rows.length;
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return 0;
      }
      throw error;
    }
  }

  async countFollowing(followerUid: string): Promise<number> {
    const list = await this.listFollowing(followerUid);
    return list.length;
  }

  async setFollow(followerUid: string, followingUid: string, follow: boolean): Promise<boolean> {
    try {
      const currently = await this.isFollowing(followerUid, followingUid);
      if (follow && !currently) {
        await pgUpsert(
          "cs_user_follows",
          { follower_uid: followerUid, following_uid: followingUid },
          { onConflict: "follower_uid,following_uid" },
        );
        return true;
      }
      if (!follow && currently) {
        await pgDelete("cs_user_follows", [
          ["follower_uid", "eq", followerUid],
          ["following_uid", "eq", followingUid],
        ]);
        return true;
      }
      return false;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createNotification(
    notification: Omit<NotificationRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; record: NotificationRecord | null }> {
    try {
      const existing = await pgSelectOne<PgNotificationRow>("cs_notifications", {
        filters: [
          ["recipient_uid", "eq", notification.recipientUid],
          ["dedupe_key", "eq", notification.dedupeKey],
        ],
      });
      if (existing) {
        return { created: false, record: mapNotificationRow(existing) };
      }
      const rows = await pgInsert<PgNotificationRow>("cs_notifications", {
        recipient_uid: notification.recipientUid,
        actor_uid: notification.actorUid,
        type: notification.type,
        target_type: notification.targetType,
        target_id: notification.targetId,
        dedupe_key: notification.dedupeKey,
        payload: notification.payload,
        is_read: notification.isRead,
        read_at: notification.readAt,
      });
      return { created: true, record: rows[0] ? mapNotificationRow(rows[0]) : null };
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return { created: false, record: null };
      }
      throw error;
    }
  }

  async listNotifications(recipientUid: string, limit = 50): Promise<NotificationRecord[]> {
    try {
      const rows = await pgSelect<PgNotificationRow>("cs_notifications", {
        filters: [["recipient_uid", "eq", recipientUid]],
        order: "created_at.desc",
        limit,
      });
      return rows.map(mapNotificationRow);
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return [];
      }
      throw error;
    }
  }

  async markNotificationsRead(recipientUid: string, notificationIds?: string[]): Promise<number> {
    try {
      const filters: Filter[] = [
        ["recipient_uid", "eq", recipientUid],
        ["is_read", "eq", false],
      ];
      if (notificationIds && notificationIds.length > 0) {
        filters.push(["id", "in", `(${notificationIds.join(",")})`]);
      }
      const updated = await pgUpdate<{ id: string }>("cs_notifications", filters, {
        is_read: true,
        read_at: new Date().toISOString(),
      });
      return updated.length;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async recordEngagementEvent(
    event: Omit<EngagementEventRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; count: number }> {
    try {
      const existing = await pgSelectOne<PgEngagementRow>("cs_engagement_events", {
        select: "id",
        filters: [
          ["post_id", "eq", event.postId],
          ["event_type", "eq", event.eventType],
          ["dedupe_key", "eq", event.dedupeKey],
        ],
      });
      let created = false;
      if (!existing) {
        await pgUpsert(
          "cs_engagement_events",
          {
            post_id: event.postId,
            event_type: event.eventType,
            actor_uid: event.actorUid,
            dedupe_key: event.dedupeKey,
            metadata: event.metadata,
          },
          { onConflict: "post_id,event_type,dedupe_key" },
        );
        created = true;
      }
      const count = await this.countEngagementEvents(event.postId, event.eventType);
      if (event.eventType === "view") {
        await this.updatePost(event.postId, { viewCount: count }).catch(() => undefined);
      } else {
        await this.updatePost(event.postId, { recreationCount: count }).catch(() => undefined);
      }
      return { created, count };
    } catch (error) {
      if (isSchemaMissingError(error)) {
        return { created: false, count: 0 };
      }
      throw error;
    }
  }

  async countEngagementEvents(
    postId: string,
    eventType: EngagementEventRecord["eventType"],
  ): Promise<number> {
    const rows = await pgSelect<{ id: string }>("cs_engagement_events", {
      select: "id",
      filters: [
        ["post_id", "eq", postId],
        ["event_type", "eq", eventType],
      ],
    });
    return rows.length;
  }

  async getCrossModuleCounts(uid: string): Promise<CrossModuleCounts> {
    const [wardrobeRes, diagnosisRes, outfitRes] = await Promise.allSettled([
      listUserWardrobeItems(uid),
      listUserDiagnoses(uid),
      listUserOutfitRecords(uid),
    ]);

    return {
      wardrobeCount: wardrobeRes.status === "fulfilled" ? wardrobeRes.value.length : undefined,
      wardrobeError: wardrobeRes.status === "rejected" ? "衣橱服务暂不可用" : undefined,
      diagnosisCount: diagnosisRes.status === "fulfilled" ? diagnosisRes.value.length : undefined,
      diagnosisError: diagnosisRes.status === "rejected" ? "诊断记录暂不可用" : undefined,
      outfitCount: outfitRes.status === "fulfilled" ? outfitRes.value.length : undefined,
      outfitError: outfitRes.status === "rejected" ? "穿搭记录暂不可用" : undefined,
    };
  }

  async getAdminAccountByUsername(username: string): Promise<AdminAccountRecord | null> {
    try {
      const normalized = username.trim().toLowerCase();
      const row = await pgSelectOne<PgAdminAccountRow>("cs_admin_accounts", {
        filters: [["username", "ilike", normalized]],
      });
      return row ? mapAdminAccountRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getAdminAccountByUserId(userId: string): Promise<AdminAccountRecord | null> {
    try {
      const row = await pgSelectOne<PgAdminAccountRow>("cs_admin_accounts", {
        filters: [["user_id", "eq", userId]],
      });
      return row ? mapAdminAccountRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async getAdminAccountById(id: string): Promise<AdminAccountRecord | null> {
    try {
      const row = await pgSelectOne<PgAdminAccountRow>("cs_admin_accounts", { filters: byId(id) });
      return row ? mapAdminAccountRow(row) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listAdminAccounts(): Promise<AdminAccountRecord[]> {
    try {
      const rows = await pgSelect<PgAdminAccountRow>("cs_admin_accounts", {
        order: "created_at.desc",
        limit: 100,
      });
      return rows.map(mapAdminAccountRow);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async createAdminAccount(
    input: Omit<AdminAccountRecord, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<AdminAccountRecord> {
    try {
      const now = new Date().toISOString();
      const rows = await pgInsert<PgAdminAccountRow>("cs_admin_accounts", {
        ...(input.id ? { id: input.id } : {}),
        username: input.username.trim().toLowerCase(),
        password_hash: input.passwordHash,
        user_id: input.userId,
        is_active: input.isActive,
        failed_login_attempts: input.failedLoginAttempts,
        locked_until: input.lockedUntil,
        token_version: input.tokenVersion,
        last_login_at: input.lastLoginAt,
        password_changed_at: input.passwordChangedAt,
        created_by: input.createdBy,
        created_at: now,
        updated_at: now,
      });
      return mapAdminAccountRow(rows[0]);
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async updateAdminAccount(id: string, patch: Partial<AdminAccountRecord>): Promise<AdminAccountRecord | null> {
    try {
      const body: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (patch.passwordHash !== undefined) body.password_hash = patch.passwordHash;
      if (patch.isActive !== undefined) body.is_active = patch.isActive;
      if (patch.failedLoginAttempts !== undefined) body.failed_login_attempts = patch.failedLoginAttempts;
      if (patch.lockedUntil !== undefined) body.locked_until = patch.lockedUntil;
      if (patch.tokenVersion !== undefined) body.token_version = patch.tokenVersion;
      if (patch.lastLoginAt !== undefined) body.last_login_at = patch.lastLoginAt;
      if (patch.passwordChangedAt !== undefined) body.password_changed_at = patch.passwordChangedAt;

      const rows = await pgUpdate<PgAdminAccountRow>("cs_admin_accounts", byId(id), body);
      return rows[0] ? mapAdminAccountRow(rows[0]) : null;
    } catch (error) {
      wrapSchemaError(error);
    }
  }

  async listCreatorPersonas(uid: string): Promise<CreatorPersonaProfile[]> {
    try {
      const rows = await pgSelect<PgCreatorPersonaRow>("cs_creator_personas", {
        filters: [["user_id", "eq", uid]],
        order: "is_default.desc,updated_at.desc",
        limit: 50,
      });
      return rows.map(mapCreatorPersonaRow);
    } catch (error) {
      wrapC10SchemaError(error);
    }
  }

  async getCreatorPersonaById(id: string): Promise<CreatorPersonaProfile | null> {
    try {
      const row = await pgSelectOne<PgCreatorPersonaRow>("cs_creator_personas", {
        filters: byId(id),
      });
      return row ? mapCreatorPersonaRow(row) : null;
    } catch (error) {
      if (error instanceof PostgrestError && error.code === "22P02") {
        return null;
      }
      wrapC10SchemaError(error);
    }
  }

  async createCreatorPersona(
    input: Omit<CreatorPersonaProfile, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<CreatorPersonaProfile> {
    const now = new Date().toISOString();
    try {
      const rows = await pgInsert<PgCreatorPersonaRow>("cs_creator_personas", {
        ...(input.id ? { id: input.id } : {}),
        user_id: input.userId,
        name: input.name,
        description: input.description,
        persona: input.persona,
        is_default: input.isDefault,
        created_at: now,
        updated_at: now,
      });
      return mapCreatorPersonaRow(rows[0]);
    } catch (error) {
      wrapC10SchemaError(error);
    }
  }

  async updateCreatorPersona(
    id: string,
    patch: Partial<CreatorPersonaProfile>,
  ): Promise<CreatorPersonaProfile | null> {
    const body: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.persona !== undefined) body.persona = patch.persona;
    if (patch.isDefault !== undefined) body.is_default = patch.isDefault;

    try {
      const rows = await pgUpdate<PgCreatorPersonaRow>("cs_creator_personas", byId(id), body);
      return rows[0] ? mapCreatorPersonaRow(rows[0]) : null;
    } catch (error) {
      wrapC10SchemaError(error);
    }
  }

  async deleteCreatorPersona(id: string): Promise<boolean> {
    try {
      const deleted = await pgDelete<{ id: string }>("cs_creator_personas", byId(id));
      return deleted.length > 0;
    } catch (error) {
      wrapC10SchemaError(error);
    }
  }

  async clearDefaultCreatorPersona(uid: string, exceptId?: string): Promise<void> {
    try {
      const filters: Filter[] = [
        ["user_id", "eq", uid],
        ["is_default", "eq", true],
      ];
      if (exceptId) {
        filters.push(["id", "neq", exceptId]);
      }
      await pgUpdate<PgCreatorPersonaRow>("cs_creator_personas", filters, {
        is_default: false,
        updated_at: new Date().toISOString(),
      });
    } catch (error) {
      wrapC10SchemaError(error);
    }
  }

  async listUsers(): Promise<UserAccountRecord[]> {
    try {
      const rows = await pgSelect<PgUserRow>("cs_users", {
        order: "created_at.desc",
        limit: 2000,
      });
      return rows.map(mapUserRow);
    } catch (error) {
      if (isSchemaMissingError(error)) {
        const rows = await pgSelect<PgUserRow>("cs_users", {
          select: "user_id,email,nickname,role,created_at,updated_at",
          order: "created_at.desc",
          limit: 2000,
        });
        return rows.map(mapUserRow);
      }
      throw error;
    }
  }

  async listLikesForPosts(postIds?: string[]): Promise<PostLikeRecord[]> {
    if (postIds && postIds.length === 0) return [];
    const fetchRows = async (filters: Filter[]) => {
      const rows = await pgSelect<{ post_id: string; uid: string; user_email?: string | null; created_at: string }>(
        "cs_post_likes",
        {
          select: "post_id,uid,user_email,created_at",
          filters,
          order: "created_at.desc",
          limit: 5000,
        },
      );
      return rows.map((r) => ({
        postId: r.post_id,
        uid: r.uid,
        email: r.user_email ?? "",
        createdAt: r.created_at,
      }));
    };

    try {
      if (!postIds) {
        return await fetchRows([]);
      }
      const chunks = chunkIds(Array.from(new Set(postIds)));
      const batches = await Promise.all(
        chunks.map((batch) => fetchRows([["post_id", "in", `(${batch.join(",")})`]])),
      );
      return batches.flat();
    } catch (error) {
      if (isSchemaMissingError(error)) return [];
      throw error;
    }
  }

  async listCommentsForPosts(postIds?: string[]): Promise<CommunityCommentRecord[]> {
    if (postIds && postIds.length === 0) return [];
    const fetchRows = async (filters: Filter[]) => {
      try {
        const rows = await pgSelect<PgCommentRow>("cs_post_comments", {
          filters,
          order: "created_at.desc",
          limit: 5000,
        });
        return rows.map(mapCommentRow);
      } catch (error) {
        if (isSchemaMissingError(error)) {
          const rows = await pgSelect<PgCommentRow>("cs_post_comments", {
            select: "id,post_id,uid,user_email,user_name,content,created_at",
            filters,
            order: "created_at.desc",
            limit: 5000,
          });
          return rows.map(mapCommentRow);
        }
        throw error;
      }
    };

    if (!postIds) {
      return fetchRows([]);
    }
    const chunks = chunkIds(Array.from(new Set(postIds)));
    const batches = await Promise.all(
      chunks.map((batch) => fetchRows([["post_id", "in", `(${batch.join(",")})`]])),
    );
    return batches.flat();
  }

  async listFavoritesForPosts(postIds?: string[]): Promise<FavoriteRecord[]> {
    if (postIds && postIds.length === 0) return [];
    const fetchRows = async (filters: Filter[]) => {
      const rows = await pgSelect<PgFavoriteRow>("cs_post_favorites", {
        filters,
        order: "created_at.desc",
        limit: 5000,
      });
      return rows.map((row) => ({
        postId: row.post_id,
        uid: row.uid,
        sceneCategory: row.scene_category,
        styleCategory: row.style_category,
        note: row.note,
        snapshot: row.snapshot,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    };

    try {
      if (!postIds) {
        return await fetchRows([]);
      }
      const chunks = chunkIds(Array.from(new Set(postIds)));
      const batches = await Promise.all(
        chunks.map((batch) => fetchRows([["post_id", "in", `(${batch.join(",")})`]])),
      );
      return batches.flat();
    } catch (error) {
      if (isSchemaMissingError(error)) return [];
      throw error;
    }
  }

  async listEngagementEvents(
    options: { postIds?: string[]; eventTypes?: EngagementEventRecord["eventType"][] } = {},
  ): Promise<EngagementEventRecord[]> {
    if (options.postIds && options.postIds.length === 0) return [];
    if (options.eventTypes && options.eventTypes.length === 0) return [];

    const baseFilters: Filter[] = [];
    if (options.eventTypes && options.eventTypes.length > 0) {
      baseFilters.push(["event_type", "in", `(${options.eventTypes.join(",")})`]);
    }

    const fetchRows = async (filters: Filter[]) => {
      const rows = await pgSelect<PgEngagementRow>("cs_engagement_events", {
        filters,
        order: "created_at.desc",
        limit: 10000,
      });
      return rows.map((row) => ({
        id: row.id,
        postId: row.post_id,
        eventType: row.event_type,
        actorUid: row.actor_uid ?? null,
        dedupeKey: row.dedupe_key,
        metadata: row.metadata ?? null,
        createdAt: row.created_at,
      }));
    };

    try {
      if (!options.postIds) {
        return await fetchRows(baseFilters);
      }
      const chunks = chunkIds(Array.from(new Set(options.postIds)));
      const batches = await Promise.all(
        chunks.map((batch) => fetchRows([...baseFilters, ["post_id", "in", `(${batch.join(",")})`]])),
      );
      return batches.flat();
    } catch (error) {
      if (isSchemaMissingError(error)) return [];
      throw error;
    }
  }

  async listAllFollows(): Promise<FollowRecord[]> {
    try {
      const rows = await pgSelect<{ follower_uid: string; following_uid: string; created_at: string }>(
        "cs_user_follows",
        {
          order: "created_at.desc",
          limit: 5000,
        },
      );
      return rows.map((r) => ({
        followerUid: r.follower_uid,
        followingUid: r.following_uid,
        createdAt: r.created_at,
      }));
    } catch (error) {
      if (isSchemaMissingError(error)) return [];
      throw error;
    }
  }
}

function mapReportRow(row: PgReportRow): ReportRecord {
  return {
    id: row.id,
    reporterUid: row.reporter_uid,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    detail: row.detail ?? "",
    status: row.status,
    resolvedBy: row.resolved_by ?? null,
    resolutionNote: row.resolution_note ?? null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

function mapAppealRow(row: PgAppealRow): AppealRecord {
  return {
    id: row.id,
    postId: row.post_id,
    authorUid: row.author_uid,
    reason: row.reason,
    status: row.status,
    resolvedBy: row.resolved_by ?? null,
    resolutionNote: row.resolution_note ?? null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

function mapActionRow(row: PgActionRow): ModerationActionRecord {
  return {
    id: row.id,
    moderatorUid: row.moderator_uid,
    targetType: row.target_type,
    targetId: row.target_id,
    action: row.action,
    fromStatus: row.from_status ?? null,
    toStatus: row.to_status ?? null,
    reason: row.reason ?? "",
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
  };
}

function mapNotificationRow(row: PgNotificationRow): NotificationRecord {
  return {
    id: row.id,
    recipientUid: row.recipient_uid,
    actorUid: row.actor_uid,
    type: row.type,
    targetType: row.target_type,
    targetId: row.target_id,
    dedupeKey: row.dedupe_key,
    payload: row.payload ?? {},
    isRead: row.is_read,
    readAt: row.read_at ?? null,
    createdAt: row.created_at,
  };
}

function mapCreatorPersonaRow(row: PgCreatorPersonaRow): CreatorPersonaProfile {
  const rawPersona: Partial<CreatorPersona> = row.persona ?? {};
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: typeof row.description === "string" ? row.description : "",
    persona: {
      positioning: Array.isArray(rawPersona.positioning) ? rawPersona.positioning : [],
      customPositioning: rawPersona.customPositioning,
      audienceGoals: Array.isArray(rawPersona.audienceGoals) ? rawPersona.audienceGoals : [],
      customAudienceGoal: rawPersona.customAudienceGoal,
      visualPreferences: Array.isArray(rawPersona.visualPreferences) ? rawPersona.visualPreferences : [],
      customVisualPreference: rawPersona.customVisualPreference,
      compositionPreference: rawPersona.compositionPreference,
      copyTone: rawPersona.copyTone,
      copyLanguage: rawPersona.copyLanguage,
      copyLength: rawPersona.copyLength,
      commonWords: Array.isArray(rawPersona.commonWords) ? rawPersona.commonWords : [],
      forbiddenWords: Array.isArray(rawPersona.forbiddenWords) ? rawPersona.forbiddenWords : [],
      publishPlatforms: Array.isArray(rawPersona.publishPlatforms) ? rawPersona.publishPlatforms : [],
      defaultSpec: rawPersona.defaultSpec,
      defaultDisplayMode: rawPersona.defaultDisplayMode,
      updatedAt: rawPersona.updatedAt,
    },
    isDefault: row.is_default === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAdminAccountRow(row: PgAdminAccountRow): AdminAccountRecord {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    userId: row.user_id,
    isActive: row.is_active,
    failedLoginAttempts: Math.max(0, Number(row.failed_login_attempts ?? 0)),
    lockedUntil: row.locked_until ?? null,
    tokenVersion: Math.max(1, Number(row.token_version ?? 1)),
    lastLoginAt: row.last_login_at ?? null,
    passwordChangedAt: row.password_changed_at,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
