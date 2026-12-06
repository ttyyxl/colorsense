import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const me = await getMemberCService().getMe(actor);
    return NextResponse.json({ success: true, user: me });
  } catch (error) {
    return handleMemberCApiError("api/me", error);
  }
}
