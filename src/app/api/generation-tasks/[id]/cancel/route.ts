import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { GenerationTaskError, cancelGenerationTask } from "@/lib/server/generation-tasks";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { task } = await cancelGenerationTask(user.uid, params.id);
    return NextResponse.json({ success: true, task });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] cancel failed", error);
    return NextResponse.json({ success: false, error: "CANCEL_FAILED" }, { status: 500 });
  }
}
