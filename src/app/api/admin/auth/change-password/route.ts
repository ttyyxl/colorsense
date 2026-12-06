import { NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME, buildAdminCookieOptions } from "@/lib/server/member-c/admin-crypto";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getAdminService, requireMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCAdmin();
    const body = await parseJsonBody(request);
    const { token, maxAgeSeconds } = await getAdminService().changePassword(actor, body);
    const response = NextResponse.json({ success: true });
    response.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, buildAdminCookieOptions(maxAgeSeconds));
    return response;
  } catch (error) {
    return handleMemberCApiError("api/admin/auth/change-password", error);
  }
}
