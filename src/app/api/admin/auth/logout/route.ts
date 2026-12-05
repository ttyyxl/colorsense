import { NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME, buildAdminCookieOptions } from "@/lib/server/member-c/admin-crypto";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getAdminService, getOptionalMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const actor = await getOptionalMemberCAdmin();
    if (actor) {
      await getAdminService().logout(actor);
    }
    const response = NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", buildAdminCookieOptions(0));
    return response;
  } catch (error) {
    return handleMemberCApiError("api/admin/auth/logout", error);
  }
}
