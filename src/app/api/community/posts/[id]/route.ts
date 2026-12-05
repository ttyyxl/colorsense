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
    const viewKey = request.headers.get("x-view-session")?.trim() || undefined;
    const post = await getMemberCService().getPostDetail(params.id, viewer, viewKey);
    return NextResponse.json({ success: true, post });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id", error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const post = await getMemberCService().updatePostByAuthor(params.id, actor, body);
    return NextResponse.json({ success: true, post });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id", error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const result = await getMemberCService().deletePostByAuthor(params.id, actor);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id", error);
  }
}
