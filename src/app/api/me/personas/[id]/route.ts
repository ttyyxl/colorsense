import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const persona = await getMemberCService().getMyPersonaById(actor, params.id);
    return NextResponse.json({ success: true, persona });
  } catch (error) {
    return handleMemberCApiError("api/me/personas/:id", error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const data = await getMemberCService().updateMyPersona(actor, params.id, body);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/personas/:id", error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const data = await getMemberCService().deleteMyPersona(actor, params.id);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/personas/:id", error);
  }
}
