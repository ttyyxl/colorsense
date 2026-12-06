import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";

interface RouteContext {
  params: { id: string };
}

export async function POST(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const data = await getMemberCService().selectActivePersona(actor, params.id);
    return NextResponse.json({ success: true, ...data });
  } catch (error) {
    return handleMemberCApiError("api/me/personas/:id/select", error);
  }
}
