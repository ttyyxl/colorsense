import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";

interface RouteContext {
  params: { targetUserId: string };
}

export async function PUT(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const result = await getMemberCService().setBlock(actor, params.targetUserId, true);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/me/blocks/:targetUserId", error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const result = await getMemberCService().setBlock(actor, params.targetUserId, false);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/me/blocks/:targetUserId", error);
  }
}
