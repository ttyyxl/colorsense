import { getCommunityUserName } from "@/lib/community-types";
import {
  asValidSeason,
  isDiagnosisUncertain,
  toCreatorContextDTO,
  toFavoriteDTO,
  toPublicCommentDTO,
  toPublicPostDTO,
  toPublicUserDTO,
} from "@/lib/member-c/dto";
import { rankAndFilterPosts, type ViewerRankingContext } from "@/lib/member-c/ranking";
import {
  assertPostTransition,
  canTransitionAppealStatus,
  canTransitionReportStatus,
} from "@/lib/member-c/state-machine";
import {
  DEFAULT_CREATOR_PERSONA,
  DEFAULT_PRIVACY_SETTINGS,
  type AppealRecord,
  type BlockRecord,
  type CommunityFeedQuery,
  type CommunityPostRecord,
  type CreatorContextDTO,
  type CreatorContextRequest,
  type CreatorPersona,
  type FavoriteDTO,
  type FollowRecord,
  type ModerationActionRecord,
  type NotificationRecord,
  type PersonalCenterDashboardDTO,
  type PostStatus,
  type PrivacySettings,
  type PublicCommentDTO,
  type PublicPostDTO,
  type PublicUserProfileDTO,
  type RecreationAuthorizationDTO,
  type ReportRecord,
  type UserAccountRecord,
} from "@/lib/member-c/types";
import {
  createAppealSchema,
  createCommentSchema,
  createPostSchema,
  createReportSchema,
  favoritePutSchema,
  markNotificationsReadSchema,
  patchPostSchema,
  personaPutSchema,
  profilePatchSchema,
  recreationEventSchema,
  resolveAppealSchema,
  resolveReportSchema,
  reviewPostSchema,
  sanitizePlainText,
  stablePayloadHash,
} from "@/lib/member-c/validation";
import { requireModerator, requireOwner, type ResolvedActor } from "./auth";
import { MemberCError } from "./errors";
import type { MemberCStore } from "./store";

export class MemberCService {
  constructor(private readonly store: MemberCStore) {}

  private async ensureUserAccount(actor: ResolvedActor): Promise<UserAccountRecord> {
    const existing = await this.store.getUser(actor.uid);
    if (existing) {
      return existing;
    }
    const email = actor.email ?? "";
    return this.store.upsertUser(actor.uid, {
      email,
      nickname: getCommunityUserName(email),
      role: actor.role,
    });
  }

  private async getBlockedPeerSet(uid: string | null | undefined): Promise<Set<string>> {
    const blocked = new Set<string>();
    if (!uid) {
      return blocked;
    }
    const records = await this.store.listAllBlocksInvolving(uid);
    for (const r of records) {
      if (r.blockerUid === uid) blocked.add(r.blockedUid);
      if (r.blockedUid === uid) blocked.add(r.blockerUid);
    }
    return blocked;
  }

  private isPostVisibleToViewer(post: CommunityPostRecord, viewer: ResolvedActor | null, blockedPeers: Set<string>): boolean {
    if (post.status === "deleted") {
      return false;
    }
    if (viewer && viewer.uid === post.uid) {
      return true;
    }
    if (viewer && (viewer.role === "moderator" || viewer.role === "admin")) {
      return true;
    }
    if (blockedPeers.has(post.uid)) {
      return false;
    }
    return post.status === "published";
  }

  // ------------------------------------------------------------------
  // C01 / C02：账号、资料、人设与隐私
  // ------------------------------------------------------------------
  async getMe(actor: ResolvedActor) {
    const account = await this.ensureUserAccount(actor);
    const diagnosis = await this.store.getLatestDiagnosis(actor.uid).catch(() => null);
    return {
      uid: actor.uid,
      email: actor.email ?? account.email,
      nickname: account.nickname || getCommunityUserName(actor.email ?? account.email),
      bio: account.bio,
      avatarUrl: account.avatarUrl || null,
      role: actor.role,
      legacyRole: account.legacyRole,
      onboardingCompleted: account.onboardingCompleted,
      personaSkipped: account.personaSkipped,
      canPublish: true,
      canCreate: true,
      latestSeason: diagnosis?.hasValidSeasonResult && diagnosis.seasonType ? diagnosis.seasonType : null,
      seasonUncertain: isDiagnosisUncertain(diagnosis),
    };
  }

  async getMyProfile(actor: ResolvedActor) {
    const account = await this.ensureUserAccount(actor);
    return {
      uid: account.userId,
      email: actor.email ?? account.email,
      nickname: account.nickname || getCommunityUserName(actor.email ?? account.email),
      bio: account.bio,
      avatarUrl: account.avatarUrl,
      role: actor.role,
      legacyRole: account.legacyRole,
      onboardingCompleted: account.onboardingCompleted,
      personaSkipped: account.personaSkipped,
      updatedAt: account.updatedAt,
    };
  }

  async patchMyProfile(actor: ResolvedActor, rawBody: unknown) {
    const record = typeof rawBody === "object" && rawBody !== null ? (rawBody as Record<string, unknown>) : {};
    if ("role" in record || "userId" in record || "uid" in record || "legacyRole" in record) {
      throw new MemberCError(403, "FORBIDDEN_FIELD_UPDATE", "不允许在资料接口中修改用户标识或角色权限。");
    }

    const parsed = profilePatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "资料参数不合法。");
    }

    const current = await this.ensureUserAccount(actor);
    const patch = parsed.data;
    const updated = await this.store.upsertUser(actor.uid, {
      email: actor.email ?? current.email,
      ...(patch.nickname !== undefined ? { nickname: sanitizePlainText(patch.nickname, 40) } : {}),
      ...(patch.bio !== undefined ? { bio: sanitizePlainText(patch.bio, 300) } : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      ...(patch.personaSkipped !== undefined ? { personaSkipped: patch.personaSkipped } : {}),
      ...(patch.onboardingCompleted !== undefined ? { onboardingCompleted: patch.onboardingCompleted } : {}),
    });

    return {
      uid: updated.userId,
      nickname: updated.nickname,
      bio: updated.bio,
      avatarUrl: updated.avatarUrl,
      personaSkipped: updated.personaSkipped,
      onboardingCompleted: updated.onboardingCompleted,
      updatedAt: updated.updatedAt,
    };
  }

  async getMyPersona(actor: ResolvedActor) {
    const account = await this.ensureUserAccount(actor);
    const diagnosis = await this.store.getLatestDiagnosis(actor.uid).catch(() => null);
    const uncertain = isDiagnosisUncertain(diagnosis);

    const rawPersona: Partial<CreatorPersona> = account.persona ?? {};
    const persona = {
      ...DEFAULT_CREATOR_PERSONA,
      ...rawPersona,
      positioning: Array.isArray(rawPersona.positioning) ? rawPersona.positioning : [],
      audienceGoals: Array.isArray(rawPersona.audienceGoals) ? rawPersona.audienceGoals : [],
      visualPreferences: Array.isArray(rawPersona.visualPreferences) ? rawPersona.visualPreferences : [],
      commonWords: Array.isArray(rawPersona.commonWords) ? rawPersona.commonWords : [],
      forbiddenWords: Array.isArray(rawPersona.forbiddenWords) ? rawPersona.forbiddenWords : [],
      publishPlatforms: Array.isArray(rawPersona.publishPlatforms) ? rawPersona.publishPlatforms : [],
    };
    const rawPrivacy = account.privacySettings ?? DEFAULT_PRIVACY_SETTINGS;
    const privacySettings: PrivacySettings = {
      noFace: typeof rawPrivacy.noFace === "boolean" ? rawPrivacy.noFace : DEFAULT_PRIVACY_SETTINGS.noFace,
      preserveSkinTone:
        typeof rawPrivacy.preserveSkinTone === "boolean"
          ? rawPrivacy.preserveSkinTone
          : DEFAULT_PRIVACY_SETTINGS.preserveSkinTone,
      noUnauthorizedPortrait:
        typeof rawPrivacy.noUnauthorizedPortrait === "boolean"
          ? rawPrivacy.noUnauthorizedPortrait
          : DEFAULT_PRIVACY_SETTINGS.noUnauthorizedPortrait,
      publicFields: Array.isArray(rawPrivacy.publicFields)
        ? rawPrivacy.publicFields
        : [...DEFAULT_PRIVACY_SETTINGS.publicFields],
    };

    return {
      aestheticArchive: {
        seasonType: diagnosis?.hasValidSeasonResult && diagnosis.seasonType ? diagnosis.seasonType : null,
        diagnosisStatus: diagnosis?.diagnosisStatus ?? null,
        seasonUncertain: uncertain,
        seasonNotice: !diagnosis
          ? "尚未完成季型诊断，当前为未知，可自由浏览社区与发布创作。"
          : uncertain
            ? "最近一次季型诊断存在不确定性提示，仅供参考。"
            : "已关联有效季型诊断档案。",
        colorPalette: diagnosis?.colorPalette ?? [],
        styleProfile: account.profile,
      },
      persona,
      privacySettings,
      personaSkipped: account.personaSkipped,
      onboardingCompleted: account.onboardingCompleted,
      multiPersonaSupported: false,
      c10Status: "pending_schedule",
    };
  }

  async putMyPersona(actor: ResolvedActor, rawBody: unknown) {
    const record = typeof rawBody === "object" && rawBody !== null ? (rawBody as Record<string, unknown>) : {};
    if ("role" in record || "userId" in record || "diagnosis" in record || "seasonType" in record) {
      throw new MemberCError(403, "FORBIDDEN_FIELD_UPDATE", "人设接口不允许修改权限角色或季型诊断结果。");
    }

    const parsed = personaPutSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "人设参数不合法。");
    }

    const current = await this.ensureUserAccount(actor);
    const now = new Date().toISOString();
    const nextPersona = parsed.data.persona
      ? {
          ...parsed.data.persona,
          positioning: parsed.data.persona.positioning.map((s) => sanitizePlainText(s, 32)),
          customPositioning: parsed.data.persona.customPositioning
            ? sanitizePlainText(parsed.data.persona.customPositioning, 40)
            : undefined,
          audienceGoals: parsed.data.persona.audienceGoals.map((s) => sanitizePlainText(s, 32)),
          customAudienceGoal: parsed.data.persona.customAudienceGoal
            ? sanitizePlainText(parsed.data.persona.customAudienceGoal, 40)
            : undefined,
          visualPreferences: parsed.data.persona.visualPreferences.map((s) => sanitizePlainText(s, 32)),
          customVisualPreference: parsed.data.persona.customVisualPreference
            ? sanitizePlainText(parsed.data.persona.customVisualPreference, 40)
            : undefined,
          compositionPreference: parsed.data.persona.compositionPreference
            ? sanitizePlainText(parsed.data.persona.compositionPreference, 60)
            : undefined,
          copyTone: parsed.data.persona.copyTone ? sanitizePlainText(parsed.data.persona.copyTone, 40) : undefined,
          copyLanguage: parsed.data.persona.copyLanguage
            ? sanitizePlainText(parsed.data.persona.copyLanguage, 30)
            : undefined,
          commonWords: parsed.data.persona.commonWords.map((s) => sanitizePlainText(s, 24)),
          forbiddenWords: parsed.data.persona.forbiddenWords.map((s) => sanitizePlainText(s, 24)),
          publishPlatforms: parsed.data.persona.publishPlatforms.map((s) => sanitizePlainText(s, 30)),
          updatedAt: now,
        }
      : current.persona;

    const nextPrivacy: PrivacySettings = parsed.data.privacySettings ?? current.privacySettings;
    const nextSkipped = parsed.data.personaSkipped ?? (parsed.data.persona ? false : current.personaSkipped);

    const updated = await this.store.upsertUser(actor.uid, {
      email: actor.email ?? current.email,
      persona: nextPersona,
      privacySettings: nextPrivacy,
      personaSkipped: nextSkipped,
    });

    return {
      persona: updated.persona ?? DEFAULT_CREATOR_PERSONA,
      privacySettings: updated.privacySettings,
      personaSkipped: updated.personaSkipped,
      updatedAt: updated.updatedAt,
    };
  }

  async getCreatorContext(actor: ResolvedActor, overrides: CreatorContextRequest = {}): Promise<CreatorContextDTO> {
    const account = await this.ensureUserAccount(actor);
    const diagnosis = await this.store.getLatestDiagnosis(actor.uid).catch(() => null);
    return toCreatorContextDTO(account, diagnosis, overrides);
  }

  // ------------------------------------------------------------------
  // C03 / C08：社区信息流、搜索筛选与排序
  // ------------------------------------------------------------------
  async listCommunityFeed(
    viewer: ResolvedActor | null,
    query: CommunityFeedQuery,
  ): Promise<{
    posts: PublicPostDTO[];
    total: number;
    nextCursor: number | null;
    viewerSeason: string | null;
    feedNotice: string | null;
  }> {
    if (query.feed === "following" && !viewer) {
      throw new MemberCError(401, "UNAUTHORIZED", "登录后即可查看关注动态。");
    }

    const blockedPeers = await this.getBlockedPeerSet(viewer?.uid);
    const publishedPosts = await this.store.listPosts({ statuses: ["published"] });
    const visiblePosts = publishedPosts.filter((post) => !blockedPeers.has(post.uid));

    let viewerAccount: UserAccountRecord | null = null;
    let viewerDiagnosis = null;
    const followingSet = new Set<string>();

    if (viewer) {
      const [acc, diag, following] = await Promise.all([
        this.store.getUser(viewer.uid).catch(() => null),
        this.store.getLatestDiagnosis(viewer.uid).catch(() => null),
        query.feed === "following" ? this.store.listFollowing(viewer.uid) : Promise.resolve([]),
      ]);
      viewerAccount = acc;
      viewerDiagnosis = diag;
      for (const f of following) {
        followingSet.add(f.followingUid);
      }
    }

    const viewerSeason =
      viewerDiagnosis && viewerDiagnosis.hasValidSeasonResult && viewerDiagnosis.seasonType
        ? viewerDiagnosis.seasonType
        : null;

    const viewerContext: ViewerRankingContext = {
      uid: viewer?.uid,
      seasonType: viewerSeason,
      colorPalette: viewerDiagnosis?.colorPalette ?? [],
      stylePreferences: [
        ...(viewerAccount?.profile?.optionalInfo?.stylePreferences ?? []),
        ...(viewerAccount?.persona?.positioning ?? []),
        ...(viewerAccount?.persona?.visualPreferences ?? []),
      ],
      favoriteColors: viewerAccount?.profile?.optionalInfo?.favoriteColors ?? [],
      dailyScene: viewerAccount?.profile?.requiredInfo?.dailyScene ?? null,
    };

    const { items, total } = rankAndFilterPosts(visiblePosts, query, viewerContext, followingSet);

    const cursor = query.cursor ?? 0;
    const limit = query.limit ?? 12;
    const sliced = items.slice(cursor, cursor + limit);
    const nextCursor = cursor + limit < total ? cursor + limit : null;

    const authorIds = sliced.map((entry) => entry.post.uid);
    const postIds = sliced.map((entry) => entry.post.id);
    const [authorsMap, likedSet, favoritedSet] = await Promise.all([
      this.store.getUsersByIds(authorIds),
      viewer ? this.store.getLikedPostIds(viewer.uid, postIds) : Promise.resolve(new Set<string>()),
      viewer ? this.store.getFavoritedPostIds(viewer.uid, postIds) : Promise.resolve(new Set<string>()),
    ]);

    const viewerIsModerator = Boolean(viewer && (viewer.role === "moderator" || viewer.role === "admin"));
    const dtos = sliced.map(({ post, breakdown }) =>
      toPublicPostDTO(post, authorsMap.get(post.uid) ?? null, {
        viewerUid: viewer?.uid,
        viewerIsModerator,
        liked: likedSet.has(post.id),
        favorited: favoritedSet.has(post.id),
        breakdown,
      }),
    );

    let feedNotice: string | null = null;
    if (query.feed === "same_season" && !viewerSeason) {
      feedNotice = viewer
        ? "你尚未拥有有效季型诊断结果，同季型流暂无法匹配；你可以先切换「为我推荐」「最新」或「热门」浏览全站灵感。"
        : "游客或未完成季型诊断用户暂无法匹配同季型流，请先登录诊断或切换其他信息流。";
    }

    return {
      posts: dtos,
      total,
      nextCursor,
      viewerSeason,
      feedNotice,
    };
  }

  // ------------------------------------------------------------------
  // C04：投稿、详情、作者编辑/隐藏/删除
  // ------------------------------------------------------------------
  async submitPost(actor: ResolvedActor, rawBody: unknown): Promise<{ post: PublicPostDTO; deduplicated: boolean }> {
    const rawRecord = typeof rawBody === "object" && rawBody !== null ? (rawBody as Record<string, unknown>) : {};
    if ("uid" in rawRecord || "status" in rawRecord || "reviewedBy" in rawRecord || "role" in rawRecord) {
      throw new MemberCError(403, "FORBIDDEN_FIELD_INJECTION", "投稿请求不允许直接指定作者 ID、审核状态或权限字段。");
    }

    const parsed = createPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "投稿参数无效。");
    }

    const input = parsed.data;
    if (!input.userConfirmed) {
      throw new MemberCError(422, "CONFIRMATION_REQUIRED", "投稿前必须由用户明确确认内容并授权站内发布。");
    }

    const account = await this.ensureUserAccount(actor);
    const normalizedPayload = {
      title: sanitizePlainText(input.title || input.content.slice(0, 32) || "穿搭分享", 120),
      content: sanitizePlainText(input.content, 5000),
      media: input.media.map((m, idx) => ({
        ...m,
        alt: sanitizePlainText(m.alt || "穿搭图片", 160),
        order: Number.isInteger(m.order) ? m.order : idx,
      })),
      adaptedSeasons:
        input.adaptedSeasons.length > 0
          ? input.adaptedSeasons
          : asValidSeason(input.seasonType)
            ? [asValidSeason(input.seasonType)!]
            : [],
      colorPalette: input.colorPalette.map((c) => c.toLowerCase()),
      tags: input.tags.map((t) => sanitizePlainText(t.replace(/^#/, ""), 24)).filter(Boolean),
      scenes: input.scenes.map((s) => sanitizePlainText(s, 24)).filter(Boolean),
      styles: input.styles.map((s) => sanitizePlainText(s, 24)).filter(Boolean),
      outfitItems: input.outfitItems.map((item) => ({
        ...item,
        name: sanitizePlainText(item.name, 60),
        category: sanitizePlainText(item.category, 32),
      })),
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      sourceVersion: input.sourceVersion ?? null,
      isAiGenerated: input.isAiGenerated || input.sourceType === "ai_draft",
      aiLabel:
        input.isAiGenerated || input.sourceType === "ai_draft"
          ? sanitizePlainText(input.aiLabel || "AI 辅助生成", 60)
          : "",
      allowRecreation: input.allowRecreation,
    };

    const payloadHash = stablePayloadHash(normalizedPayload);
    if (input.idempotencyKey) {
      const existing = await this.store.findPostByIdempotencyKey(actor.uid, input.idempotencyKey);
      if (existing) {
        if (existing.payloadHash && existing.payloadHash !== payloadHash) {
          throw new MemberCError(409, "IDEMPOTENCY_CONFLICT", "相同幂等键被用于不同投稿载荷，请刷新后重试。");
        }
        return {
          post: toPublicPostDTO(existing, account, { viewerUid: actor.uid }),
          deduplicated: true,
        };
      }
    }

    const latestDiagnosis = await this.store.getLatestDiagnosis(actor.uid).catch(() => null);
    const authorSeason =
      latestDiagnosis?.hasValidSeasonResult && latestDiagnosis.diagnosisStatus === "CONFIDENT"
        ? latestDiagnosis.seasonType
        : null;

    const now = new Date().toISOString();
    const created = await this.store.createPost({
      uid: actor.uid,
      userEmail: actor.email ?? account.email,
      userName: account.nickname || getCommunityUserName(actor.email ?? account.email),
      title: normalizedPayload.title,
      content: normalizedPayload.content,
      coverUrl: normalizedPayload.media[0]?.url ?? null,
      media: normalizedPayload.media,
      authorSeason,
      adaptedSeasons: normalizedPayload.adaptedSeasons,
      seasonType: normalizedPayload.adaptedSeasons[0] ?? null,
      colorPalette: normalizedPayload.colorPalette,
      tags: normalizedPayload.tags,
      scenes: normalizedPayload.scenes,
      styles: normalizedPayload.styles,
      outfitItems: normalizedPayload.outfitItems,
      sourceType: normalizedPayload.sourceType,
      sourceId: normalizedPayload.sourceId,
      sourceVersion: normalizedPayload.sourceVersion,
      isAiGenerated: normalizedPayload.isAiGenerated,
      aiLabel: normalizedPayload.aiLabel,
      status: "pending_review",
      allowRecreation: normalizedPayload.allowRecreation,
      userConfirmedAt: now,
      publishedAt: null,
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      idempotencyKey: input.idempotencyKey ?? null,
      payloadHash,
      revision: 1,
      viewCount: 0,
      likeCount: 0,
      commentCount: 0,
      favoriteCount: 0,
      recreationCount: 0,
    });

    if (input.idempotencyKey && created.payloadHash && created.payloadHash !== payloadHash) {
      throw new MemberCError(409, "IDEMPOTENCY_CONFLICT", "相同幂等键被用于不同投稿载荷，请刷新后重试。");
    }

    const deduplicated = Boolean(input.idempotencyKey && created.createdAt !== created.updatedAt) || Boolean(input.idempotencyKey && created.userConfirmedAt !== now);

    return {
      post: toPublicPostDTO(created, account, { viewerUid: actor.uid }),
      deduplicated,
    };
  }

  async getPostDetail(postId: string, viewer: ResolvedActor | null, viewDedupeKey?: string): Promise<PublicPostDTO> {
    const post = await this.store.getPostById(postId);
    if (!post) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或已被删除。");
    }

    const blockedPeers = await this.getBlockedPeerSet(viewer?.uid);
    if (!this.isPostVisibleToViewer(post, viewer, blockedPeers)) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子当前不可见或已被下架。");
    }

    let currentPost = post;
    // 仅对已公开发布且非作者本人的合法浏览记录去重浏览事件
    if (post.status === "published" && (!viewer || viewer.uid !== post.uid)) {
      const hourBucket = new Date().toISOString().slice(0, 13);
      const key = viewDedupeKey || `${viewer?.uid ?? "guest"}:${hourBucket}`;
      const viewResult = await this.store.recordEngagementEvent({
        postId: post.id,
        eventType: "view",
        actorUid: viewer?.uid ?? null,
        dedupeKey: key,
        metadata: null,
      });
      if (viewResult.count > 0 || viewResult.created) {
        currentPost = { ...post, viewCount: viewResult.count };
      }
    }

    const [authorAccount, liked, favorited, isFollowingAuthor] = await Promise.all([
      this.store.getUser(currentPost.uid).catch(() => null),
      viewer ? this.store.getLike(currentPost.id, viewer.uid) : Promise.resolve(false),
      viewer ? this.store.getFavorite(currentPost.id, viewer.uid).then(Boolean) : Promise.resolve(false),
      viewer && viewer.uid !== currentPost.uid
        ? this.store.isFollowing(viewer.uid, currentPost.uid).catch(() => false)
        : Promise.resolve(false),
    ]);

    return toPublicPostDTO(currentPost, authorAccount, {
      viewerUid: viewer?.uid,
      viewerIsModerator: Boolean(viewer && (viewer.role === "moderator" || viewer.role === "admin")),
      liked,
      favorited,
      isFollowingAuthor,
    });
  }

  async updatePostByAuthor(postId: string, actor: ResolvedActor, rawBody: unknown): Promise<PublicPostDTO> {
    const post = await this.store.getPostById(postId);
    if (!post || post.status === "deleted") {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在。");
    }
    requireOwner(post.uid, actor, "帖子");

    const parsed = patchPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "更新参数不合法。");
    }

    const patch = parsed.data;
    const nextContent = patch.content !== undefined ? sanitizePlainText(patch.content, 5000) : post.content;
    const nextMedia = patch.media !== undefined ? patch.media : post.media;
    if (!nextContent && nextMedia.length === 0) {
      throw new MemberCError(400, "VALIDATION_ERROR", "正文内容和图片不能同时为空。");
    }
    const hasSubstantiveContentChange =
      patch.title !== undefined ||
      patch.content !== undefined ||
      patch.media !== undefined ||
      patch.adaptedSeasons !== undefined ||
      patch.colorPalette !== undefined ||
      patch.outfitItems !== undefined;

    let nextStatus: PostStatus = post.status;
    if (patch.visibility === "hidden") {
      if (post.status !== "published" && post.status !== "hidden") {
        throw new MemberCError(422, "INVALID_STATUS", "当前状态不支持切换为隐藏。");
      }
      assertPostTransition(post.status, "hidden");
      nextStatus = "hidden";
    } else if (patch.visibility === "visible") {
      if (post.status === "hidden") {
        // 曾经已发布过的帖子恢复可见，若同时有实质性内容修改则重新送审
        nextStatus = hasSubstantiveContentChange ? "pending_review" : "published";
        assertPostTransition(post.status, nextStatus);
      }
    } else if (hasSubstantiveContentChange && (post.status === "published" || post.status === "rejected")) {
      // 修改已发布或被驳回帖子的正文/图文后重新进入待审，防止绕过审核
      assertPostTransition(post.status, "pending_review");
      nextStatus = "pending_review";
    }

    const updated = await this.store.updatePost(post.id, {
      ...(patch.title !== undefined ? { title: sanitizePlainText(patch.title, 120) } : {}),
      ...(patch.content !== undefined ? { content: sanitizePlainText(patch.content, 5000) } : {}),
      ...(patch.media !== undefined
        ? {
            media: patch.media.map((m, idx) => ({
              ...m,
              alt: sanitizePlainText(m.alt || "穿搭图片", 160),
              order: Number.isInteger(m.order) ? m.order : idx,
            })),
            coverUrl: patch.media[0]?.url ?? null,
          }
        : {}),
      ...(patch.adaptedSeasons !== undefined ? { adaptedSeasons: patch.adaptedSeasons } : {}),
      ...(patch.colorPalette !== undefined
        ? { colorPalette: patch.colorPalette.map((c) => c.toLowerCase()) }
        : {}),
      ...(patch.tags !== undefined
        ? { tags: patch.tags.map((t) => sanitizePlainText(t.replace(/^#/, ""), 24)).filter(Boolean) }
        : {}),
      ...(patch.scenes !== undefined ? { scenes: patch.scenes.map((s) => sanitizePlainText(s, 24)).filter(Boolean) } : {}),
      ...(patch.styles !== undefined ? { styles: patch.styles.map((s) => sanitizePlainText(s, 24)).filter(Boolean) } : {}),
      ...(patch.outfitItems !== undefined ? { outfitItems: patch.outfitItems } : {}),
      ...(patch.allowRecreation !== undefined ? { allowRecreation: patch.allowRecreation } : {}),
      status: nextStatus,
      revision: hasSubstantiveContentChange ? post.revision + 1 : post.revision,
    });

    const account = await this.store.getUser(actor.uid).catch(() => null);
    return toPublicPostDTO(updated!, account, { viewerUid: actor.uid });
  }

  async deletePostByAuthor(postId: string, actor: ResolvedActor): Promise<{ id: string; status: PostStatus }> {
    const post = await this.store.getPostById(postId);
    if (!post || post.status === "deleted") {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或已删除。");
    }
    requireOwner(post.uid, actor, "帖子");
    assertPostTransition(post.status, "deleted");
    await this.store.updatePost(post.id, { status: "deleted", allowRecreation: false });
    return { id: post.id, status: "deleted" };
  }

  async listMyPosts(actor: ResolvedActor): Promise<PublicPostDTO[]> {
    const posts = await this.store.listPosts({ uid: actor.uid });
    const account = await this.store.getUser(actor.uid).catch(() => null);
    return posts
      .filter((p) => p.status !== "deleted")
      .map((post) => toPublicPostDTO(post, account, { viewerUid: actor.uid }));
  }

  // ------------------------------------------------------------------
  // C05：点赞、评论/回复、私密收藏与公开主页
  // ------------------------------------------------------------------
  async setPostLike(postId: string, actor: ResolvedActor, liked: boolean) {
    const post = await this.store.getPostById(postId);
    const blockedPeers = await this.getBlockedPeerSet(actor.uid);
    if (!post || post.status !== "published" || blockedPeers.has(post.uid)) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或当前不可互动。");
    }

    const result = await this.store.setLike(post.id, actor.uid, actor.email ?? "", liked);
    if (liked && result.changed && post.uid !== actor.uid) {
      await this.store.createNotification({
        recipientUid: post.uid,
        actorUid: actor.uid,
        type: "like",
        targetType: "post",
        targetId: post.id,
        dedupeKey: `like:${post.id}:${actor.uid}`,
        payload: {
          actorName: (await this.store.getUser(actor.uid))?.nickname || getCommunityUserName(actor.email),
          postTitle: post.title || post.content.slice(0, 32),
        },
        isRead: false,
        readAt: null,
      });
    }
    return { liked, likeCount: result.count };
  }

  async listPostComments(
    postId: string,
    viewer: ResolvedActor | null,
    options: { cursor?: number; limit?: number } = {},
  ): Promise<{ comments: PublicCommentDTO[]; total: number; nextCursor: number | null }> {
    const post = await this.store.getPostById(postId);
    const blockedPeers = await this.getBlockedPeerSet(viewer?.uid);
    if (!post || !this.isPostVisibleToViewer(post, viewer, blockedPeers)) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或当前不可访问。");
    }

    const rawComments = await this.store.listComments(postId);
    const visible = rawComments.filter((c) => !blockedPeers.has(c.uid));
    const viewerIsMod = Boolean(viewer && (viewer.role === "moderator" || viewer.role === "admin"));
    const dtos = visible.map((c) => toPublicCommentDTO(c, viewer?.uid ?? null, viewerIsMod));

    // 将子回复挂到根评论，同时保持线性兼容
    const byId = new Map<string, PublicCommentDTO>();
    const roots: PublicCommentDTO[] = [];
    for (const dto of dtos) {
      byId.set(dto.id, { ...dto, replies: [] });
    }
    for (const dto of dtos) {
      const node = byId.get(dto.id)!;
      if (dto.parentId && byId.has(dto.parentId)) {
        byId.get(dto.parentId)!.replies!.push(node);
      } else {
        roots.push(node);
      }
    }

    const cursor = options.cursor ?? 0;
    const limit = options.limit ?? 20;
    const page = roots.slice(cursor, cursor + limit);
    return {
      comments: page,
      total: roots.length,
      nextCursor: cursor + limit < roots.length ? cursor + limit : null,
    };
  }

  async createPostComment(postId: string, actor: ResolvedActor, rawBody: unknown): Promise<PublicCommentDTO> {
    const post = await this.store.getPostById(postId);
    const blockedPeers = await this.getBlockedPeerSet(actor.uid);
    if (!post || post.status !== "published" || blockedPeers.has(post.uid)) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或当前不可评论。");
    }

    const parsed = createCommentSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "评论内容无效。");
    }

    const parentId = parsed.data.parentId ?? null;
    let parentAuthorUid: string | null = null;
    if (parentId) {
      const parent = await this.store.getCommentById(parentId);
      if (!parent || parent.postId !== postId || parent.status !== "published") {
        throw new MemberCError(400, "INVALID_PARENT_COMMENT", "父评论不存在、不属于当前帖子或已删除。");
      }
      if (blockedPeers.has(parent.uid)) {
        throw new MemberCError(403, "BLOCKED_INTERACTION", "因屏蔽关系，无法回复该用户的评论。");
      }
      parentAuthorUid = parent.uid;
    }

    const account = await this.ensureUserAccount(actor);
    const actorName = account.nickname || getCommunityUserName(actor.email ?? account.email);
    const created = await this.store.createComment({
      postId,
      uid: actor.uid,
      userEmail: actor.email ?? account.email,
      userName: actorName,
      parentId,
      content: sanitizePlainText(parsed.data.content, 1000),
      status: "published",
    });

    if (post.uid !== actor.uid) {
      await this.store.createNotification({
        recipientUid: post.uid,
        actorUid: actor.uid,
        type: "comment",
        targetType: "post",
        targetId: post.id,
        dedupeKey: `comment:${created.id}`,
        payload: {
          actorName,
          postTitle: post.title || post.content.slice(0, 32),
          commentExcerpt: created.content.slice(0, 60),
        },
        isRead: false,
        readAt: null,
      });
    }

    if (parentAuthorUid && parentAuthorUid !== actor.uid && parentAuthorUid !== post.uid) {
      await this.store.createNotification({
        recipientUid: parentAuthorUid,
        actorUid: actor.uid,
        type: "reply",
        targetType: "comment",
        targetId: post.id,
        dedupeKey: `reply:${created.id}`,
        payload: {
          actorName,
          postTitle: post.title || post.content.slice(0, 32),
          commentExcerpt: created.content.slice(0, 60),
        },
        isRead: false,
        readAt: null,
      });
    }

    return toPublicCommentDTO(created, actor.uid, actor.role === "moderator" || actor.role === "admin");
  }

  async deletePostComment(postId: string, commentId: string, actor: ResolvedActor): Promise<{ id: string; status: "deleted" | "removed" }> {
    const comment = await this.store.getCommentById(commentId);
    if (!comment || comment.postId !== postId || comment.status !== "published") {
      throw new MemberCError(404, "COMMENT_NOT_FOUND", "评论不存在或已删除。");
    }

    const isMod = actor.role === "moderator" || actor.role === "admin";
    if (comment.uid !== actor.uid && !isMod) {
      throw new MemberCError(403, "FORBIDDEN", "只能删除本人发表的评论。");
    }

    const nextStatus = comment.uid === actor.uid ? "deleted" : "removed";
    await this.store.updateComment(commentId, { status: nextStatus });
    return { id: commentId, status: nextStatus };
  }

  async setFavorite(postId: string, actor: ResolvedActor, rawBody: unknown) {
    const post = await this.store.getPostById(postId);
    const blockedPeers = await this.getBlockedPeerSet(actor.uid);
    if (!post || post.status !== "published" || blockedPeers.has(post.uid)) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在或当前不可收藏。");
    }

    const parsed = favoritePutSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "收藏分类参数不合法。");
    }

    const result = await this.store.setFavorite({
      postId,
      uid: actor.uid,
      sceneCategory: sanitizePlainText(parsed.data.sceneCategory, 32),
      styleCategory: sanitizePlainText(parsed.data.styleCategory, 32),
      note: sanitizePlainText(parsed.data.note, 200),
      snapshot: {
        title: post.title || post.content.slice(0, 32),
        authorName: post.userName,
        coverUrl: post.coverUrl ?? post.media[0]?.url ?? null,
        adaptedSeasons: post.adaptedSeasons,
        colorPalette: post.colorPalette,
        isAiGenerated: post.isAiGenerated,
      },
    });

    return {
      favorited: true,
      favoriteCount: result.count,
      favorite: result.record,
    };
  }

  async removeFavorite(postId: string, actor: ResolvedActor) {
    const result = await this.store.removeFavorite(postId, actor.uid);
    return {
      favorited: false,
      favoriteCount: result.count,
    };
  }

  async listMyFavorites(
    actor: ResolvedActor,
    filters: { scene?: string; style?: string } = {},
  ): Promise<FavoriteDTO[]> {
    const [favorites, blockedPeers] = await Promise.all([
      this.store.listUserFavorites(actor.uid),
      this.getBlockedPeerSet(actor.uid),
    ]);

    const filtered = favorites.filter((fav) => {
      if (filters.scene && fav.sceneCategory !== filters.scene) return false;
      if (filters.style && fav.styleCategory !== filters.style) return false;
      return true;
    });

    const posts = await Promise.all(filtered.map((fav) => this.store.getPostById(fav.postId)));
    return filtered.map((fav, idx) => {
      const post = posts[idx];
      const isBlocked = Boolean(post && blockedPeers.has(post.uid));
      return toFavoriteDTO(fav, post, isBlocked);
    });
  }

  async getPublicUserProfile(
    targetUid: string,
    viewer: ResolvedActor | null,
  ): Promise<{ profile: PublicUserProfileDTO; posts: PublicPostDTO[] }> {
    const account = await this.store.getUser(targetUid);
    if (!account) {
      throw new MemberCError(404, "USER_NOT_FOUND", "用户不存在。");
    }

    const blockedPeers = await this.getBlockedPeerSet(viewer?.uid);
    const isBlocked = blockedPeers.has(targetUid);
    const isSelf = Boolean(viewer && viewer.uid === targetUid);

    const [diagnosis, followers, following, userPosts, isFollowing] = await Promise.all([
      this.store.getLatestDiagnosis(targetUid).catch(() => null),
      this.store.countFollowers(targetUid),
      this.store.countFollowing(targetUid),
      this.store.listPosts({ uid: targetUid, statuses: ["published"] }),
      viewer && !isSelf ? this.store.isFollowing(viewer.uid, targetUid) : Promise.resolve(false),
    ]);

    const totalLikes = userPosts.reduce((sum, post) => sum + post.likeCount, 0);
    const profile = toPublicUserDTO(
      account,
      diagnosis,
      {
        publishedPosts: userPosts.length,
        followers,
        following,
        totalLikes,
      },
      {
        isSelf,
        isFollowing,
        isBlocked,
      },
    );

    if (isBlocked && !isSelf) {
      return { profile, posts: [] };
    }

    const postIds = userPosts.map((p) => p.id);
    const [likedSet, favoritedSet] = await Promise.all([
      viewer ? this.store.getLikedPostIds(viewer.uid, postIds) : Promise.resolve(new Set<string>()),
      viewer ? this.store.getFavoritedPostIds(viewer.uid, postIds) : Promise.resolve(new Set<string>()),
    ]);

    return {
      profile,
      posts: userPosts.map((post) =>
        toPublicPostDTO(post, account, {
          viewerUid: viewer?.uid,
          liked: likedSet.has(post.id),
          favorited: favoritedSet.has(post.id),
        }),
      ),
    };
  }

  // ------------------------------------------------------------------
  // C06：举报、屏蔽、审核、申诉、复刻权限与个人中心
  // ------------------------------------------------------------------
  async submitReport(actor: ResolvedActor, rawBody: unknown): Promise<ReportRecord> {
    const parsed = createReportSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "举报参数不合法。");
    }

    const { targetType, targetId, reason, detail } = parsed.data;
    if (targetType === "user" && targetId === actor.uid) {
      throw new MemberCError(400, "INVALID_REPORT_TARGET", "不能举报自己。");
    }

    if (targetType === "post") {
      const post = await this.store.getPostById(targetId);
      if (!post || post.status === "deleted") {
        throw new MemberCError(404, "POST_NOT_FOUND", "被举报的帖子不存在。");
      }
    } else if (targetType === "comment") {
      const comment = await this.store.getCommentById(targetId);
      if (!comment || comment.status === "deleted") {
        throw new MemberCError(404, "COMMENT_NOT_FOUND", "被举报的评论不存在。");
      }
    }

    const duplicate = await this.store.findOpenReport(actor.uid, targetType, targetId);
    if (duplicate) {
      throw new MemberCError(409, "DUPLICATE_REPORT", "你已举报过该内容，当前仍在审核队列中。");
    }

    return this.store.createReport({
      reporterUid: actor.uid,
      targetType,
      targetId,
      reason: sanitizePlainText(reason, 80),
      detail: sanitizePlainText(detail, 500),
      status: "open",
      resolvedBy: null,
      resolutionNote: null,
      resolvedAt: null,
    });
  }

  async submitAppeal(actor: ResolvedActor, rawBody: unknown): Promise<AppealRecord> {
    const parsed = createAppealSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "申诉参数不合法。");
    }

    const post = await this.store.getPostById(parsed.data.postId);
    if (!post || post.status === "deleted") {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在。");
    }
    requireOwner(post.uid, actor, "帖子申诉");
    if (post.status !== "rejected" && post.status !== "removed") {
      throw new MemberCError(422, "APPEAL_NOT_ALLOWED", "仅被驳回或被下架的帖子可提交申诉。");
    }

    return this.store.createAppeal({
      postId: post.id,
      authorUid: actor.uid,
      reason: sanitizePlainText(parsed.data.reason, 800),
      status: "open",
      resolvedBy: null,
      resolutionNote: null,
      resolvedAt: null,
    });
  }

  async listMyAppeals(actor: ResolvedActor): Promise<AppealRecord[]> {
    return this.store.listAppeals({ authorUid: actor.uid });
  }

  async setBlock(actor: ResolvedActor, targetUid: string, block: boolean) {
    if (!targetUid || targetUid === actor.uid) {
      throw new MemberCError(400, "INVALID_BLOCK_TARGET", "不能屏蔽自己。");
    }
    if (block) {
      await this.store.addBlock(actor.uid, targetUid);
      // 屏蔽后解除单向关注，避免关注流冲突
      await this.store.setFollow(actor.uid, targetUid, false);
    } else {
      await this.store.removeBlock(actor.uid, targetUid);
    }
    return { targetUserId: targetUid, blocked: block };
  }

  async listMyBlocks(actor: ResolvedActor): Promise<BlockRecord[]> {
    const records = await this.store.listBlocksForUser(actor.uid);
    const users = await this.store.getUsersByIds(records.map((r) => r.blockedUid));
    return records.map((r) => ({
      ...r,
      blockedUserName: users.get(r.blockedUid)?.nickname || r.blockedUid,
    }));
  }

  async getModerationQueue(actor: ResolvedActor) {
    requireModerator(actor);
    const [pendingPosts, publishedPosts, flaggedPosts, allReports, allAppeals, actions] = await Promise.all([
      this.store.listPosts({ statuses: ["pending_review"] }),
      this.store.listPosts({ statuses: ["published"] }),
      this.store.listPosts({ statuses: ["rejected", "removed"] }),
      this.store.listReports(),
      this.store.listAppeals(),
      this.store.listModerationActions(100),
    ]);

    const userMap = await this.store.getUsersByIds([
      ...pendingPosts.map((p) => p.uid),
      ...publishedPosts.map((p) => p.uid),
      ...flaggedPosts.map((p) => p.uid),
    ]);

    const toDto = (p: CommunityPostRecord) =>
      toPublicPostDTO(p, userMap.get(p.uid) ?? null, { viewerUid: actor.uid, viewerIsModerator: true });

    const rejectedPosts = flaggedPosts.filter((p) => p.status === "rejected");
    const removedPosts = flaggedPosts.filter((p) => p.status === "removed");
    const openReports = allReports.filter((r) => r.status === "open");
    const resolvedReports = allReports.filter((r) => r.status !== "open");
    const openAppeals = allAppeals.filter((a) => a.status === "open");
    const resolvedAppeals = allAppeals.filter((a) => a.status !== "open");

    return {
      pendingPosts: pendingPosts.map(toDto),
      publishedPosts: publishedPosts.map(toDto),
      flaggedPosts: flaggedPosts.map(toDto),
      rejectedPosts: rejectedPosts.map(toDto),
      removedPosts: removedPosts.map(toDto),
      openReports,
      resolvedReports,
      openAppeals,
      resolvedAppeals,
      recentActions: actions,
      counts: {
        pending: pendingPosts.length,
        published: publishedPosts.length,
        rejected: rejectedPosts.length,
        removed: removedPosts.length,
        openReports: openReports.length,
        openAppeals: openAppeals.length,
        actions: actions.length,
      },
    };
  }

  async reviewPost(postId: string, actor: ResolvedActor, rawBody: unknown): Promise<{ post: PublicPostDTO; audit: ModerationActionRecord }> {
    requireModerator(actor);
    const parsed = reviewPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "审核参数不合法。");
    }

    const post = await this.store.getPostById(postId);
    if (!post || post.status === "deleted") {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在。");
    }

    const targetMap: Record<"approve" | "reject" | "remove" | "restore", PostStatus> = {
      approve: "published",
      reject: "rejected",
      remove: "removed",
      restore: "published",
    };
    const toStatus = targetMap[parsed.data.decision];
    try {
      assertPostTransition(post.status, toStatus);
    } catch {
      throw new MemberCError(422, "INVALID_STATUS_TRANSITION", `不允许从 ${post.status} 直接流转至 ${toStatus}。`);
    }

    const now = new Date().toISOString();
    const reason = sanitizePlainText(parsed.data.reason, 500);
    const updated = await this.store.updatePost(post.id, {
      status: toStatus,
      reviewedBy: actor.uid,
      reviewedAt: now,
      reviewNote: reason,
      ...(toStatus === "published" ? { publishedAt: post.publishedAt ?? now } : {}),
    });

    const audit = await this.store.createModerationAction({
      moderatorUid: actor.uid,
      targetType: "post",
      targetId: post.id,
      action: parsed.data.decision,
      fromStatus: post.status,
      toStatus,
      reason,
      metadata: { authorUid: post.uid },
    });

    if (post.uid !== actor.uid) {
      await this.store.createNotification({
        recipientUid: post.uid,
        actorUid: actor.uid,
        type: "moderation",
        targetType: "post",
        targetId: post.id,
        dedupeKey: `moderation:post:${post.id}:${audit.id}`,
        payload: {
          decision: parsed.data.decision,
          toStatus,
          reason,
          postTitle: post.title || post.content.slice(0, 32),
        },
        isRead: false,
        readAt: null,
      });
    }

    const author = await this.store.getUser(post.uid).catch(() => null);
    return {
      post: toPublicPostDTO(updated!, author, { viewerUid: actor.uid, viewerIsModerator: true }),
      audit,
    };
  }

  async resolveReport(reportId: string, actor: ResolvedActor, rawBody: unknown) {
    requireModerator(actor);
    const parsed = resolveReportSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "举报处理参数无效。");
    }

    const report = await this.store.getReportById(reportId);
    if (!report) {
      throw new MemberCError(404, "REPORT_NOT_FOUND", "举报记录不存在。");
    }

    const nextStatus = parsed.data.decision === "dismiss" ? "dismissed" : "actioned";
    if (!canTransitionReportStatus(report.status, nextStatus)) {
      throw new MemberCError(422, "INVALID_REPORT_TRANSITION", "该举报已被处理，不能重复流转。");
    }

    const now = new Date().toISOString();
    const note = sanitizePlainText(parsed.data.note, 500);
    if (parsed.data.decision === "remove_target") {
      if (report.targetType === "post") {
        const targetPost = await this.store.getPostById(report.targetId);
        if (targetPost && targetPost.status !== "deleted" && targetPost.status !== "removed") {
          await this.store.updatePost(targetPost.id, {
            status: "removed",
            reviewedBy: actor.uid,
            reviewedAt: now,
            reviewNote: note,
          });
        }
      } else if (report.targetType === "comment") {
        await this.store.updateComment(report.targetId, { status: "removed" });
      }
    }

    const updated = await this.store.updateReport(reportId, {
      status: nextStatus,
      resolvedBy: actor.uid,
      resolutionNote: note,
      resolvedAt: now,
    });

    const audit = await this.store.createModerationAction({
      moderatorUid: actor.uid,
      targetType: "report",
      targetId: reportId,
      action: parsed.data.decision,
      fromStatus: report.status,
      toStatus: nextStatus,
      reason: note,
      metadata: { reportTargetType: report.targetType, reportTargetId: report.targetId },
    });

    return { report: updated, audit };
  }

  async resolveAppeal(appealId: string, actor: ResolvedActor, rawBody: unknown) {
    requireModerator(actor);
    const parsed = resolveAppealSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "申诉处理参数无效。");
    }

    const appeal = await this.store.getAppealById(appealId);
    if (!appeal) {
      throw new MemberCError(404, "APPEAL_NOT_FOUND", "申诉记录不存在。");
    }
    const nextStatus = parsed.data.decision === "approve" ? "approved" : "rejected";
    if (!canTransitionAppealStatus(appeal.status, nextStatus)) {
      throw new MemberCError(422, "INVALID_APPEAL_TRANSITION", "该申诉已处理，不能重复操作。");
    }

    const now = new Date().toISOString();
    const note = sanitizePlainText(parsed.data.note, 500);

    if (parsed.data.decision === "approve") {
      const post = await this.store.getPostById(appeal.postId);
      if (post && (post.status === "removed" || post.status === "rejected")) {
        await this.store.updatePost(post.id, {
          status: "published",
          publishedAt: post.publishedAt ?? now,
          reviewedBy: actor.uid,
          reviewedAt: now,
          reviewNote: note,
        });
      }
    }

    const updated = await this.store.updateAppeal(appealId, {
      status: nextStatus,
      resolvedBy: actor.uid,
      resolutionNote: note,
      resolvedAt: now,
    });

    const audit = await this.store.createModerationAction({
      moderatorUid: actor.uid,
      targetType: "appeal",
      targetId: appealId,
      action: parsed.data.decision,
      fromStatus: appeal.status,
      toStatus: nextStatus,
      reason: note,
      metadata: { postId: appeal.postId },
    });

    return { appeal: updated, audit };
  }

  async checkRecreationAuthorization(postId: string, viewer: ResolvedActor | null): Promise<RecreationAuthorizationDTO> {
    const post = await this.store.getPostById(postId);
    const checkedAt = new Date().toISOString();
    if (!post || post.status === "deleted") {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在。");
    }

    const blockedPeers = await this.getBlockedPeerSet(viewer?.uid);
    if (blockedPeers.has(post.uid)) {
      return {
        postId: post.id,
        allowed: false,
        reason: "存在屏蔽关系，无法使用该内容进行复刻。",
        authorUid: post.uid,
        adaptedSeasons: [],
        colorPalette: [],
        outfitItems: [],
        sourceType: post.sourceType,
        isAiGenerated: post.isAiGenerated,
        checkedAt,
        contractVersion: "1.0",
      };
    }

    if (post.status !== "published") {
      return {
        postId: post.id,
        allowed: false,
        reason: "该帖子已下架或处于非公开状态，禁止发起新的复刻。",
        authorUid: post.uid,
        adaptedSeasons: [],
        colorPalette: [],
        outfitItems: [],
        sourceType: post.sourceType,
        isAiGenerated: post.isAiGenerated,
        checkedAt,
        contractVersion: "1.0",
      };
    }

    if (!post.allowRecreation) {
      return {
        postId: post.id,
        allowed: false,
        reason: "作者已关闭该帖子的复刻授权，禁止发起新的复刻。",
        authorUid: post.uid,
        adaptedSeasons: [],
        colorPalette: [],
        outfitItems: [],
        sourceType: post.sourceType,
        isAiGenerated: post.isAiGenerated,
        checkedAt,
        contractVersion: "1.0",
      };
    }

    return {
      postId: post.id,
      allowed: true,
      reason: null,
      authorUid: post.uid,
      adaptedSeasons: post.adaptedSeasons,
      colorPalette: post.colorPalette,
      outfitItems: post.outfitItems,
      sourceType: post.sourceType,
      isAiGenerated: post.isAiGenerated,
      checkedAt,
      contractVersion: "1.0",
    };
  }

  async recordConfirmedRecreationEvent(postId: string, actor: ResolvedActor, rawBody: unknown) {
    const parsed = recreationEventSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "复刻确认事件格式无效。");
    }

    const authCheck = await this.checkRecreationAuthorization(postId, actor);
    if (!authCheck.allowed) {
      throw new MemberCError(403, "RECREATION_FORBIDDEN", authCheck.reason ?? "当前不允许复刻该帖子。");
    }

    const result = await this.store.recordEngagementEvent({
      postId,
      eventType: "recreation_confirmed",
      actorUid: actor.uid,
      dedupeKey: parsed.data.dedupeKey,
      metadata: parsed.data.recreationId ? { recreationId: parsed.data.recreationId } : null,
    });

    return {
      postId,
      recorded: result.created,
      recreationCount: result.count,
    };
  }

  async reconcilePostStats(postId: string) {
    const post = await this.store.getPostById(postId);
    if (!post) {
      throw new MemberCError(404, "POST_NOT_FOUND", "帖子不存在。");
    }
    const [likes, comments, favorites, views, recreations] = await Promise.all([
      this.store.countPostLikes(postId),
      this.store.countPublishedComments(postId),
      this.store.countPostFavorites(postId),
      this.store.countEngagementEvents(postId, "view"),
      this.store.countEngagementEvents(postId, "recreation_confirmed"),
    ]);

    const updated = await this.store.updatePost(postId, {
      likeCount: Math.max(0, likes),
      commentCount: Math.max(0, comments),
      favoriteCount: Math.max(0, favorites),
      viewCount: Math.max(0, views),
      recreationCount: Math.max(0, recreations),
    });

    return {
      postId,
      views: updated?.viewCount ?? views,
      likes: updated?.likeCount ?? likes,
      comments: updated?.commentCount ?? comments,
      favorites: updated?.favoriteCount ?? favorites,
      recreations: updated?.recreationCount ?? recreations,
    };
  }

  async getPersonalDashboard(actor: ResolvedActor): Promise<PersonalCenterDashboardDTO> {
    const account = await this.ensureUserAccount(actor);

    const [diagnosisRes, postsRes, favsRes, followingRes, notifsRes, crossRes] = await Promise.allSettled([
      this.store.getLatestDiagnosis(actor.uid),
      this.store.listPosts({ uid: actor.uid }),
      this.store.listUserFavorites(actor.uid),
      this.store.listFollowing(actor.uid),
      this.store.listNotifications(actor.uid, 50),
      this.store.getCrossModuleCounts(actor.uid),
    ]);

    const diagnosis = diagnosisRes.status === "fulfilled" ? diagnosisRes.value : null;
    const posts = (postsRes.status === "fulfilled" ? postsRes.value : []).filter((p) => p.status !== "deleted");
    const favorites = favsRes.status === "fulfilled" ? favsRes.value : [];
    const following = followingRes.status === "fulfilled" ? followingRes.value : [];
    const notifications = notifsRes.status === "fulfilled" ? notifsRes.value : [];
    const cross = crossRes.status === "fulfilled" ? crossRes.value : {};

    return {
      account: {
        uid: actor.uid,
        nickname: account.nickname || getCommunityUserName(actor.email ?? account.email),
        bio: account.bio,
        avatarUrl: account.avatarUrl || null,
        role: actor.role,
        legacyRole: account.legacyRole,
        onboardingCompleted: account.onboardingCompleted,
        personaSkipped: account.personaSkipped,
      },
      aestheticArchive:
        diagnosisRes.status === "fulfilled"
          ? {
              status: "ok",
              seasonType: diagnosis?.hasValidSeasonResult && diagnosis.seasonType ? diagnosis.seasonType : null,
              diagnosisStatus: diagnosis?.diagnosisStatus ?? null,
              seasonUncertain: isDiagnosisUncertain(diagnosis),
              colorPalette: diagnosis?.colorPalette ?? [],
              hasQuestionnaire: Boolean(account.profile),
            }
          : {
              status: "error",
              seasonType: null,
              diagnosisStatus: null,
              seasonUncertain: true,
              colorPalette: [],
              hasQuestionnaire: Boolean(account.profile),
              error: "个人色彩档案暂时不可用",
            },
      cDomainSummary: {
        postCount: posts.length,
        publishedCount: posts.filter((p) => p.status === "published").length,
        pendingCount: posts.filter((p) => p.status === "pending_review").length,
        favoriteCount: favorites.length,
        followingCount: following.length,
        unreadNotifications: notifications.filter((n) => !n.isRead).length,
        totalViews: posts.reduce((s, p) => s + p.viewCount, 0),
        totalLikes: posts.reduce((s, p) => s + p.likeCount, 0),
        totalComments: posts.reduce((s, p) => s + p.commentCount, 0),
        totalFavorites: posts.reduce((s, p) => s + p.favoriteCount, 0),
        totalRecreations: posts.reduce((s, p) => s + p.recreationCount, 0),
      },
      integrations: {
        wardrobe:
          typeof cross.wardrobeCount === "number"
            ? { status: "available", itemCount: cross.wardrobeCount, href: "/wardrobe" }
            : {
                status: "unavailable",
                itemCount: 0,
                href: "/wardrobe",
                error: cross.wardrobeError ?? "衣橱数据暂时不可用",
              },
        diagnoses:
          typeof cross.diagnosisCount === "number"
            ? { status: "available", recordCount: cross.diagnosisCount, href: "/history" }
            : {
                status: "unavailable",
                recordCount: 0,
                href: "/history",
                error: cross.diagnosisError ?? "诊断历史暂时不可用",
              },
        outfitRecords:
          typeof cross.outfitCount === "number"
            ? { status: "available", recordCount: cross.outfitCount, href: "/outfit" }
            : {
                status: "unavailable",
                recordCount: 0,
                href: "/outfit",
                error: cross.outfitError ?? "穿搭记录暂时不可用",
              },
        aiCreationDrafts: {
          status: "pending_integration",
          label: "AI 创作草稿箱（成员 B 联调预留）",
          contractNote: "待成员 B 接入 /api/me/drafts 授权摘要契约后展示真实草稿；当前可前往站内发布页或穿搭灵感页体验。",
          href: "/community/publish",
        },
        wishList: {
          status: "pending_integration",
          label: "心愿单与灵感库（成员 A 联调预留）",
          contractNote: "待成员 A 接入心愿单与复刻详情后直接联动收藏引用；当前收藏分类已在个人中心正常保存。",
          href: "/wardrobe",
        },
        socialAccounts: {
          status: "pending_integration",
          label: "外部社交账号与分发管理（成员 D 联调预留）",
          contractNote: "待成员 D 接入外部 OAuth 与渠道分发状态接口；外部渠道凭证不存入成员 C 数据表。",
          href: "/settings",
        },
      },
    };
  }

  // ------------------------------------------------------------------
  // C07（P1）：关注与消息通知
  // ------------------------------------------------------------------
  async setFollow(actor: ResolvedActor, targetUid: string, follow: boolean) {
    if (!targetUid || targetUid === actor.uid) {
      throw new MemberCError(400, "INVALID_FOLLOW_TARGET", "不能关注自己。");
    }

    const blockedPeers = await this.getBlockedPeerSet(actor.uid);
    if (follow && blockedPeers.has(targetUid)) {
      throw new MemberCError(403, "BLOCKED_INTERACTION", "存在屏蔽关系，无法关注该用户。");
    }

    const targetAccount = await this.store.getUser(targetUid);
    if (follow && !targetAccount) {
      throw new MemberCError(404, "USER_NOT_FOUND", "目标用户不存在。");
    }

    const changed = await this.store.setFollow(actor.uid, targetUid, follow);
    if (follow && changed) {
      const actorAccount = await this.ensureUserAccount(actor);
      await this.store.createNotification({
        recipientUid: targetUid,
        actorUid: actor.uid,
        type: "follow",
        targetType: "user",
        targetId: actor.uid,
        dedupeKey: `follow:${actor.uid}:${targetUid}`,
        payload: {
          actorName: actorAccount.nickname || getCommunityUserName(actor.email),
        },
        isRead: false,
        readAt: null,
      });
    }

    return {
      following: follow,
      followerCount: await this.store.countFollowers(targetUid),
    };
  }

  async listFollowing(actor: ResolvedActor): Promise<FollowRecord[]> {
    const [follows, blockedPeers] = await Promise.all([
      this.store.listFollowing(actor.uid),
      this.getBlockedPeerSet(actor.uid),
    ]);

    const visible = follows.filter((f) => !blockedPeers.has(f.followingUid));
    const userMap = await this.store.getUsersByIds(visible.map((f) => f.followingUid));
    return visible.map((f) => {
      const u = userMap.get(f.followingUid);
      return {
        ...f,
        followingUserName: u?.nickname || getCommunityUserName(u?.email),
        followingAvatarUrl: u?.avatarUrl || null,
      };
    });
  }

  async listNotifications(actor: ResolvedActor): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
    const [raw, blockedPeers] = await Promise.all([
      this.store.listNotifications(actor.uid, 50),
      this.getBlockedPeerSet(actor.uid),
    ]);

    // 过滤被屏蔽的触发者，以及已删除/不可访问目标帖子的互动通知
    const postTargetIds = Array.from(
      new Set(
        raw
          .filter((n) => n.targetType === "post" || n.targetType === "comment")
          .map((n) => n.targetId),
      ),
    );
    const posts = await Promise.all(postTargetIds.map((id) => this.store.getPostById(id)));
    const postMap = new Map<string, CommunityPostRecord>();
    postTargetIds.forEach((id, i) => {
      if (posts[i]) postMap.set(id, posts[i]!);
    });

    const filtered = raw.filter((n) => {
      if (n.type !== "moderation" && blockedPeers.has(n.actorUid)) {
        return false;
      }
      if (n.targetType === "post" || n.targetType === "comment") {
        const post = postMap.get(n.targetId);
        if (!post || post.status === "deleted") {
          return false;
        }
        if (n.type !== "moderation" && post.status !== "published" && post.uid !== actor.uid) {
          return false;
        }
        if (n.type !== "moderation" && post.status === "removed") {
          return false;
        }
      }
      return true;
    });

    return {
      notifications: filtered,
      unreadCount: filtered.filter((n) => !n.isRead).length,
    };
  }

  async markNotificationsRead(actor: ResolvedActor, rawBody: unknown): Promise<{ markedCount: number }> {
    const parsed = markNotificationsReadSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "通知已读参数无效。");
    }

    const markedCount = parsed.data.markAll
      ? await this.store.markNotificationsRead(actor.uid)
      : parsed.data.notificationIds?.length
        ? await this.store.markNotificationsRead(actor.uid, parsed.data.notificationIds)
        : 0;

    return { markedCount };
  }
}
