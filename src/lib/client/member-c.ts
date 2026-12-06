"use client";

import type {
  AnalyticsTimeRange,
  AppealRecord,
  BlockRecord,
  CommunityFeedQuery,
  CreatorPersona,
  CreatorPersonaItemDTO,
  FavoriteDTO,
  FollowRecord,
  ModerationActionRecord,
  NotificationRecord,
  OutfitSnapshotItem,
  PersonalCenterDashboardDTO,
  PersonalWorksStatsDTO,
  PostMediaItem,
  PostSourceType,
  PrivacySettings,
  PublicCommentDTO,
  PublicPostDTO,
  PublicUserProfileDTO,
  RecreationAuthorizationDTO,
  ReportRecord,
  UserRole,
} from "@/lib/member-c/types";
import { apiJson, deleteJson, patchJson, postJson, putJson } from "./api";

export interface MeAccountSummary {
  uid: string;
  email: string;
  nickname: string;
  bio: string;
  avatarUrl: string | null;
  role: UserRole;
  legacyRole: string | null;
  onboardingCompleted: boolean;
  personaSkipped: boolean;
  canPublish: boolean;
  canCreate: boolean;
  latestSeason: string | null;
  seasonUncertain: boolean;
}

export async function fetchMe(): Promise<MeAccountSummary> {
  const res = await apiJson<{ success: boolean; user: MeAccountSummary }>("/api/me");
  return res.user;
}

export async function patchMyProfile(payload: {
  nickname?: string;
  bio?: string;
  avatarUrl?: string;
  personaSkipped?: boolean;
  onboardingCompleted?: boolean;
}) {
  return patchJson<{ success: boolean; profile: unknown }>("/api/me/profile", payload);
}

export interface PersonaPayload {
  aestheticArchive: {
    seasonType: string | null;
    diagnosisStatus: string | null;
    seasonUncertain: boolean;
    seasonNotice: string;
    colorPalette: string[];
    styleProfile: unknown;
  };
  persona: CreatorPersona;
  privacySettings: PrivacySettings;
  personaSkipped: boolean;
  onboardingCompleted: boolean;
  multiPersonaSupported: boolean;
  c10Status: string;
  activePersonaId?: string | null;
  defaultPersonaId?: string | null;
  personas?: CreatorPersonaItemDTO[];
}

export interface MyPersonasOverview {
  aestheticArchive: PersonaPayload["aestheticArchive"];
  personas: CreatorPersonaItemDTO[];
  activePersonaId: string | null;
  defaultPersonaId: string | null;
  privacySettings: PrivacySettings;
  personaSkipped: boolean;
  multiPersonaStorageReady: boolean;
  maxPersonas: number;
}

export async function fetchMyPersona(): Promise<PersonaPayload> {
  return apiJson<PersonaPayload>("/api/me/persona");
}

export async function saveMyPersona(payload: {
  personaSkipped?: boolean;
  persona?: Partial<CreatorPersona>;
  privacySettings?: PrivacySettings;
}) {
  return putJson<{ success: boolean; persona: CreatorPersona; privacySettings: PrivacySettings }>(
    "/api/me/persona",
    payload,
  );
}

export async function fetchCommunityFeed(query: Partial<CommunityFeedQuery>) {
  const params = new URLSearchParams();
  if (query.feed) params.set("feed", query.feed);
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.author) params.set("author", query.author);
  if (query.tag) params.set("tag", query.tag);
  if (query.color) params.set("color", query.color);
  if (query.season) params.set("season", query.season);
  if (query.scene) params.set("scene", query.scene);
  if (query.style) params.set("style", query.style);
  if (query.aiOnly) params.set("aiOnly", "true");
  if (typeof query.cursor === "number") params.set("cursor", String(query.cursor));
  if (typeof query.limit === "number") params.set("limit", String(query.limit));

  return apiJson<{
    success: boolean;
    posts: PublicPostDTO[];
    total: number;
    nextCursor: number | null;
    viewerSeason: string | null;
    feedNotice: string | null;
  }>(`/api/community/posts?${params.toString()}`);
}

export async function submitCommunityPost(payload: {
  title?: string;
  content: string;
  media: PostMediaItem[];
  adaptedSeasons?: string[];
  colorPalette?: string[];
  tags: string[];
  scenes?: string[];
  styles?: string[];
  outfitItems?: OutfitSnapshotItem[];
  sourceType: PostSourceType;
  sourceId?: string;
  sourceVersion?: string;
  isAiGenerated: boolean;
  aiLabel?: string;
  allowRecreation: boolean;
  userConfirmed: boolean;
  idempotencyKey?: string;
}) {
  return postJson<{ success: boolean; id: string; post: PublicPostDTO; deduplicated: boolean }>(
    "/api/community/posts",
    payload,
  );
}

export async function fetchPostDetail(postId: string, options?: { adminPreview?: boolean }) {
  const init: RequestInit | undefined = options?.adminPreview
    ? {
        headers: { "X-Admin-Context": "1" },
        credentials: "include",
        cache: "no-store",
      }
    : undefined;
  const res = await apiJson<{ success: boolean; post: PublicPostDTO }>(
    `/api/community/posts/${encodeURIComponent(postId)}`,
    init,
  );
  return res.post;
}

export async function updatePostByAuthor(
  postId: string,
  payload: {
    title?: string;
    content?: string;
    adaptedSeasons?: string[];
    colorPalette?: string[];
    tags?: string[];
    scenes?: string[];
    styles?: string[];
    allowRecreation?: boolean;
    visibility?: "hidden" | "visible";
  },
) {
  const res = await patchJson<{ success: boolean; post: PublicPostDTO }>(
    `/api/community/posts/${encodeURIComponent(postId)}`,
    payload,
  );
  return res.post;
}

export async function deletePostByAuthor(postId: string) {
  return deleteJson<{ success: boolean; id: string; status: string }>(
    `/api/community/posts/${encodeURIComponent(postId)}`,
  );
}

export async function setPostLike(postId: string, liked: boolean) {
  if (liked) {
    return putJson<{ success: boolean; liked: boolean; likeCount: number }>(
      `/api/community/posts/${encodeURIComponent(postId)}/like`,
      {},
    );
  }
  return deleteJson<{ success: boolean; liked: boolean; likeCount: number }>(
    `/api/community/posts/${encodeURIComponent(postId)}/like`,
  );
}

export async function fetchPostComments(
  postId: string,
  cursor = 0,
  limit = 20,
  options?: { adminPreview?: boolean },
) {
  const init: RequestInit | undefined = options?.adminPreview
    ? {
        headers: { "X-Admin-Context": "1" },
        credentials: "include",
        cache: "no-store",
      }
    : undefined;
  return apiJson<{
    success: boolean;
    comments: PublicCommentDTO[];
    total: number;
    nextCursor: number | null;
  }>(`/api/community/posts/${encodeURIComponent(postId)}/comments?cursor=${cursor}&limit=${limit}`, init);
}

export async function createPostComment(postId: string, content: string, parentId?: string | null) {
  const res = await postJson<{ success: boolean; id: string; comment: PublicCommentDTO }>(
    `/api/community/posts/${encodeURIComponent(postId)}/comments`,
    { content, ...(parentId ? { parentId } : {}) },
  );
  return res.comment;
}

export async function deletePostComment(postId: string, commentId: string) {
  return deleteJson<{ success: boolean; id: string }>(
    `/api/community/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
  );
}

export async function setPostFavorite(
  postId: string,
  favorited: boolean,
  options?: { sceneCategory?: string; styleCategory?: string; note?: string },
) {
  if (favorited) {
    return putJson<{ success: boolean; favorited: boolean; favoriteCount: number }>(
      `/api/community/posts/${encodeURIComponent(postId)}/favorite`,
      options ?? {},
    );
  }
  return deleteJson<{ success: boolean; favorited: boolean; favoriteCount: number }>(
    `/api/community/posts/${encodeURIComponent(postId)}/favorite`,
  );
}

export async function fetchMyFavorites(filters?: { scene?: string; style?: string }) {
  const params = new URLSearchParams();
  if (filters?.scene) params.set("scene", filters.scene);
  if (filters?.style) params.set("style", filters.style);
  const res = await apiJson<{ success: boolean; favorites: FavoriteDTO[] }>(
    `/api/me/favorites${params.toString() ? `?${params.toString()}` : ""}`,
  );
  return res.favorites;
}

export async function fetchMyPosts() {
  const res = await apiJson<{ success: boolean; posts: PublicPostDTO[] }>("/api/me/posts");
  return res.posts;
}

export async function fetchPublicUserProfile(uid: string) {
  return apiJson<{ success: boolean; profile: PublicUserProfileDTO; posts: PublicPostDTO[] }>(
    `/api/community/users/${encodeURIComponent(uid)}`,
  );
}

export async function setFollowUser(uid: string, follow: boolean) {
  if (follow) {
    return putJson<{ success: boolean; following: boolean; followerCount: number }>(
      `/api/community/users/${encodeURIComponent(uid)}/follow`,
      {},
    );
  }
  return deleteJson<{ success: boolean; following: boolean; followerCount: number }>(
    `/api/community/users/${encodeURIComponent(uid)}/follow`,
  );
}

export async function fetchMyFollowing() {
  const res = await apiJson<{ success: boolean; following: FollowRecord[] }>("/api/me/following");
  return res.following;
}

export async function setBlockUser(targetUserId: string, block: boolean) {
  if (block) {
    return putJson<{ success: boolean; targetUserId: string; blocked: boolean }>(
      `/api/me/blocks/${encodeURIComponent(targetUserId)}`,
      {},
    );
  }
  return deleteJson<{ success: boolean; targetUserId: string; blocked: boolean }>(
    `/api/me/blocks/${encodeURIComponent(targetUserId)}`,
  );
}

export async function fetchMyBlocks() {
  const res = await apiJson<{ success: boolean; blocks: BlockRecord[] }>("/api/me/blocks");
  return res.blocks;
}

export async function submitReport(payload: {
  targetType: "post" | "comment" | "user";
  targetId: string;
  reason: string;
  detail?: string;
}) {
  return postJson<{ success: boolean; report: ReportRecord }>("/api/community/reports", payload);
}

export async function submitAppeal(payload: { postId: string; reason: string }) {
  return postJson<{ success: boolean; appeal: AppealRecord }>("/api/me/appeals", payload);
}

export async function fetchMyAppeals() {
  const res = await apiJson<{ success: boolean; appeals: AppealRecord[] }>("/api/me/appeals");
  return res.appeals;
}

export async function fetchRecreationAuthorization(postId: string) {
  const res = await apiJson<{ success: boolean; recreation: RecreationAuthorizationDTO }>(
    `/api/community/posts/${encodeURIComponent(postId)}/recreation`,
  );
  return res.recreation;
}

export async function fetchModerationQueue() {
  return apiJson<{
    success: boolean;
    pendingPosts: PublicPostDTO[];
    flaggedPosts: PublicPostDTO[];
    openReports: ReportRecord[];
    openAppeals: AppealRecord[];
    recentActions: ModerationActionRecord[];
  }>("/api/community/moderation/queue");
}

export async function reviewPostByModerator(
  postId: string,
  decision: "approve" | "reject" | "remove" | "restore",
  reason: string,
) {
  return postJson<{ success: boolean; post: PublicPostDTO }>(
    `/api/community/moderation/posts/${encodeURIComponent(postId)}/review`,
    { decision, reason },
  );
}

export async function resolveReportByModerator(
  reportId: string,
  decision: "dismiss" | "remove_target",
  note: string,
) {
  return postJson<{ success: boolean; report: ReportRecord }>(
    `/api/community/moderation/reports/${encodeURIComponent(reportId)}/resolve`,
    { decision, note },
  );
}

export async function resolveAppealByModerator(
  appealId: string,
  decision: "approve" | "reject",
  note: string,
) {
  return postJson<{ success: boolean; appeal: AppealRecord }>(
    `/api/community/moderation/appeals/${encodeURIComponent(appealId)}/resolve`,
    { decision, note },
  );
}

export async function fetchPersonalDashboard() {
  const res = await apiJson<{ success: boolean; dashboard: PersonalCenterDashboardDTO }>(
    "/api/me/dashboard",
  );
  return res.dashboard;
}

export async function fetchMyNotifications() {
  return apiJson<{ success: boolean; notifications: NotificationRecord[]; unreadCount: number }>(
    "/api/me/notifications",
  );
}

export async function markNotificationsRead(payload: { notificationIds?: string[]; markAll?: boolean }) {
  return postJson<{ success: boolean; markedCount: number }>("/api/me/notifications/read", payload);
}

export async function fetchMyWorksStats(options: { range?: AnalyticsTimeRange; postId?: string } = {}) {
  const params = new URLSearchParams();
  if (options.range) params.set("range", options.range);
  if (options.postId) params.set("postId", options.postId);
  const qs = params.toString();
  const res = await apiJson<{ success: boolean; stats: PersonalWorksStatsDTO }>(
    `/api/me/stats${qs ? `?${qs}` : ""}`,
  );
  return res.stats;
}

export async function fetchMyPersonas(): Promise<MyPersonasOverview> {
  return apiJson<MyPersonasOverview>("/api/me/personas");
}

export async function createMyPersona(payload: {
  name: string;
  description?: string;
  persona: Partial<CreatorPersona>;
  isDefault?: boolean;
  setActive?: boolean;
}) {
  return postJson<{
    success: boolean;
    persona: CreatorPersonaItemDTO;
    activePersonaId: string | null;
    defaultPersonaId: string | null;
  }>("/api/me/personas", payload);
}

export async function updateMyPersona(
  id: string,
  payload: {
    name?: string;
    description?: string;
    persona?: Partial<CreatorPersona>;
    isDefault?: boolean;
    setActive?: boolean;
  },
) {
  return patchJson<{
    success: boolean;
    persona: CreatorPersonaItemDTO;
    activePersonaId: string | null;
  }>(`/api/me/personas/${encodeURIComponent(id)}`, payload);
}

export async function deleteMyPersona(id: string) {
  return deleteJson<{
    success: boolean;
    deletedId: string;
    remainingCount: number;
    activePersonaId: string | null;
    defaultPersonaId: string | null;
  }>(`/api/me/personas/${encodeURIComponent(id)}`);
}

export async function selectMyPersona(id: string) {
  return postJson<{
    success: boolean;
    persona: CreatorPersonaItemDTO;
    activePersonaId: string;
  }>(`/api/me/personas/${encodeURIComponent(id)}/select`, {});
}

export async function setDefaultMyPersona(id: string) {
  return postJson<{
    success: boolean;
    persona: CreatorPersonaItemDTO;
    defaultPersonaId: string;
  }>(`/api/me/personas/${encodeURIComponent(id)}/default`, {});
}
