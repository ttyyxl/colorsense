import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getAdminService, requireMemberCAdmin } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCAdmin();
    const body = await parseJsonBody(request);
    const account = await getAdminService().setAccountActive(actor, params.id, body);
    return NextResponse.json({ success: true, account });
  } catch (error) {
    return handleMemberCApiError("api/admin/accounts/:id", error);
  }
}
