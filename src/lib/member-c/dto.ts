import { getCommunityUserName } from "@/lib/community-types";
import { SEASONS, type SeasonType } from "@/lib/seasons";
import {
  DEFAULT_CREATOR_PERSONA,
  DEFAULT_PRIVACY_SETTINGS,
  type CommunityCommentRecord,
  type CommunityPostRecord,
  type CreatorContextDTO,
  type CreatorContextRequest,
  type CreatorPersona,
  type CreatorPersonaSummaryDTO,
  type DiagnosisSnapshot,
  type FavoriteDTO,
  type FavoriteRecord,
  type PublicCommentDTO,
  type PublicPostDTO,
  type PublicUserProfileDTO,
  type RankingBreakdown,
  type UserAccountRecord,
} from "./types";

const SEASON_SET = new Set<string>(["spring", "summer", "autumn", "winter"]);

export function asValidSeason(value: string | null | undefined): SeasonType | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  return SEASON_SET.has(trimmed) ? (trimmed as SeasonType) : null;
}

export function isDiagnosisUncertain(diagnosis: DiagnosisSnapshot | null): boolean {
  if (!diagnosis || !diagnosis.hasValidSeasonResult || !diagnosis.seasonType) {
    return true;
  }
  return diagnosis.diagnosisStatus === "UNCERTAIN" || diagnosis.diagnosisStatus === "DEGRADED";
}

export function toPublicUserDTO(
  account: UserAccountRecord,
  latestDiagnosis: DiagnosisSnapshot | null,
  stats: { publishedPosts: number; followers: number; following: number; totalLikes: number },
  viewerState: { isSelf: boolean; isFollowing: boolean; isBlocked: boolean },
): PublicUserProfileDTO {
  const allow = new Set(account.privacySettings?.publicFields ?? DEFAULT_PRIVACY_SETTINGS.publicFields);
  const validSeason =
    latestDiagnosis && latestDiagnosis.hasValidSeasonResult && latestDiagnosis.diagnosisStatus === "CONFIDENT"
      ? latestDiagnosis.seasonType
      : null;

  return {
    uid: account.userId,
    nickname: account.nickname || getCommunityUserName(account.email),
    avatarUrl: account.avatarUrl || null,
    bio: allow.has("bio") ? account.bio || null : null,
    seasonType: allow.has("seasonType") ? validSeason : null,
    colorPalette:
      allow.has("colorPalette") && validSeason
        ? (latestDiagnosis?.colorPalette?.length ? latestDiagnosis.colorPalette : SEASONS[validSeason].palette)
        : null,
    positioning: allow.has("positioning") ? account.persona?.positioning ?? [] : null,
    visualPreferences: allow.has("visualPreferences") ? account.persona?.visualPreferences ?? [] : null,
    stats: allow.has("stats") ? stats : null,
    viewerState,
  };
}

export interface CreatorContextResolution {
  persona?: CreatorPersona | null;
  selectedPersona?: CreatorContextDTO["selectedPersona"];
  availablePersonas?: CreatorPersonaSummaryDTO[];
}

export function toCreatorContextDTO(
  account: UserAccountRecord,
  latestDiagnosis: DiagnosisSnapshot | null,
  overrides: CreatorContextRequest = {},
  resolution: CreatorContextResolution = {},
): CreatorContextDTO {
  const persona = resolution.persona ?? account.persona ?? DEFAULT_CREATOR_PERSONA;
  const privacy = account.privacySettings ?? DEFAULT_PRIVACY_SETTINGS;
  const uncertain = isDiagnosisUncertain(latestDiagnosis);
  const seasonType = latestDiagnosis?.hasValidSeasonResult && latestDiagnosis.seasonType ? latestDiagnosis.seasonType : "unknown";
  const palette =
    seasonType !== "unknown"
      ? latestDiagnosis?.colorPalette?.length
        ? latestDiagnosis.colorPalette
        : SEASONS[seasonType].palette
      : [];

  const selectedPersona: CreatorContextDTO["selectedPersona"] = resolution.selectedPersona ?? {
    id: null,
    name: account.persona ? "默认创作人设" : null,
    isDefault: Boolean(account.persona),
    isActive: Boolean(account.persona),
    source: account.persona ? "legacy_single" : "empty_default",
  };

  return {
    userId: account.userId,
    aestheticArchive: {
      seasonType,
      seasonUncertain: uncertain,
      colorPalette: palette,
      dailyScene: account.profile?.requiredInfo?.dailyScene ?? null,
      stylePreferences: account.profile?.optionalInfo?.stylePreferences ?? [],
      favoriteColors: account.profile?.optionalInfo?.favoriteColors ?? [],
    },
    personaDefaults: {
      positioning: persona.positioning,
      audienceGoals: persona.audienceGoals,
      visualPreferences: persona.visualPreferences,
      copyTone: persona.copyTone ?? "自然真诚",
      copyLanguage: persona.copyLanguage ?? "zh-CN",
      copyLength: persona.copyLength ?? "medium",
      commonWords: persona.commonWords,
      forbiddenWords: persona.forbiddenWords,
      publishPlatforms: persona.publishPlatforms,
    },
    selectedPersona,
    availablePersonas: resolution.availablePersonas ?? [],
    contractVersion: "1.1",
    effectiveRunConfig: {
      style: overrides.overrideStyle?.trim() || persona.positioning[0] || null,
      tone: overrides.overrideTone?.trim() || persona.copyTone || null,
      platform: overrides.overridePlatform?.trim() || persona.publishPlatforms[0] || null,
      visualPreference: overrides.overrideVisualPreference?.trim() || persona.visualPreferences[0] || null,
      note: "单次创作参数优先覆盖默认人设，但不回写长期人设，且不可绕过隐私锁定。",
    },
    privacyLocks: {
      // 硬隐私约束以用户服务端设置为主，绝不允许普通创作参数放宽
      noFace: privacy.noFace,
      preserveSkinTone: privacy.preserveSkinTone,
      noUnauthorizedPortrait: privacy.noUnauthorizedPortrait,
      enforcedByServer: true,
    },
  };
}

export function toPublicPostDTO(
  post: CommunityPostRecord,
  authorAccount: UserAccountRecord | null,
  options: {
    viewerUid?: string | null;
    viewerIsModerator?: boolean;
    liked?: boolean;
    favorited?: boolean;
    isFollowingAuthor?: boolean;
    breakdown?: RankingBreakdown;
  } = {},
): PublicPostDTO {
  const viewerUid = options.viewerUid ?? null;
  const isAuthor = Boolean(viewerUid && viewerUid === post.uid);
  const canModerate = Boolean(options.viewerIsModerator);

  const authorAllow = new Set(
    authorAccount?.privacySettings?.publicFields ?? DEFAULT_PRIVACY_SETTINGS.publicFields,
  );
  const displayNickname =
    authorAccount?.nickname?.trim() ||
    post.userName?.trim() ||
    getCommunityUserName(post.userEmail);

  // 注意：authorSeason 与 adaptedSeasons 严格分离
  const authorSeason = authorAllow.has("seasonType") ? post.authorSeason : null;

  return {
    id: post.id,
    author: {
      uid: post.uid,
      nickname: displayNickname,
      avatarUrl: authorAccount?.avatarUrl || null,
      seasonType: authorSeason,
    },
    title: post.title || (post.content.slice(0, 32) + (post.content.length > 32 ? "..." : "")),
    content: post.content,
    coverUrl: post.coverUrl ?? post.media[0]?.url ?? null,
    media: post.media,
    authorSeason,
    adaptedSeasons: post.adaptedSeasons,
    colorPalette: post.colorPalette,
    tags: post.tags,
    scenes: post.scenes,
    styles: post.styles,
    outfitItems: post.outfitItems,
    sourceType: post.sourceType,
    sourceId: post.sourceId,
    sourceVersion: post.sourceVersion,
    isAiGenerated: post.isAiGenerated,
    aiLabel: post.isAiGenerated ? post.aiLabel || "AI 辅助生成" : "",
    status: post.status,
    allowRecreation: post.allowRecreation,
    ...(isAuthor || canModerate ? { reviewNote: post.reviewNote } : {}),
    revision: post.revision,
    stats: {
      views: Math.max(0, post.viewCount),
      likes: Math.max(0, post.likeCount),
      comments: Math.max(0, post.commentCount),
      favorites: Math.max(0, post.favoriteCount),
      recreations: Math.max(0, post.recreationCount),
    },
    viewerState: {
      liked: Boolean(options.liked),
      favorited: Boolean(options.favorited),
      isAuthor,
      canEdit: isAuthor && post.status !== "deleted",
      canModerate,
      isFollowingAuthor: Boolean(options.isFollowingAuthor),
    },
    ...(options.breakdown
      ? {
          rankingScore: options.breakdown.total,
          rankingBreakdown: options.breakdown,
        }
      : {}),
    publishedAt: post.publishedAt,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

export function toPublicCommentDTO(
  comment: CommunityCommentRecord,
  viewerUid: string | null,
  viewerIsModerator: boolean,
): PublicCommentDTO {
  const isDeletedOrRemoved = comment.status !== "published";
  return {
    id: comment.id,
    postId: comment.postId,
    uid: comment.uid,
    userName: comment.userName || getCommunityUserName(comment.userEmail),
    parentId: comment.parentId,
    content: isDeletedOrRemoved ? "[该评论已不可见]" : comment.content,
    status: comment.status,
    canDelete: Boolean(viewerUid && (viewerUid === comment.uid || viewerIsModerator)) && comment.status === "published",
    createdAt: comment.createdAt,
  };
}

export function toFavoriteDTO(
  fav: FavoriteRecord,
  post: CommunityPostRecord | null,
  isBlocked: boolean,
): FavoriteDTO {
  const available = Boolean(post && post.status === "published" && !isBlocked);
  const unavailableReason = !post
    ? "原帖子已不存在"
    : isBlocked
      ? "由于屏蔽设置，原内容当前不可访问"
      : post.status !== "published"
        ? "原帖子当前处于非公开或下架状态"
        : null;

  return {
    postId: fav.postId,
    uid: fav.uid,
    sceneCategory: fav.sceneCategory,
    styleCategory: fav.styleCategory,
    note: fav.note,
    snapshot: available
      ? {
          title: post!.title || post!.content.slice(0, 32),
          authorName: post!.userName || getCommunityUserName(post!.userEmail),
          coverUrl: post!.coverUrl ?? post!.media[0]?.url ?? null,
          adaptedSeasons: post!.adaptedSeasons,
          colorPalette: post!.colorPalette,
          isAiGenerated: post!.isAiGenerated,
        }
      : fav.snapshot
        ? {
            title: fav.snapshot.title,
            authorName: fav.snapshot.authorName,
            // 失效来源绝不静默恢复公开原图 URL
            coverUrl: null,
            adaptedSeasons: fav.snapshot.adaptedSeasons,
            colorPalette: fav.snapshot.colorPalette,
            isAiGenerated: fav.snapshot.isAiGenerated,
          }
        : null,
    createdAt: fav.createdAt,
    updatedAt: fav.updatedAt,
    available,
    unavailableReason,
    inspirationRef: {
      sourcePostId: fav.postId,
      available,
      allowRecreation: available && Boolean(post?.allowRecreation),
      sceneCategory: fav.sceneCategory,
      styleCategory: fav.styleCategory,
      contractVersion: "1.0",
    },
  };
}
