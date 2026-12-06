import { NextResponse } from "next/server";
import { getAdminService, getOptionalMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
} as const;

export async function GET() {
  try {
    const actor = await getOptionalMemberCAdmin();
    if (!actor || actor.authSource !== "admin_session") {
      return NextResponse.json(
        { authenticated: false, admin: null },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    const admin = await getAdminService().getSessionInfo(actor);
    if (!admin || (admin.role !== "admin" && admin.role !== "moderator")) {
      return NextResponse.json(
        { authenticated: false, admin: null },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      { authenticated: true, admin },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { authenticated: false, admin: null },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
}
