import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { listUserDrafts, saveUserDraft } from "@/lib/server/creation-drafts";
import { DraftSaveInputSchema, type DraftSaveInput } from "@/lib/creation-draft-schema";

export const runtime = "nodejs";

export async function GET() {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const drafts = await listUserDrafts(user.uid);
    return NextResponse.json({ success: true, drafts });
  } catch (error) {
    console.error("[creation-drafts] list failed", error);
    return NextResponse.json({ success: false, error: "LIST_FAILED" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "VALIDATION_ERROR" }, { status: 400 });
  }

  const parsed = DraftSaveInputSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "VALIDATION_ERROR", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const input: DraftSaveInput = parsed.data;

  try {
    const draft = await saveUserDraft(user.uid, input);
    return NextResponse.json({ success: true, draft });
  } catch (error) {
    console.error("[creation-drafts] save failed", error);
    return NextResponse.json({ success: false, error: "SAVE_FAILED" }, { status: 500 });
  }
}
