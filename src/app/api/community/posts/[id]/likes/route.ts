import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import {
  getMemberCService,
  getMemberCStore,
  requireMemberCUser,
} from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const liked = await getMemberCStore().getLike(params.id, actor.uid);
    return NextResponse.json({ success: true, liked });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/likes", error);
  }
}

export async function POST(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const currentLiked = await getMemberCStore().getLike(params.id, actor.uid);
    const result = await getMemberCService().setPostLike(params.id, actor, !currentLiked);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/likes", error);
  }
}
