import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";

interface RouteContext {
  params: { id: string };
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const result = await getMemberCService().recordConfirmedRecreationEvent(params.id, actor, body);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/recreation-events", error);
  }
}
