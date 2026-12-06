import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireMemberCAdmin();
    const { searchParams } = new URL(request.url);
    const analytics = await getMemberCService().getAdminOperationsAnalytics(actor, {
      range: searchParams.get("range"),
    });
    return NextResponse.json({ success: true, analytics });
  } catch (error) {
    return handleMemberCApiError("api/admin/analytics", error);
  }
}
