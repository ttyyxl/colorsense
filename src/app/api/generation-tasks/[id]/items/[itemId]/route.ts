import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { GenerationTaskError, updateTaskItem } from "@/lib/server/generation-tasks";
import { ResultItemPatchSchema } from "@/lib/result-management";

export const runtime = "nodejs";

/** 选图 / 排序 / 裁剪：更新单张结果。 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string; itemId: string } },
) {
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
  const parsed = ResultItemPatchSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: "VALIDATION_ERROR" }, { status: 400 });
  }

  try {
    const { task, items } = await updateTaskItem(user.uid, params.id, params.itemId, parsed.data);
    return NextResponse.json({ success: true, task, items });
  } catch (error) {
    if (error instanceof GenerationTaskError) {
      return NextResponse.json({ success: false, error: error.code, message: error.message }, { status: error.status });
    }
    console.error("[generation-tasks] item patch failed", error);
    return NextResponse.json({ success: false, error: "ITEM_PATCH_FAILED" }, { status: 500 });
  }
}
