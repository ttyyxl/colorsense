import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const profile = await getMemberCService().getMyProfile(actor);
    return NextResponse.json({ success: true, profile });
  } catch (error) {
    return handleMemberCApiError("api/me/profile", error);
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const profile = await getMemberCService().patchMyProfile(actor, body);
    return NextResponse.json({ success: true, profile });
  } catch (error) {
    return handleMemberCApiError("api/me/profile", error);
  }
}
