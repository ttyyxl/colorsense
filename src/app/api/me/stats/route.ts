import { NextResponse } from "next/server";
import { MemberCError } from "@/lib/server/member-c/errors";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const { searchParams } = new URL(request.url);
    if (searchParams.has("uid") || searchParams.has("userId")) {
      throw new MemberCError(403, "FORBIDDEN_PARAM", "禁止通过查询参数指定 uid 或 userId，仅允许查询本人作品统计。");
    }
    const stats = await getMemberCService().getMyWorksStats(actor, {
      range: searchParams.get("range"),
      postId: searchParams.get("postId"),
    });
    return NextResponse.json({ success: true, stats });
  } catch (error) {
    return handleMemberCApiError("api/me/stats", error);
  }
}
