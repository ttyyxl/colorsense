import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireMemberCUser();
    const appeals = await getMemberCService().listMyAppeals(actor);
    return NextResponse.json({ success: true, appeals });
  } catch (error) {
    return handleMemberCApiError("api/me/appeals", error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const appeal = await getMemberCService().submitAppeal(actor, body);
    return NextResponse.json({ success: true, appeal }, { status: 201 });
  } catch (error) {
    return handleMemberCApiError("api/me/appeals", error);
  }
}
