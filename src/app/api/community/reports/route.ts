import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = await parseJsonBody(request);
    const report = await getMemberCService().submitReport(actor, body);
    return NextResponse.json({ success: true, report }, { status: 201 });
  } catch (error) {
    return handleMemberCApiError("api/community/reports", error);
  }
}
