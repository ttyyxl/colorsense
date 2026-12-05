import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import {
  getMemberCService,
  getOptionalMemberCUser,
  requireMemberCUser,
} from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const viewer = await getOptionalMemberCUser();
    const url = new URL(request.url);
    const cursor = Math.max(0, Number(url.searchParams.get("cursor") ?? 0) || 0);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 20) || 20));
    const result = await getMemberCService().listPostComments(params.id, viewer, { cursor, limit });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/comments", error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const comment = await getMemberCService().createPostComment(params.id, actor, body);
    return NextResponse.json({ success: true, id: comment.id, comment }, { status: 201 });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/comments", error);
  }
}
