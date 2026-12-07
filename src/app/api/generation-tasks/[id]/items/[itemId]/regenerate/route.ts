import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import {
  GenerationTaskError,
  regenerateTaskItem,
  runSingleGenerationItem,
} from "@/lib/server/generation-tasks";

export const runtime = "nodejs";

/** 单张重生：保持原图历史，成功后额外计 1 点额度。 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string; itemId: string } },
) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { task, items } = await regenerateTaskItem(user.uid, params.id, params.itemId);
    void runSingleGenerationItem(task.id, params.itemId);
    return NextResponse.json({ success: true, task, items });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] regenerate failed", error);
    return NextResponse.json({ success: false, error: "REGENERATE_FAILED" }, { status: 500 });
  }
}
