import { NextResponse } from "next/server";
import type { CommunityPostRecord } from "@/lib/member-c/types";
import { MemberCError } from "@/lib/server/member-c/errors";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import {
  getCommunityMediaStorage,
  isValidCommunityMediaId,
} from "@/lib/server/member-c/media-storage";
import {
  getMemberCService,
  getMemberCStore,
  getOptionalMemberCUser,
  requireMemberCUser,
} from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function postReferencesMediaUrl(post: CommunityPostRecord, mediaUrl: string): boolean {
  if (post.coverUrl === mediaUrl) {
    return true;
  }
  return post.media.some((item) => item.url === mediaUrl);
}

export async function GET(
  _request: Request,
  context: { params: { id: string } },
) {
  try {
    const rawId = decodeURIComponent(context.params.id ?? "").trim();
    if (!isValidCommunityMediaId(rawId)) {
      throw new MemberCError(400, "INVALID_MEDIA_ID", "无效的媒体资源标识。");
    }

    const mediaId = rawId.toLowerCase();
    const storage = getCommunityMediaStorage();
    const meta = await storage.getMetadata(mediaId);
    if (!meta) {
      throw new MemberCError(404, "MEDIA_NOT_FOUND", "图片资源不存在或已被移除。");
    }

    const mediaUrl = `/api/community/media/${mediaId}`;
    const store = getMemberCStore();
    const [allPosts, viewer] = await Promise.all([
      store.listPosts({}),
      getOptionalMemberCUser(),
    ]);

    const referencingPosts = allPosts.filter((post) => postReferencesMediaUrl(post, mediaUrl));
    const isModerator = Boolean(viewer && (viewer.role === "admin" || viewer.role === "moderator"));
    const publishedPosts = referencingPosts.filter((post) => post.status === "published");

    let allowed = false;
    let isPublicResponse = false;

    if (publishedPosts.length > 0) {
      if (!viewer || isModerator) {
        allowed = true;
        isPublicResponse = !isModerator;
      } else {
        const blocks = await store.listAllBlocksInvolving(viewer.uid).catch(() => []);
        const blockedPeers = new Set<string>();
        for (const item of blocks) {
          blockedPeers.add(item.blockerUid === viewer.uid ? item.blockedUid : item.blockerUid);
        }
        allowed = publishedPosts.some((post) => !blockedPeers.has(post.uid));
        isPublicResponse = allowed;
      }
    } else if (
      referencingPosts.length > 0 &&
      referencingPosts.every((post) => post.status === "deleted")
    ) {
      if (isModerator) {
        allowed = true;
      } else {
        throw new MemberCError(404, "MEDIA_NOT_FOUND", "关联作品已删除，图片不再提供访问。");
      }
    } else {
      // Newly uploaded unattached draft OR pending/rejected/hidden/removed post media:
      // strictly restricted to asset owner, referencing post author, or authorized moderator/admin.
      if (viewer) {
        const isOwner = viewer.uid === meta.ownerUid;
        const isPostAuthor = referencingPosts.some((post) => post.uid === viewer.uid);
        allowed = isModerator || isOwner || isPostAuthor;
      }
    }

    if (!allowed) {
      throw new MemberCError(403, "MEDIA_FORBIDDEN", "该图片尚未审核公开，仅作者与审核人员可查看。");
    }

    const loaded = await storage.getObject(mediaId);
    if (!loaded) {
      throw new MemberCError(404, "MEDIA_NOT_FOUND", "图片资源不存在或已被移除。");
    }

    return new NextResponse(new Uint8Array(loaded.buffer), {
      status: 200,
      headers: {
        "Content-Type": loaded.meta.mimeType,
        "Content-Length": String(loaded.buffer.length),
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename="${mediaId}${loaded.meta.extension}"`,
        "Cache-Control": isPublicResponse
          ? "public, max-age=300, stale-while-revalidate=600"
          : "private, no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    return handleMemberCApiError("api/community/media/[id]", error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: { id: string } },
) {
  try {
    const actor = await requireMemberCUser();
    const rawId = decodeURIComponent(context.params.id ?? "").trim();
    const result = await getMemberCService().deleteCommunityMediaAsset(rawId, actor);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMemberCApiError("api/community/media/[id]", error);
  }
}
