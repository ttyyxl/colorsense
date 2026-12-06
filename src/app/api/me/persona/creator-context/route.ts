import { NextResponse } from "next/server";
import type { CreatorContextRequest } from "@/lib/member-c/types";
import { handleMemberCApiError, parseJsonBody } from "@/lib/server/member-c/http";
import { getMemberCService, requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const { searchParams } = new URL(request.url);
    const overrides: CreatorContextRequest = {
      personaId: searchParams.get("personaId") || undefined,
      overrideStyle: searchParams.get("overrideStyle") || undefined,
      overrideTone: searchParams.get("overrideTone") || undefined,
      overridePlatform: searchParams.get("overridePlatform") || undefined,
      overrideVisualPreference: searchParams.get("overrideVisualPreference") || undefined,
    };
    const context = await getMemberCService().getCreatorContext(actor, overrides);
    return NextResponse.json({ success: true, context });
  } catch (error) {
    return handleMemberCApiError("api/me/persona/creator-context", error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();
    const body = (await parseJsonBody(request)) as CreatorContextRequest;
    const context = await getMemberCService().getCreatorContext(actor, body ?? {});
    return NextResponse.json({ success: true, context });
  } catch (error) {
    return handleMemberCApiError("api/me/persona/creator-context", error);
  }
}
