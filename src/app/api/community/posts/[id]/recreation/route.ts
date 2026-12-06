import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, getOptionalMemberCRegularUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const viewer = await getOptionalMemberCRegularUser();
    const recreation = await getMemberCService().checkRecreationAuthorization(params.id, viewer);
    return NextResponse.json({ success: true, recreation });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/recreation", error);
  }
}
