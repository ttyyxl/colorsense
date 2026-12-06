import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const result = await getMemberCService().listNotifications(actor);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/me/notifications", error);
  }
}
