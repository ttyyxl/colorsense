import { NextResponse } from "next/server";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const url = new URL(request.url);
    const scene = url.searchParams.get("scene")?.trim() || undefined;
    const style = url.searchParams.get("style")?.trim() || undefined;
    const favorites = await getMemberCService().listMyFavorites(actor, { scene, style });
    return NextResponse.json({ success: true, favorites });
  } catch (error) {
    return handleMemberCApiError("api/me/favorites", error);
  }
}
