import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const data = await getMemberCService().getMyPersona(actor);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/persona", error);
  }
}

export async function PUT(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const data = await getMemberCService().putMyPersona(actor, body);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/persona", error);
  }
}
