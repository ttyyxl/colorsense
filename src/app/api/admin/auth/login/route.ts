import { NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME, buildAdminCookieOptions } from "@/lib/server/member-c/admin-crypto";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getAdminService } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    const { admin, token, maxAgeSeconds } = await getAdminService().login(body);
    const response = NextResponse.json(
      { success: true, admin },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, buildAdminCookieOptions(maxAgeSeconds));
    return response;
  } catch (error) {
    return handleMemberCApiError("api/admin/auth/login", error);
  }
}
