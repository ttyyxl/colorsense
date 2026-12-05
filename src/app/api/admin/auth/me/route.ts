import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getAdminService, requireMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCAdmin();
    const admin = await getAdminService().getSessionInfo(actor);
    return NextResponse.json({ success: true, admin });
  } catch (error) {
    return handleMemberCApiError("api/admin/auth/me", error);
  }
}
