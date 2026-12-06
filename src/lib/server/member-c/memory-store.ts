import crypto from "node:crypto";
import {
  DEFAULT_PRIVACY_SETTINGS,
  type AdminAccountRecord,
  type AppealRecord,
  type BlockRecord,
  type CommunityCommentRecord,
  type CommunityPostRecord,
  type CreatorPersonaProfile,
  type DiagnosisSnapshot,
  type EngagementEventRecord,
  type FavoriteRecord,
  type FollowRecord,
  type ModerationActionRecord,
  type NotificationRecord,
  type ReportRecord,
  type UserAccountRecord,
} from "@/lib/member-c/types";
import type { CrossModuleCounts, MemberCStore, PostLikeRecord } from "./store";

export class InMemoryMemberCStore implements MemberCStore {
  users = new Map<string, UserAccountRecord>();
  diagnoses = new Map<string, DiagnosisSnapshot>();
  posts = new Map<string, CommunityPostRecord>();
  likes = new Map<string, PostLikeRecord>(); // `${postId}::${uid}`
  comments = new Map<string, CommunityCommentRecord>();
  favorites = new Map<string, FavoriteRecord>(); // `${postId}::${uid}`
  blocks = new Map<string, BlockRecord>(); // `${blockerUid}::${blockedUid}`
  reports = new Map<string, ReportRecord>();
  appeals = new Map<string, AppealRecord>();
  moderationActions: ModerationActionRecord[] = [];
  follows = new Map<string, FollowRecord>(); // `${followerUid}::${followingUid}`
  notifications = new Map<string, NotificationRecord>();
  engagementEvents = new Map<string, EngagementEventRecord>(); // `${postId}::${eventType}::${dedupeKey}`
  adminAccounts = new Map<string, AdminAccountRecord>();
  creatorPersonas = new Map<string, CreatorPersonaProfile>();
  crossModuleOverrides = new Map<string, CrossModuleCounts>();

  seedDiagnosis(uid: string, snapshot: DiagnosisSnapshot) {
    this.diagnoses.set(uid, snapshot);
  }

  setCrossModuleCounts(uid: string, counts: CrossModuleCounts) {
    this.crossModuleOverrides.set(uid, counts);
  }

  async getUser(uid: string): Promise<UserAccountRecord | null> {
    return this.users.get(uid) ?? null;
  }

  async getUsersByIds(uids: string[]): Promise<Map<string, UserAccountRecord>> {
    const map = new Map<string, UserAccountRecord>();
    for (const uid of uids) {
      const u = this.users.get(uid);
      if (u) map.set(uid, u);
    }
    return map;
  }

  async upsertUser(uid: string, patch: Partial<UserAccountRecord> & { email?: string }): Promise<UserAccountRecord> {
    const now = new Date().toISOString();
    const existing = this.users.get(uid);
    const next: UserAccountRecord = {
      userId: uid,
      email: patch.email ?? existing?.email ?? "",
      nickname: patch.nickname ?? existing?.nickname ?? "",
      bio: patch.bio ?? existing?.bio ?? "",
      avatarUrl: patch.avatarUrl ?? existing?.avatarUrl ?? "",
      role: patch.role ?? existing?.role ?? "user",
      legacyRole: patch.legacyRole !== undefined ? patch.legacyRole : existing?.legacyRole ?? null,
      onboardingCompleted: patch.onboardingCompleted ?? existing?.onboardingCompleted ?? false,
      personaSkipped: patch.personaSkipped ?? existing?.personaSkipped ?? false,
      activePersonaId:
        patch.activePersonaId !== undefined ? patch.activePersonaId : existing?.activePersonaId ?? null,
      profile: patch.profile !== undefined ? patch.profile : existing?.profile ?? null,
      persona: patch.persona !== undefined ? patch.persona : existing?.persona ?? null,
      privacySettings:
        patch.privacySettings ??
        existing?.privacySettings ?? {
          ...DEFAULT_PRIVACY_SETTINGS,
          publicFields: [...DEFAULT_PRIVACY_SETTINGS.publicFields],
        },
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.users.set(uid, next);
    return next;
  }

  async getLatestDiagnosis(uid: string): Promise<DiagnosisSnapshot | null> {
    return this.diagnoses.get(uid) ?? null;
  }

  async listPosts(options: { statuses?: string[]; uid?: string; limit?: number } = {}): Promise<CommunityPostRecord[]> {
    let list = Array.from(this.posts.values());
    if (options.uid) {
      list = list.filter((p) => p.uid === options.uid);
    }
    if (options.statuses && options.statuses.length > 0) {
      const set = new Set(options.statuses);
      list = list.filter((p) => set.has(p.status));
    }
    list = list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return typeof options.limit === "number" ? list.slice(0, options.limit) : list;
  }

  async getPostById(id: string): Promise<CommunityPostRecord | null> {
    return this.posts.get(id) ?? null;
  }

  async findPostByIdempotencyKey(uid: string, key: string): Promise<CommunityPostRecord | null> {
    for (const post of this.posts.values()) {
      if (post.uid === uid && post.idempotencyKey === key) {
        return post;
      }
    }
    return null;
  }

  async createPost(
    post: Omit<CommunityPostRecord, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<CommunityPostRecord> {
    if (post.idempotencyKey) {
      for (const existing of this.posts.values()) {
        if (existing.uid === post.uid && existing.idempotencyKey === post.idempotencyKey) {
          return existing;
        }
      }
    }
    const now = new Date().toISOString();
    const record: CommunityPostRecord = {
      ...post,
      id: post.id ?? crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.posts.set(record.id, record);
    return record;
  }

  async updatePost(id: string, patch: Partial<CommunityPostRecord>): Promise<CommunityPostRecord | null> {
    const existing = this.posts.get(id);
    if (!existing) return null;
    const next: CommunityPostRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.posts.set(id, next);
    return next;
  }

  async getLike(postId: string, uid: string): Promise<boolean> {
    return this.likes.has(`${postId}::${uid}`);
  }

  async getLikedPostIds(uid: string, postIds: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    for (const postId of postIds) {
      if (this.likes.has(`${postId}::${uid}`)) set.add(postId);
    }
    return set;
  }

  async countPostLikes(postId: string): Promise<number> {
    let count = 0;
    for (const like of this.likes.values()) {
      if (like.postId === postId) count += 1;
    }
    return count;
  }

  async setLike(postId: string, uid: string, email: string, liked: boolean): Promise<{ changed: boolean; count: number }> {
    const key = `${postId}::${uid}`;
    const had = this.likes.has(key);
    let changed = false;
    if (liked && !had) {
      this.likes.set(key, {
        postId,
        uid,
        email,
        createdAt: new Date().toISOString(),
      });
      changed = true;
    } else if (!liked && had) {
      this.likes.delete(key);
      changed = true;
    }
    const count = await this.countPostLikes(postId);
    await this.updatePost(postId, { likeCount: count });
    return { changed, count };
  }

  async listComments(postId: string): Promise<CommunityCommentRecord[]> {
    return Array.from(this.comments.values())
      .filter((c) => c.postId === postId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  async getCommentById(commentId: string): Promise<CommunityCommentRecord | null> {
    return this.comments.get(commentId) ?? null;
  }

  async createComment(
    comment: Omit<CommunityCommentRecord, "id" | "createdAt" | "updatedAt">,
  ): Promise<CommunityCommentRecord> {
    const now = new Date().toISOString();
    const record: CommunityCommentRecord = {
      ...comment,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.comments.set(record.id, record);
    const count = await this.countPublishedComments(comment.postId);
    await this.updatePost(comment.postId, { commentCount: count });
    return record;
  }

  async updateComment(
    commentId: string,
    patch: Partial<CommunityCommentRecord>,
  ): Promise<CommunityCommentRecord | null> {
    const existing = this.comments.get(commentId);
    if (!existing) return null;
    const next: CommunityCommentRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.comments.set(commentId, next);
    const count = await this.countPublishedComments(next.postId);
    await this.updatePost(next.postId, { commentCount: count });
    return next;
  }

  async countPublishedComments(postId: string): Promise<number> {
    let count = 0;
    for (const comment of this.comments.values()) {
      if (comment.postId === postId && comment.status === "published") count += 1;
    }
    return count;
  }

  async getFavorite(postId: string, uid: string): Promise<FavoriteRecord | null> {
    return this.favorites.get(`${postId}::${uid}`) ?? null;
  }

  async getFavoritedPostIds(uid: string, postIds: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    for (const postId of postIds) {
      if (this.favorites.has(`${postId}::${uid}`)) set.add(postId);
    }
    return set;
  }

  async listUserFavorites(uid: string): Promise<FavoriteRecord[]> {
    return Array.from(this.favorites.values())
      .filter((f) => f.uid === uid)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async countPostFavorites(postId: string): Promise<number> {
    let count = 0;
    for (const fav of this.favorites.values()) {
      if (fav.postId === postId) count += 1;
    }
    return count;
  }

  async setFavorite(
    fav: Omit<FavoriteRecord, "createdAt" | "updatedAt">,
  ): Promise<{ created: boolean; record: FavoriteRecord; count: number }> {
    const key = `${fav.postId}::${fav.uid}`;
    const existing = this.favorites.get(key);
    const now = new Date().toISOString();
    const record: FavoriteRecord = {
      ...fav,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.favorites.set(key, record);
    const count = await this.countPostFavorites(fav.postId);
    await this.updatePost(fav.postId, { favoriteCount: count });
    return { created: !existing, record, count };
  }

  async removeFavorite(postId: string, uid: string): Promise<{ removed: boolean; count: number }> {
    const removed = this.favorites.delete(`${postId}::${uid}`);
    const count = await this.countPostFavorites(postId);
    await this.updatePost(postId, { favoriteCount: count });
    return { removed, count };
  }

  async listBlocksForUser(uid: string): Promise<BlockRecord[]> {
    return Array.from(this.blocks.values()).filter((b) => b.blockerUid === uid);
  }

  async listAllBlocksInvolving(uid: string): Promise<BlockRecord[]> {
    return Array.from(this.blocks.values()).filter((b) => b.blockerUid === uid || b.blockedUid === uid);
  }

  async addBlock(blockerUid: string, blockedUid: string): Promise<void> {
    const key = `${blockerUid}::${blockedUid}`;
    if (!this.blocks.has(key)) {
      this.blocks.set(key, { blockerUid, blockedUid, createdAt: new Date().toISOString() });
    }
  }

  async removeBlock(blockerUid: string, blockedUid: string): Promise<void> {
    this.blocks.delete(`${blockerUid}::${blockedUid}`);
  }

  async findOpenReport(
    reporterUid: string,
    targetType: ReportRecord["targetType"],
    targetId: string,
  ): Promise<ReportRecord | null> {
    for (const r of this.reports.values()) {
      if (r.reporterUid === reporterUid && r.targetType === targetType && r.targetId === targetId && r.status === "open") {
        return r;
      }
    }
    return null;
  }

  async createReport(report: Omit<ReportRecord, "id" | "createdAt">): Promise<ReportRecord> {
    const record: ReportRecord = {
      ...report,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.reports.set(record.id, record);
    return record;
  }

  async getReportById(id: string): Promise<ReportRecord | null> {
    return this.reports.get(id) ?? null;
  }

  async listReports(status?: ReportRecord["status"]): Promise<ReportRecord[]> {
    let list = Array.from(this.reports.values());
    if (status) list = list.filter((r) => r.status === status);
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async updateReport(id: string, patch: Partial<ReportRecord>): Promise<ReportRecord | null> {
    const existing = this.reports.get(id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    this.reports.set(id, next);
    return next;
  }

  async createAppeal(appeal: Omit<AppealRecord, "id" | "createdAt">): Promise<AppealRecord> {
    const record: AppealRecord = {
      ...appeal,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.appeals.set(record.id, record);
    return record;
  }

  async getAppealById(id: string): Promise<AppealRecord | null> {
    return this.appeals.get(id) ?? null;
  }

  async listAppeals(options: { authorUid?: string; status?: AppealRecord["status"] } = {}): Promise<AppealRecord[]> {
    let list = Array.from(this.appeals.values());
    if (options.authorUid) list = list.filter((a) => a.authorUid === options.authorUid);
    if (options.status) list = list.filter((a) => a.status === options.status);
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async updateAppeal(id: string, patch: Partial<AppealRecord>): Promise<AppealRecord | null> {
    const existing = this.appeals.get(id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    this.appeals.set(id, next);
    return next;
  }

  async createModerationAction(
    action: Omit<ModerationActionRecord, "id" | "createdAt">,
  ): Promise<ModerationActionRecord> {
    const record: ModerationActionRecord = {
      ...action,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.moderationActions.unshift(record);
    return record;
  }

  async listModerationActions(limit = 50): Promise<ModerationActionRecord[]> {
    return this.moderationActions.slice(0, limit);
  }

  async isFollowing(followerUid: string, followingUid: string): Promise<boolean> {
    return this.follows.has(`${followerUid}::${followingUid}`);
  }

  async listFollowing(followerUid: string): Promise<FollowRecord[]> {
    return Array.from(this.follows.values()).filter((f) => f.followerUid === followerUid);
  }

  async countFollowers(followingUid: string): Promise<number> {
    let count = 0;
    for (const f of this.follows.values()) {
      if (f.followingUid === followingUid) count += 1;
    }
    return count;
  }

  async countFollowing(followerUid: string): Promise<number> {
    return (await this.listFollowing(followerUid)).length;
  }

  async setFollow(followerUid: string, followingUid: string, follow: boolean): Promise<boolean> {
    const key = `${followerUid}::${followingUid}`;
    const has = this.follows.has(key);
    if (follow && !has) {
      this.follows.set(key, { followerUid, followingUid, createdAt: new Date().toISOString() });
      return true;
    }
    if (!follow && has) {
      this.follows.delete(key);
      return true;
    }
    return false;
  }

  async createNotification(
    notification: Omit<NotificationRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; record: NotificationRecord | null }> {
    for (const item of this.notifications.values()) {
      if (item.recipientUid === notification.recipientUid && item.dedupeKey === notification.dedupeKey) {
        return { created: false, record: item };
      }
    }
    const record: NotificationRecord = {
      ...notification,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.notifications.set(record.id, record);
    return { created: true, record };
  }

  async listNotifications(recipientUid: string, limit = 50): Promise<NotificationRecord[]> {
    return Array.from(this.notifications.values())
      .filter((n) => n.recipientUid === recipientUid)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  async markNotificationsRead(recipientUid: string, notificationIds?: string[]): Promise<number> {
    const idSet = notificationIds?.length ? new Set(notificationIds) : null;
    let count = 0;
    const now = new Date().toISOString();
    for (const n of this.notifications.values()) {
      if (n.recipientUid === recipientUid && !n.isRead && (!idSet || idSet.has(n.id))) {
        n.isRead = true;
        n.readAt = now;
        count += 1;
      }
    }
    return count;
  }

  async recordEngagementEvent(
    event: Omit<EngagementEventRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; count: number }> {
    const key = `${event.postId}::${event.eventType}::${event.dedupeKey}`;
    let created = false;
    if (!this.engagementEvents.has(key)) {
      this.engagementEvents.set(key, {
        ...event,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      });
      created = true;
    }
    const count = await this.countEngagementEvents(event.postId, event.eventType);
    if (event.eventType === "view") {
      await this.updatePost(event.postId, { viewCount: count });
    } else {
      await this.updatePost(event.postId, { recreationCount: count });
    }
    return { created, count };
  }

  async countEngagementEvents(
    postId: string,
    eventType: EngagementEventRecord["eventType"],
  ): Promise<number> {
    let count = 0;
    for (const e of this.engagementEvents.values()) {
      if (e.postId === postId && e.eventType === eventType) count += 1;
    }
    return count;
  }

  async getCrossModuleCounts(uid: string): Promise<CrossModuleCounts> {
    return (
      this.crossModuleOverrides.get(uid) ?? {
        wardrobeCount: 0,
        diagnosisCount: 0,
        outfitCount: 0,
      }
    );
  }

  async getAdminAccountByUsername(username: string): Promise<AdminAccountRecord | null> {
    const normalized = username.trim().toLowerCase();
    for (const acc of this.adminAccounts.values()) {
      if (acc.username.toLowerCase() === normalized) return acc;
    }
    return null;
  }

  async getAdminAccountByUserId(userId: string): Promise<AdminAccountRecord | null> {
    for (const acc of this.adminAccounts.values()) {
      if (acc.userId === userId) return acc;
    }
    return null;
  }

  async getAdminAccountById(id: string): Promise<AdminAccountRecord | null> {
    return this.adminAccounts.get(id) ?? null;
  }

  async listAdminAccounts(): Promise<AdminAccountRecord[]> {
    return Array.from(this.adminAccounts.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  async createAdminAccount(
    input: Omit<AdminAccountRecord, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<AdminAccountRecord> {
    const now = new Date().toISOString();
    const record: AdminAccountRecord = {
      ...input,
      username: input.username.trim().toLowerCase(),
      id: input.id ?? crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.adminAccounts.set(record.id, record);
    return record;
  }

  async updateAdminAccount(id: string, patch: Partial<AdminAccountRecord>): Promise<AdminAccountRecord | null> {
    const existing = this.adminAccounts.get(id);
    if (!existing) return null;
    const next: AdminAccountRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.adminAccounts.set(id, next);
    return next;
  }

  async listCreatorPersonas(uid: string): Promise<CreatorPersonaProfile[]> {
    return Array.from(this.creatorPersonas.values())
      .filter((item) => item.userId === uid)
      .sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }

  async getCreatorPersonaById(id: string): Promise<CreatorPersonaProfile | null> {
    return this.creatorPersonas.get(id) ?? null;
  }

  async createCreatorPersona(
    input: Omit<CreatorPersonaProfile, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<CreatorPersonaProfile> {
    const now = new Date().toISOString();
    const record: CreatorPersonaProfile = {
      ...input,
      id: input.id ?? crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.creatorPersonas.set(record.id, record);
    return record;
  }

  async updateCreatorPersona(
    id: string,
    patch: Partial<CreatorPersonaProfile>,
  ): Promise<CreatorPersonaProfile | null> {
    const existing = this.creatorPersonas.get(id);
    if (!existing) return null;
    const next: CreatorPersonaProfile = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.creatorPersonas.set(id, next);
    return next;
  }

  async deleteCreatorPersona(id: string): Promise<boolean> {
    return this.creatorPersonas.delete(id);
  }

  async clearDefaultCreatorPersona(uid: string, exceptId?: string): Promise<void> {
    const now = new Date().toISOString();
    for (const [id, item] of this.creatorPersonas.entries()) {
      if (item.userId === uid && item.isDefault && id !== exceptId) {
        this.creatorPersonas.set(id, { ...item, isDefault: false, updatedAt: now });
      }
    }
  }

  async listUsers(): Promise<UserAccountRecord[]> {
    return Array.from(this.users.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  async listLikesForPosts(postIds?: string[]): Promise<PostLikeRecord[]> {
    const filterSet = postIds ? new Set(postIds) : null;
    if (filterSet && filterSet.size === 0) return [];
    const list = Array.from(this.likes.values());
    return filterSet ? list.filter((l) => filterSet.has(l.postId)) : list;
  }

  async listCommentsForPosts(postIds?: string[]): Promise<CommunityCommentRecord[]> {
    const filterSet = postIds ? new Set(postIds) : null;
    if (filterSet && filterSet.size === 0) return [];
    const list = Array.from(this.comments.values());
    return filterSet ? list.filter((c) => filterSet.has(c.postId)) : list;
  }

  async listFavoritesForPosts(postIds?: string[]): Promise<FavoriteRecord[]> {
    const filterSet = postIds ? new Set(postIds) : null;
    if (filterSet && filterSet.size === 0) return [];
    const list = Array.from(this.favorites.values());
    return filterSet ? list.filter((f) => filterSet.has(f.postId)) : list;
  }

  async listEngagementEvents(
    options: { postIds?: string[]; eventTypes?: EngagementEventRecord["eventType"][] } = {},
  ): Promise<EngagementEventRecord[]> {
    const postSet = options.postIds ? new Set(options.postIds) : null;
    if (postSet && postSet.size === 0) return [];
    const typeSet = options.eventTypes ? new Set(options.eventTypes) : null;
    if (typeSet && typeSet.size === 0) return [];
    return Array.from(this.engagementEvents.values()).filter((e) => {
      if (postSet && !postSet.has(e.postId)) return false;
      if (typeSet && !typeSet.has(e.eventType)) return false;
      return true;
    });
  }

  async listAllFollows(): Promise<FollowRecord[]> {
    return Array.from(this.follows.values());
  }
}
