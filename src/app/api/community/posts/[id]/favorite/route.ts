import { NextResponse } from "next/server";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";

interface RouteContext {
  params: { id: string };
}

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    let body: unknown = {};
    const text = await request.text();
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        return NextResponse.json({ success: false, error: "INVALID_JSON", message: "请求体 JSON 无效。" }, { status: 400 });
      }
    }
    const result = await getMemberCService().setFavorite(params.id, actor, body);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/favorite", error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireMemberCUser();
    const result = await getMemberCService().removeFavorite(params.id, actor);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleMemberCApiError("api/community/posts/:id/favorite", error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  return PUT(request, context);
}

void parseJsonBody;
