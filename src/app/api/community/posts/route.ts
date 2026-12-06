import { NextResponse } from "next/server";
import { parseFeedQuery } from "@/lib/member-c/validation";
import { MemberCError } from "@/lib/server/member-c/errors";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import {
  getMemberCService,
  getOptionalMemberCRegularUser,
  requireMemberCUser,
} from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const viewer = await getOptionalMemberCRegularUser();
    const url = new URL(request.url);
    const parsed = parseFeedQuery(url.searchParams);
    if (!parsed.ok) {
      throw new MemberCError(400, parsed.error, "信息流查询或筛选参数不合法。");
    }

    const result = await getMemberCService().listCommunityFeed(viewer, parsed.query);
    return NextResponse.json({
      success: true,
      posts: result.posts,
      total: result.total,
      nextCursor: result.nextCursor,
      viewerSeason: result.viewerSeason,
      feedNotice: result.feedNotice,
    });
  } catch (error) {
    return handleMemberCApiError("api/community/posts", error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const result = await getMemberCService().submitPost(actor, body);
    return NextResponse.json(
      {
        success: true,
        id: result.post.id,
        post: result.post,
        deduplicated: result.deduplicated,
      },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (error) {
    return handleMemberCApiError("api/community/posts", error);
  }
}
