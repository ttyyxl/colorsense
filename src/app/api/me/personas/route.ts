import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const data = await getMemberCService().listMyPersonas(actor);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/personas", error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const data = await getMemberCService().createMyPersona(actor, body);
    return NextResponse.json({ success: true, ...data }, { status: 201 });
  } catch (error) {
    return handleMemberCApiError("api/me/personas", error);
  }
}
