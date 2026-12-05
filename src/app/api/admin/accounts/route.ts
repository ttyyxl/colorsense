import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getAdminService, requireMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCAdmin();
    const accounts = await getAdminService().listAccounts(actor);
    return NextResponse.json({ success: true, accounts });
  } catch (error) {
    return handleMemberCApiError("api/admin/accounts", error);
  }
}
