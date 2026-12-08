import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { GenerateTaskCreateSchema } from "@/lib/generation-task";
import {
  GenerationTaskError,
  createGenerationTask,
  listGenerationTasks,
  runGenerationTask,
} from "@/lib/server/generation-tasks";

export const runtime = "nodejs";

export async function GET() {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const tasks = await listGenerationTasks(user.uid);
    return NextResponse.json({ success: true, tasks });
  } catch (error) {
    console.error("[generation-tasks] list failed", error);
    return NextResponse.json({ success: false, error: "LIST_FAILED" }, { status: 500 });
  }
}

export async function POST(request: Request) {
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

  const parsed = GenerateTaskCreateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "VALIDATION_ERROR", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { task, items, created } = await createGenerationTask(user.uid, parsed.data);
    if (created) {
      // 后台执行，不阻塞响应；前端轮询任务详情获取逐图状态。
      void runGenerationTask(task.id);
    }
    return NextResponse.json({ success: true, task, items });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] create failed", error);
    return NextResponse.json({ success: false, error: "CREATE_FAILED" }, { status: 500 });
  }
}
