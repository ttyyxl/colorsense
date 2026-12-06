import type { SeasonType } from "@/lib/seasons";
import type { UserStyleProfile } from "@/lib/user-profile-types";

export type UserRole = "user" | "moderator" | "admin";

export type PostStatus =
  | "pending_review"
  | "published"
  | "rejected"
  | "hidden"
  | "removed"
  | "deleted";

export type PostSourceType = "manual" | "ai_draft" | "canvas_snapshot" | "legacy";

export type FeedTab = "recommended" | "same_season" | "latest" | "hot" | "following";

export type ReportTargetType = "post" | "comment" | "user";
export type ReportStatus = "open" | "dismissed" | "actioned";
export type AppealStatus = "open" | "approved" | "rejected";
export type CommentStatus = "published" | "deleted" | "removed";
export type NotificationType = "like" | "comment" | "reply" | "follow" | "moderation";

export type PublicProfileField =
  | "bio"
  | "seasonType"
  | "colorPalette"
  | "positioning"
  | "visualPreferences"
  | "stats";

export interface CreatorPersona {
  positioning: string[];
  customPositioning?: string;
  audienceGoals: string[];
  customAudienceGoal?: string;
  visualPreferences: string[];
  customVisualPreference?: string;
  compositionPreference?: string;
  copyTone?: string;
  copyLanguage?: string;
  copyLength?: "short" | "medium" | "long";
  commonWords: string[];
  forbiddenWords: string[];
  publishPlatforms: string[];
  defaultSpec?: string;
  defaultDisplayMode?: string;
  updatedAt?: string;
}

export interface PrivacySettings {
  noFace: boolean;
  preserveSkinTone: boolean;
  noUnauthorizedPortrait: boolean;
  publicFields: PublicProfileField[];
}

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  noFace: true,
  preserveSkinTone: true,
  noUnauthorizedPortrait: true,
  publicFields: ["bio", "seasonType"],
};

export const DEFAULT_CREATOR_PERSONA: CreatorPersona = {
  positioning: [],
  audienceGoals: [],
  visualPreferences: [],
  commonWords: [],
  forbiddenWords: [],
  publishPlatforms: [],
};

export interface UserAccountRecord {
  userId: string;
  email: string;
  nickname: string;
  bio: string;
  avatarUrl: string;
  role: UserRole;
  legacyRole: string | null;
  onboardingCompleted: boolean;
  personaSkipped: boolean;
  activePersonaId?: string | null;
  profile: UserStyleProfile | null;
  persona: CreatorPersona | null;
  privacySettings: PrivacySettings;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorPersonaProfile {
  id: string;
  userId: string;
  name: string;
  description: string;
  persona: CreatorPersona;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorPersonaSummaryDTO {
  id: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface CreatorPersonaItemDTO extends CreatorPersonaProfile {
  isActive: boolean;
}

export interface DiagnosisSnapshot {
  id: string;
  seasonType: SeasonType | null;
  confidence: number | null;
  colorPalette: string[];
  diagnosisStatus: string | null;
  hasValidSeasonResult: boolean;
  createdAt: string | null;
}

export interface CreatorContextRequest {
  personaId?: string;
  overrideStyle?: string;
  overrideTone?: string;
  overridePlatform?: string;
  overrideVisualPreference?: string;
  // Client attempts to relax privacy constraints are explicitly ignored/blocked.
  noFace?: boolean;
  preserveSkinTone?: boolean;
  noUnauthorizedPortrait?: boolean;
}

export type CreatorPersonaSource =
  | "explicit_param"
  | "active"
  | "default"
  | "legacy_single"
  | "empty_default";

export interface CreatorContextDTO {
  userId: string;
  aestheticArchive: {
    seasonType: SeasonType | "unknown";
    seasonUncertain: boolean;
    colorPalette: string[];
    dailyScene: string | null;
    stylePreferences: string[];
    favoriteColors: string[];
  };
  personaDefaults: {
    positioning: string[];
    audienceGoals: string[];
    visualPreferences: string[];
    copyTone: string;
    copyLanguage: string;
    copyLength: "short" | "medium" | "long";
    commonWords: string[];
    forbiddenWords: string[];
    publishPlatforms: string[];
  };
  selectedPersona: {
    id: string | null;
    name: string | null;
    isDefault: boolean;
    isActive: boolean;
    source: CreatorPersonaSource;
  };
  availablePersonas: CreatorPersonaSummaryDTO[];
  contractVersion: "1.1";
  effectiveRunConfig: {
    style: string | null;
    tone: string | null;
    platform: string | null;
    visualPreference: string | null;
    note: string;
  };
  privacyLocks: {
    noFace: boolean;
    preserveSkinTone: boolean;
    noUnauthorizedPortrait: boolean;
    enforcedByServer: true;
  };
}

export interface PostMediaItem {
  url: string;
  alt: string;
  order: number;
  width?: number;
  height?: number;
  isAiGenerated?: boolean;
}

export interface OutfitSnapshotItem {
  name: string;
  category: string;
  colorHex?: string;
  seasonTag?: string;
  owned: boolean;
  wardrobeItemId?: string;
}

export interface CommunityPostRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  title: string;
  content: string;
  coverUrl: string | null;
  media: PostMediaItem[];
  authorSeason: string | null;
  adaptedSeasons: string[];
  seasonType: string | null;
  colorPalette: string[];
  tags: string[];
  scenes: string[];
  styles: string[];
  outfitItems: OutfitSnapshotItem[];
  sourceType: PostSourceType;
  sourceId: string | null;
  sourceVersion: string | null;
  isAiGenerated: boolean;
  aiLabel: string;
  status: PostStatus;
  allowRecreation: boolean;
  userConfirmedAt: string | null;
  publishedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  idempotencyKey: string | null;
  payloadHash: string | null;
  revision: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  favoriteCount: number;
  recreationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicPostDTO {
  id: string;
  author: {
    uid: string;
    nickname: string;
    avatarUrl: string | null;
    seasonType: string | null;
  };
  title: string;
  content: string;
  coverUrl: string | null;
  media: PostMediaItem[];
  authorSeason: string | null;
  adaptedSeasons: string[];
  colorPalette: string[];
  tags: string[];
  scenes: string[];
  styles: string[];
  outfitItems: OutfitSnapshotItem[];
  sourceType: PostSourceType;
  sourceId: string | null;
  sourceVersion: string | null;
  isAiGenerated: boolean;
  aiLabel: string;
  status: PostStatus;
  allowRecreation: boolean;
  reviewNote?: string | null;
  revision: number;
  stats: {
    views: number;
    likes: number;
    comments: number;
    favorites: number;
    recreations: number;
  };
  viewerState: {
    liked: boolean;
    favorited: boolean;
    isAuthor: boolean;
    canEdit: boolean;
    canModerate: boolean;
    isFollowingAuthor?: boolean;
  };
  rankingScore?: number;
  rankingBreakdown?: RankingBreakdown;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RankingBreakdown {
  seasonPaletteSimilarity: number;
  preferenceMatch: number;
  contentQuality: number;
  engagementHeat: number;
  freshness: number;
  diversityAdjustment: number;
  total: number;
  algorithmVersion: "v1" | "v2";
}

export interface CommunityFeedQuery {
  feed: FeedTab;
  keyword?: string;
  author?: string;
  tag?: string;
  color?: string;
  season?: string;
  scene?: string;
  style?: string;
  aiOnly?: boolean;
  cursor?: number;
  limit?: number;
  algorithm?: "v1" | "v2";
}

export interface CommunityCommentRecord {
  id: string;
  postId: string;
  uid: string;
  userEmail: string;
  userName: string;
  parentId: string | null;
  content: string;
  status: CommentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PublicCommentDTO {
  id: string;
  postId: string;
  uid: string;
  userName: string;
  parentId: string | null;
  content: string;
  status: CommentStatus;
  canDelete: boolean;
  createdAt: string;
  replies?: PublicCommentDTO[];
}

export interface FavoriteRecord {
  postId: string;
  uid: string;
  sceneCategory: string;
  styleCategory: string;
  note: string;
  snapshot: {
    title: string;
    authorName: string;
    coverUrl: string | null;
    adaptedSeasons: string[];
    colorPalette: string[];
    isAiGenerated: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface FavoriteDTO extends FavoriteRecord {
  available: boolean;
  unavailableReason: string | null;
  inspirationRef: {
    sourcePostId: string;
    available: boolean;
    allowRecreation: boolean;
    sceneCategory: string;
    styleCategory: string;
    contractVersion: "1.0";
  };
}

export interface PublicUserProfileDTO {
  uid: string;
  nickname: string;
  avatarUrl: string | null;
  bio: string | null;
  seasonType: string | null;
  colorPalette: string[] | null;
  positioning: string[] | null;
  visualPreferences: string[] | null;
  stats: {
    publishedPosts: number;
    followers: number;
    following: number;
    totalLikes: number;
  } | null;
  viewerState: {
    isSelf: boolean;
    isFollowing: boolean;
    isBlocked: boolean;
  };
}

export interface ReportRecord {
  id: string;
  reporterUid: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  detail: string;
  status: ReportStatus;
  resolvedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ModerationActionRecord {
  id: string;
  moderatorUid: string;
  targetType: "post" | "comment" | "report" | "appeal" | "user";
  targetId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AppealRecord {
  id: string;
  postId: string;
  authorUid: string;
  reason: string;
  status: AppealStatus;
  resolvedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface BlockRecord {
  blockerUid: string;
  blockedUid: string;
  blockedUserName?: string;
  createdAt: string;
}

export interface FollowRecord {
  followerUid: string;
  followingUid: string;
  followingUserName?: string;
  followingAvatarUrl?: string | null;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  actorUid: string;
  type: NotificationType;
  targetType: string;
  targetId: string;
  dedupeKey: string;
  payload: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface EngagementEventRecord {
  id: string;
  postId: string;
  eventType: "view" | "recreation_confirmed";
  actorUid: string | null;
  dedupeKey: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface RecreationAuthorizationDTO {
  postId: string;
  allowed: boolean;
  reason: string | null;
  authorUid: string;
  adaptedSeasons: string[];
  colorPalette: string[];
  outfitItems: OutfitSnapshotItem[];
  sourceType: PostSourceType;
  isAiGenerated: boolean;
  checkedAt: string;
  contractVersion: "1.0";
}

export interface PersonalCenterDashboardDTO {
  account: {
    uid: string;
    nickname: string;
    bio: string;
    avatarUrl: string | null;
    role: UserRole;
    legacyRole: string | null;
    onboardingCompleted: boolean;
    personaSkipped: boolean;
  };
  aestheticArchive: {
    status: "ok" | "error";
    seasonType: string | null;
    diagnosisStatus: string | null;
    seasonUncertain: boolean;
    colorPalette: string[];
    hasQuestionnaire: boolean;
    error?: string;
  };
  cDomainSummary: {
    postCount: number;
    publishedCount: number;
    pendingCount: number;
    favoriteCount: number;
    followingCount: number;
    unreadNotifications: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    totalFavorites: number;
    totalRecreations: number;
  };
  integrations: {
    wardrobe: {
      status: "available" | "unavailable";
      itemCount: number;
      href: string;
      error?: string;
    };
    diagnoses: {
      status: "available" | "unavailable";
      recordCount: number;
      href: string;
      error?: string;
    };
    outfitRecords: {
      status: "available" | "unavailable";
      recordCount: number;
      href: string;
      error?: string;
    };
    aiCreationDrafts: {
      status: "pending_integration";
      label: string;
      contractNote: string;
      href: string;
    };
    wishList: {
      status: "pending_integration";
      label: string;
      contractNote: string;
      href: string;
    };
    socialAccounts: {
      status: "pending_integration";
      label: string;
      contractNote: string;
      href: string;
    };
  };
}

export interface AdminAccountRecord {
  id: string;
  username: string;
  passwordHash: string;
  userId: string;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  tokenVersion: number;
  lastLoginAt: string | null;
  passwordChangedAt: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccountPublicDTO {
  id: string;
  username: string;
  userId: string;
  nickname: string;
  role: Extract<UserRole, "admin" | "moderator">;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  passwordChangedAt: string;
  createdAt: string;
}

export interface AdminSessionDTO {
  adminAccountId: string;
  uid: string;
  username: string;
  nickname: string;
  role: Extract<UserRole, "admin" | "moderator">;
  lastLoginAt: string | null;
}

export type AnalyticsTimeRange = "7d" | "30d" | "90d" | "all";

export interface UnavailableMetricDTO {
  key: string;
  label: string;
  ownerMember: "A" | "B" | "D" | "ALL";
  available: false;
  status: "unavailable";
  value: null;
  reason: string;
  contractRef: string;
}

export interface PersonalWorksTrendPointDTO {
  date: string;
  views: number;
  likes: number;
  comments: number;
  favorites: number;
  recreations: number;
  postsCreated: number;
}

export interface PersonalWorkItemStatsDTO {
  id: string;
  title: string;
  status: PostStatus;
  isAiGenerated: boolean;
  allowRecreation: boolean;
  createdAt: string;
  publishedAt: string | null;
  rangeStats: {
    views: number;
    likes: number;
    comments: number;
    favorites: number;
    recreations: number;
  };
  allTimeStats: {
    views: number;
    likes: number;
    comments: number;
    favorites: number;
    recreations: number;
  };
}

export interface PersonalWorksStatsDTO {
  range: AnalyticsTimeRange;
  rangeLabel: string;
  windowStart: string | null;
  windowEnd: string;
  selectedPostId: string | null;
  summary: {
    postCount: number;
    publishedCount: number;
    pendingCount: number;
    rejectedCount: number;
    hiddenCount: number;
    removedCount: number;
    views: number;
    likes: number;
    comments: number;
    favorites: number;
    recreations: number;
  };
  allTimeTotals: {
    views: number;
    likes: number;
    comments: number;
    favorites: number;
    recreations: number;
  };
  trend: PersonalWorksTrendPointDTO[];
  posts: PersonalWorkItemStatsDTO[];
  availablePostsFilter: Array<{ id: string; title: string; status: PostStatus }>;
  definitions: Record<string, string>;
  crossModuleMetrics: UnavailableMetricDTO[];
}

export interface AdminTrendPointDTO {
  date: string;
  newUsers: number;
  newPosts: number;
  views: number;
  likes: number;
  comments: number;
  favorites: number;
  recreations: number;
  moderationActions: number;
}

export interface AdminOperationsAnalyticsDTO {
  range: AnalyticsTimeRange;
  rangeLabel: string;
  windowStart: string | null;
  windowEnd: string;
  generatedAt: string;
  userSummary: {
    totalUsers: number;
    newUsersInRange: number;
    activeIntraSiteUsersInRange: number;
    roleDistribution: {
      user: number;
      moderator: number;
      admin: number;
    };
  };
  postSummary: {
    totalNonDeleted: number;
    newPostsInRange: number;
    publishedTotal: number;
    publishedInRange: number;
    pendingReview: number;
    rejected: number;
    hidden: number;
    removed: number;
    aiGeneratedTotal: number;
    aiGeneratedInRange: number;
  };
  engagementSummary: {
    inRange: {
      views: number;
      likes: number;
      comments: number;
      favorites: number;
      recreations: number;
      follows: number;
    };
    allTime: {
      views: number;
      likes: number;
      comments: number;
      favorites: number;
      recreations: number;
      follows: number;
    };
  };
  governanceSummary: {
    pendingPosts: number;
    openReports: number;
    resolvedReportsInRange: number;
    totalReportsInRange: number;
    openAppeals: number;
    resolvedAppealsInRange: number;
    totalAppealsInRange: number;
    moderationActionsInRange: number;
    actionBreakdownInRange: Record<string, number>;
  };
  trend: AdminTrendPointDTO[];
  dataSources: Record<string, string>;
  unavailableModules: UnavailableMetricDTO[];
}

