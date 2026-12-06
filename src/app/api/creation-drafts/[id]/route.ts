import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { deleteUserDraft, getUserDraft } from "@/lib/server/creation-drafts";

export const runtime = "nodejs";

interface RouteContext {
  params: {
    id: string;
  };
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const draft = await getUserDraft(params.id, user.uid);
    if (!draft) {
      return NextResponse.json({ success: false, error: "NOT_FOUND" }, { status: 404 });
    }
    return NextResponse.json({ success: true, draft });
  } catch (error) {
    console.error("[api/creation-drafts/:id] load failed", {
      draftId: params.id,
      message: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ success: false, error: "LOAD_FAILED" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    await deleteUserDraft(params.id, user.uid);
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "NOT_FOUND_OR_FORBIDDEN") {
      return NextResponse.json({ success: false, error: "NOT_FOUND" }, { status: 404 });
    }
    console.error("[api/creation-drafts/:id] delete failed", {
      draftId: params.id,
      message,
    });
    return NextResponse.json({ success: false, error: "DELETE_FAILED" }, { status: 500 });
  }
}
