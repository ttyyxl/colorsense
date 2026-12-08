import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { GenerationTaskError, getGenerationTask, runGenerationTask, setTaskCover } from "@/lib/server/generation-tasks";
import { isTerminalTaskStatus } from "@/lib/generation-task";
import { TaskCoverPatchSchema } from "@/lib/result-management";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { task, items } = await getGenerationTask(user.uid, params.id);
    // 服务重启或请求中断导致任务停在 queued/running 时，轮询会顺带恢复执行。
    if (!isTerminalTaskStatus(task.status)) {
      void runGenerationTask(task.id);
    }
    return NextResponse.json({ success: true, task, items });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] detail failed", error);
    return NextResponse.json({ success: false, error: "DETAIL_FAILED" }, { status: 500 });
  }
}

/** 设置/清除任务封面（结果管理）。 */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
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
  const parsed = TaskCoverPatchSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: "VALIDATION_ERROR" }, { status: 400 });
  }

  try {
    const { task, items } = await setTaskCover(user.uid, params.id, parsed.data.coverItemId);
    return NextResponse.json({ success: true, task, items });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] cover failed", error);
    return NextResponse.json({ success: false, error: "COVER_FAILED" }, { status: 500 });
  }
}
