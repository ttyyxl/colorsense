import type {
  AdminAccountRecord,
  AppealRecord,
  BlockRecord,
  CommunityCommentRecord,
  CommunityPostRecord,
  CreatorPersonaProfile,
  DiagnosisSnapshot,
  EngagementEventRecord,
  FavoriteRecord,
  FollowRecord,
  ModerationActionRecord,
  NotificationRecord,
  ReportRecord,
  UserAccountRecord,
} from "@/lib/member-c/types";

export interface PostLikeRecord {
  postId: string;
  uid: string;
  email: string;
  createdAt: string;
}

export interface CrossModuleCounts {
  wardrobeCount?: number;
  diagnosisCount?: number;
  outfitCount?: number;
  wardrobeError?: string;
  diagnosisError?: string;
  outfitError?: string;
}

export interface MemberCStore {
  getUser(uid: string): Promise<UserAccountRecord | null>;
  getUsersByIds(uids: string[]): Promise<Map<string, UserAccountRecord>>;
  upsertUser(uid: string, patch: Partial<UserAccountRecord> & { email?: string }): Promise<UserAccountRecord>;
  getLatestDiagnosis(uid: string): Promise<DiagnosisSnapshot | null>;

  listPosts(options?: { statuses?: string[]; uid?: string; limit?: number }): Promise<CommunityPostRecord[]>;
  getPostById(id: string): Promise<CommunityPostRecord | null>;
  findPostByIdempotencyKey(uid: string, key: string): Promise<CommunityPostRecord | null>;
  createPost(post: Omit<CommunityPostRecord, "id" | "createdAt" | "updatedAt"> & { id?: string }): Promise<CommunityPostRecord>;
  updatePost(id: string, patch: Partial<CommunityPostRecord>): Promise<CommunityPostRecord | null>;

  getLike(postId: string, uid: string): Promise<boolean>;
  getLikedPostIds(uid: string, postIds: string[]): Promise<Set<string>>;
  setLike(postId: string, uid: string, email: string, liked: boolean): Promise<{ changed: boolean; count: number }>;
  countPostLikes(postId: string): Promise<number>;

  listComments(postId: string): Promise<CommunityCommentRecord[]>;
  getCommentById(commentId: string): Promise<CommunityCommentRecord | null>;
  createComment(comment: Omit<CommunityCommentRecord, "id" | "createdAt" | "updatedAt">): Promise<CommunityCommentRecord>;
  updateComment(commentId: string, patch: Partial<CommunityCommentRecord>): Promise<CommunityCommentRecord | null>;
  countPublishedComments(postId: string): Promise<number>;

  getFavorite(postId: string, uid: string): Promise<FavoriteRecord | null>;
  getFavoritedPostIds(uid: string, postIds: string[]): Promise<Set<string>>;
  listUserFavorites(uid: string): Promise<FavoriteRecord[]>;
  setFavorite(
    fav: Omit<FavoriteRecord, "createdAt" | "updatedAt">,
  ): Promise<{ created: boolean; record: FavoriteRecord; count: number }>;
  removeFavorite(postId: string, uid: string): Promise<{ removed: boolean; count: number }>;
  countPostFavorites(postId: string): Promise<number>;

  listBlocksForUser(uid: string): Promise<BlockRecord[]>;
  listAllBlocksInvolving(uid: string): Promise<BlockRecord[]>;
  addBlock(blockerUid: string, blockedUid: string): Promise<void>;
  removeBlock(blockerUid: string, blockedUid: string): Promise<void>;

  createReport(report: Omit<ReportRecord, "id" | "createdAt">): Promise<ReportRecord>;
  findOpenReport(reporterUid: string, targetType: ReportRecord["targetType"], targetId: string): Promise<ReportRecord | null>;
  getReportById(id: string): Promise<ReportRecord | null>;
  listReports(status?: ReportRecord["status"]): Promise<ReportRecord[]>;
  updateReport(id: string, patch: Partial<ReportRecord>): Promise<ReportRecord | null>;

  createAppeal(appeal: Omit<AppealRecord, "id" | "createdAt">): Promise<AppealRecord>;
  getAppealById(id: string): Promise<AppealRecord | null>;
  listAppeals(options?: { authorUid?: string; status?: AppealRecord["status"] }): Promise<AppealRecord[]>;
  updateAppeal(id: string, patch: Partial<AppealRecord>): Promise<AppealRecord | null>;

  createModerationAction(action: Omit<ModerationActionRecord, "id" | "createdAt">): Promise<ModerationActionRecord>;
  listModerationActions(limit?: number): Promise<ModerationActionRecord[]>;

  isFollowing(followerUid: string, followingUid: string): Promise<boolean>;
  listFollowing(followerUid: string): Promise<FollowRecord[]>;
  countFollowers(followingUid: string): Promise<number>;
  countFollowing(followerUid: string): Promise<number>;
  setFollow(followerUid: string, followingUid: string, follow: boolean): Promise<boolean>;

  createNotification(
    notification: Omit<NotificationRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; record: NotificationRecord | null }>;
  listNotifications(recipientUid: string, limit?: number): Promise<NotificationRecord[]>;
  markNotificationsRead(recipientUid: string, notificationIds?: string[]): Promise<number>;

  recordEngagementEvent(
    event: Omit<EngagementEventRecord, "id" | "createdAt">,
  ): Promise<{ created: boolean; count: number }>;
  countEngagementEvents(postId: string, eventType: EngagementEventRecord["eventType"]): Promise<number>;

  getCrossModuleCounts(uid: string): Promise<CrossModuleCounts>;

  getAdminAccountByUsername(username: string): Promise<AdminAccountRecord | null>;
  getAdminAccountByUserId(userId: string): Promise<AdminAccountRecord | null>;
  getAdminAccountById(id: string): Promise<AdminAccountRecord | null>;
  listAdminAccounts(): Promise<AdminAccountRecord[]>;
  createAdminAccount(
    input: Omit<AdminAccountRecord, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<AdminAccountRecord>;
  updateAdminAccount(id: string, patch: Partial<AdminAccountRecord>): Promise<AdminAccountRecord | null>;

  // C10: 多套人设管理
  listCreatorPersonas(uid: string): Promise<CreatorPersonaProfile[]>;
  getCreatorPersonaById(id: string): Promise<CreatorPersonaProfile | null>;
  createCreatorPersona(
    input: Omit<CreatorPersonaProfile, "id" | "createdAt" | "updatedAt"> & { id?: string },
  ): Promise<CreatorPersonaProfile>;
  updateCreatorPersona(id: string, patch: Partial<CreatorPersonaProfile>): Promise<CreatorPersonaProfile | null>;
  deleteCreatorPersona(id: string): Promise<boolean>;
  clearDefaultCreatorPersona(uid: string, exceptId?: string): Promise<void>;

  // C10: 真实带时间戳统计查询
  listUsers(): Promise<UserAccountRecord[]>;
  listLikesForPosts(postIds?: string[]): Promise<PostLikeRecord[]>;
  listCommentsForPosts(postIds?: string[]): Promise<CommunityCommentRecord[]>;
  listFavoritesForPosts(postIds?: string[]): Promise<FavoriteRecord[]>;
  listEngagementEvents(options?: {
    postIds?: string[];
    eventTypes?: EngagementEventRecord["eventType"][];
  }): Promise<EngagementEventRecord[]>;
  listAllFollows(): Promise<FollowRecord[]>;
}
