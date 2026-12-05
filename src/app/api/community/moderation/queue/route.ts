import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCModerator } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCModerator();
    const queue = await getMemberCService().getModerationQueue(actor);
    return NextResponse.json({ success: true, ...queue });
  } catch (error) {
    return handleMemberCApiError("api/community/moderation/queue", error);
  }
}
