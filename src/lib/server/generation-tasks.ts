import { isBlockingDiagnosisStatus, resolveDiagnosisStatusOf } from "@/lib/diagnosis-status";
import { normalizeCreationParams, type CreationParams } from "@/lib/create-parameters";
import { canRegenerateItem, type ResultItemPatch } from "@/lib/result-management";
import {
  canCancelTask,
  refundForFailures,
  resolveTaskOutcome,
  type GenerateTaskCreateInput,
  type GenerationItemStatus,
  type GenerationTask,
  type GenerationTaskItem,
  type GenerationTaskStatus,
} from "@/lib/generation-task";
import { getUserDiagnosis } from "./diagnoses";
import { pgInsert, pgSelect, pgSelectOne, pgUpdate } from "./pg";
import { buildTaskPrompt, readGenerationImageConfig, requestSeedreamImage } from "./generation-engine";

export class GenerationTaskError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GenerationTaskError";
  }
}

interface TaskRow {
  id: string;
  user_id: string;
  request_key: string;
  diagnosis_id: string;
  params: unknown;
  model: string;
  status: GenerationTaskStatus;
  total: number;
  succeeded: number;
  failed: number;
  quota_consumed: number;
  extra_quota: number;
  cover_item_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

interface ItemRow {
  id: string;
  task_id: string;
  position: number;
  status: GenerationItemStatus;
  image_url: string | null;
  error_code: string | null;
  is_selected: boolean;
  sort_order: number | null;
  crop: unknown;
  regenerate_count: number;
  started_at: string | null;
  finished_at: string | null;
}

function toTask(row: TaskRow): GenerationTask {
  return {
    id: row.id,
    userId: row.user_id,
    requestKey: row.request_key,
    diagnosisId: row.diagnosis_id,
    params: normalizeCreationParams((row.params ?? {}) as Partial<CreationParams>),
    model: row.model,
    status: row.status,
    total: row.total,
    succeeded: row.succeeded,
    failed: row.failed,
    quotaConsumed: row.quota_consumed,
    extraQuota: row.extra_quota ?? 0,
    coverItemId: row.cover_item_id ?? null,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    updatedAt: row.updated_at,
  };
}

function toItem(row: ItemRow): GenerationTaskItem {
  return {
    id: row.id,
    taskId: row.task_id,
    position: row.position,
    status: row.status,
    imageUrl: row.image_url,
    errorCode: row.error_code,
    selected: row.is_selected ?? false,
    sortOrder: row.sort_order ?? null,
    crop: (row.crop ?? null) as GenerationTaskItem["crop"],
    regenerateCount: row.regenerate_count ?? 0,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

async function loadItems(taskId: string): Promise<GenerationTaskItem[]> {
  const rows = await pgSelect<ItemRow>("cs_generation_task_items", {
    filters: [["task_id", "eq", taskId]],
    order: "position.asc",
  });
  return rows.map(toItem);
}

async function loadOwnedTask(uid: string, id: string): Promise<TaskRow | null> {
  return pgSelectOne<TaskRow>("cs_generation_tasks", {
    filters: [
      ["id", "eq", id],
      ["user_id", "eq", uid],
    ],
  });
}

/**
 * 创建生成任务（幂等）。
 * 同一 user_id + request_key 重复提交时直接返回已存在的任务，不重复建任务、不重复扣额度。
 */
export async function createGenerationTask(
  uid: string,
  input: GenerateTaskCreateInput,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[]; created: boolean }> {
  const diagnosis = await getUserDiagnosis(input.diagnosisId, uid);
  if (!diagnosis) {
    throw new GenerationTaskError("DIAGNOSIS_NOT_FOUND", 404, "没有找到对应的诊断记录。");
  }
  if (isBlockingDiagnosisStatus(resolveDiagnosisStatusOf(diagnosis))) {
    throw new GenerationTaskError("DIAGNOSIS_NOT_FORMAL", 403, "本次诊断未产出有效季型结果，暂不生成。");
  }

  const existing = await pgSelectOne<TaskRow>("cs_generation_tasks", {
    filters: [
      ["user_id", "eq", uid],
      ["request_key", "eq", input.requestKey],
    ],
  });
  if (existing) {
    return { task: toTask(existing), items: await loadItems(existing.id), created: false };
  }

  const config = readGenerationImageConfig();
  const params = normalizeCreationParams(input.params);
  const total = params.quantity;

  let row: TaskRow;
  try {
    const inserted = await pgInsert<TaskRow>("cs_generation_tasks", {
      user_id: uid,
      request_key: input.requestKey,
      diagnosis_id: input.diagnosisId,
      params,
      model: process.env.DOUBAO_IMAGE_MODEL || config.model,
      status: "queued",
      total,
      succeeded: 0,
      failed: 0,
      quota_consumed: total,
    });
    row = inserted[0];
  } catch (error) {
    // 并发重复提交：唯一约束冲突后返回已存在任务。
    if ((error as { status?: number }).status === 409) {
      const raced = await pgSelectOne<TaskRow>("cs_generation_tasks", {
        filters: [
          ["user_id", "eq", uid],
          ["request_key", "eq", input.requestKey],
        ],
      });
      if (raced) {
        return { task: toTask(raced), items: await loadItems(raced.id), created: false };
      }
    }
    throw error;
  }

  const items = Array.from({ length: total }, (_, index) => ({
    task_id: row.id,
    position: index + 1,
    status: "pending" as const,
  }));
  await pgInsert<ItemRow>("cs_generation_task_items", items);

  return { task: toTask(row), items: await loadItems(row.id), created: true };
}

export async function listGenerationTasks(uid: string, limit = 20): Promise<GenerationTask[]> {
  const rows = await pgSelect<TaskRow>("cs_generation_tasks", {
    filters: [["user_id", "eq", uid]],
    order: "created_at.desc",
    limit,
  });
  return rows.map(toTask);
}

export async function getGenerationTask(
  uid: string,
  id: string,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] }> {
  const row = await loadOwnedTask(uid, id);
  if (!row) {
    throw new GenerationTaskError("TASK_NOT_FOUND", 404, "没有找到对应的生成任务。");
  }
  return { task: toTask(row), items: await loadItems(row.id) };
}

/** 取消：仅 queued 且未启动的任务可取消，取消后退还全部额度。 */
export async function cancelGenerationTask(uid: string, id: string): Promise<{ task: GenerationTask }> {
  const row = await loadOwnedTask(uid, id);
  if (!row) {
    throw new GenerationTaskError("TASK_NOT_FOUND", 404, "没有找到对应的生成任务。");
  }
  if (!canCancelTask(row.status, row.started_at)) {
    throw new GenerationTaskError("TASK_ALREADY_STARTED", 409, "任务已开始生成，无法取消。");
  }

  const now = new Date().toISOString();
  const updated = await pgUpdate<TaskRow>(
    "cs_generation_tasks",
    [
      ["id", "eq", id],
      ["user_id", "eq", uid],
      ["status", "eq", "queued"],
    ],
    { status: "cancelled", quota_consumed: 0, finished_at: now, updated_at: now },
  );
  if (updated.length === 0) {
    throw new GenerationTaskError("TASK_ALREADY_STARTED", 409, "任务已开始生成，无法取消。");
  }
  await pgUpdate<ItemRow>(
    "cs_generation_task_items",
    [
      ["task_id", "eq", id],
      ["status", "eq", "pending"],
    ],
    { status: "cancelled", finished_at: now },
  );
  return { task: toTask(updated[0]) };
}

const inFlight = new Set<string>();

/**
 * 后台执行任务：逐张调用 Seedream，落每张状态，最后汇总为 succeeded / partial / failed。
 * 进程内用 Set 防止同一任务被重复执行；服务重启后可由前端重新触发（幂等）。
 */
export async function runGenerationTask(taskId: string): Promise<void> {
  if (inFlight.has(taskId)) return;
  inFlight.add(taskId);
  try {
    const row = await pgSelectOne<TaskRow>("cs_generation_tasks", { filters: [["id", "eq", taskId]] });
    if (!row || (row.status !== "queued" && row.status !== "running")) return;

    let task = toTask(row);
    if (row.status === "queued") {
      const now = new Date().toISOString();
      const started = await pgUpdate<TaskRow>(
        "cs_generation_tasks",
        [
          ["id", "eq", taskId],
          ["status", "eq", "queued"],
        ],
        { status: "running", started_at: now, updated_at: now },
      );
      if (started.length === 0) return;
      task = toTask(started[0]);
    }
    const items = await loadItems(taskId);
    const diagnosis = await getUserDiagnosis(task.diagnosisId, task.userId);

    for (const item of items) {
      if (item.status !== "pending") continue;
      const itemStart = new Date().toISOString();
      await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", item.id]], {
        status: "running",
        started_at: itemStart,
      });

      let patch: Record<string, unknown>;
      if (!diagnosis) {
        patch = { status: "failed", error_code: "DIAGNOSIS_NOT_FOUND", finished_at: new Date().toISOString() };
      } else {
        const result = await requestSeedreamImage(buildTaskPrompt(diagnosis, task.params));
        patch = result.ok
          ? { status: "succeeded", image_url: result.url, finished_at: new Date().toISOString() }
          : { status: "failed", error_code: result.code, finished_at: new Date().toISOString() };
      }
      await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", item.id]], patch);
    }

    await finalizeTask(taskId);
  } catch (error) {
    console.error("[generation-task] runner failed", {
      taskId,
      message: error instanceof Error ? error.message : String(error),
    });
    const finishedAt = new Date().toISOString();
    await pgUpdate<ItemRow>(
      "cs_generation_task_items",
      [
        ["task_id", "eq", taskId],
        ["status", "in", "(pending,running)"],
      ],
      { status: "failed", error_code: "TASK_RUNNER_ERROR", finished_at: finishedAt },
    ).catch(() => undefined);
    await pgUpdate<TaskRow>("cs_generation_tasks", [["id", "eq", taskId]], {
      status: "failed",
      failed: await loadItems(taskId).then((list) => list.filter((item) => item.status === "failed").length).catch(() => 0),
      quota_consumed: 0,
      finished_at: finishedAt,
      updated_at: finishedAt,
    }).catch(() => undefined);
  } finally {
    inFlight.delete(taskId);
  }
}

/** 汇总逐图状态并写回任务终态与额度（失败不计费，重生按张额外计费）。 */
async function finalizeTask(taskId: string): Promise<GenerationTask | null> {
  const row = await pgSelectOne<TaskRow>("cs_generation_tasks", { filters: [["id", "eq", taskId]] });
  if (!row) return null;
  const items = await loadItems(taskId);
  const succeeded = items.filter((item) => item.status === "succeeded").length;
  const failed = items.filter((item) => item.status === "failed").length;
  const finishedAt = new Date().toISOString();
  const updated = await pgUpdate<TaskRow>("cs_generation_tasks", [["id", "eq", taskId]], {
    status: resolveTaskOutcome(succeeded, failed),
    succeeded,
    failed,
    quota_consumed: refundForFailures(row.total, failed) + (row.extra_quota ?? 0),
    finished_at: finishedAt,
    updated_at: finishedAt,
  });
  return updated[0] ? toTask(updated[0]) : null;
}

/** 选图 / 排序 / 裁剪：仅允许修改自己任务下的图片。 */
export async function updateTaskItem(
  uid: string,
  taskId: string,
  itemId: string,
  patch: ResultItemPatch,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] }> {
  const task = await loadOwnedTask(uid, taskId);
  if (!task) {
    throw new GenerationTaskError("TASK_NOT_FOUND", 404, "没有找到对应的生成任务。");
  }
  const item = await pgSelectOne<ItemRow>("cs_generation_task_items", {
    filters: [
      ["id", "eq", itemId],
      ["task_id", "eq", taskId],
    ],
  });
  if (!item) {
    throw new GenerationTaskError("ITEM_NOT_FOUND", 404, "没有找到对应的生成结果。");
  }
  if (patch.selected === true && item.status !== "succeeded") {
    throw new GenerationTaskError("ITEM_NOT_READY", 409, "只有生成成功的图片可以被选中。");
  }

  const rowPatch: Record<string, unknown> = {};
  if (patch.selected !== undefined) rowPatch.is_selected = patch.selected;
  if (patch.sortOrder !== undefined) rowPatch.sort_order = patch.sortOrder;
  if (patch.crop !== undefined) rowPatch.crop = patch.crop;

  if (Object.keys(rowPatch).length > 0) {
    await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", itemId]], rowPatch);
  }
  return { task: toTask(task), items: await loadItems(taskId) };
}

/** 设置封面：必须是该任务下生成成功的图片，或置空。 */
export async function setTaskCover(
  uid: string,
  taskId: string,
  coverItemId: string | null,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] }> {
  const task = await loadOwnedTask(uid, taskId);
  if (!task) {
    throw new GenerationTaskError("TASK_NOT_FOUND", 404, "没有找到对应的生成任务。");
  }
  if (coverItemId) {
    const item = await pgSelectOne<ItemRow>("cs_generation_task_items", {
      filters: [
        ["id", "eq", coverItemId],
        ["task_id", "eq", taskId],
        ["status", "eq", "succeeded"],
      ],
    });
    if (!item) {
      throw new GenerationTaskError("ITEM_NOT_FOUND", 404, "封面图片不存在或尚未生成成功。");
    }
  }
  const updated = await pgUpdate<TaskRow>(
    "cs_generation_tasks",
    [
      ["id", "eq", taskId],
      ["user_id", "eq", uid],
    ],
    { cover_item_id: coverItemId, updated_at: new Date().toISOString() },
  );
  return { task: toTask(updated[0] ?? task), items: await loadItems(taskId) };
}

/** 单张重生：原图保留在历史中，成功后额外计 1 点额度。 */
export async function regenerateTaskItem(
  uid: string,
  taskId: string,
  itemId: string,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] }> {
  const task = await loadOwnedTask(uid, taskId);
  if (!task) {
    throw new GenerationTaskError("TASK_NOT_FOUND", 404, "没有找到对应的生成任务。");
  }
  const item = await pgSelectOne<ItemRow>("cs_generation_task_items", {
    filters: [
      ["id", "eq", itemId],
      ["task_id", "eq", taskId],
    ],
  });
  if (!item) {
    throw new GenerationTaskError("ITEM_NOT_FOUND", 404, "没有找到对应的生成结果。");
  }
  if (!canRegenerateItem({ status: item.status })) {
    throw new GenerationTaskError("ITEM_BUSY", 409, "该图片正在生成中，请稍后再试。");
  }

  const now = new Date().toISOString();
  await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", itemId]], {
    status: "pending",
    image_url: null,
    error_code: null,
    started_at: null,
    finished_at: null,
  });
  const updated = await pgUpdate<TaskRow>("cs_generation_tasks", [["id", "eq", taskId]], {
    status: "running",
    finished_at: null,
    updated_at: now,
  });

  return {
    task: toTask(updated[0] ?? task),
    items: await loadItems(taskId),
  };
}

const itemInFlight = new Set<string>();

export async function runSingleGenerationItem(taskId: string, itemId: string): Promise<void> {
  if (itemInFlight.has(itemId)) return;
  itemInFlight.add(itemId);
  try {
    const item = await pgSelectOne<ItemRow>("cs_generation_task_items", {
      filters: [
        ["id", "eq", itemId],
        ["task_id", "eq", taskId],
      ],
    });
    if (!item || item.status !== "pending") return;

    const taskRow = await pgSelectOne<TaskRow>("cs_generation_tasks", { filters: [["id", "eq", taskId]] });
    if (!taskRow) return;
    const task = toTask(taskRow);

    await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", itemId]], {
      status: "running",
      started_at: new Date().toISOString(),
    });

    const diagnosis = await getUserDiagnosis(task.diagnosisId, task.userId);
    let patch: Record<string, unknown>;
    let success = false;
    if (!diagnosis) {
      patch = { status: "failed", error_code: "DIAGNOSIS_NOT_FOUND", finished_at: new Date().toISOString() };
    } else {
      const result = await requestSeedreamImage(buildTaskPrompt(diagnosis, task.params));
      success = result.ok;
      patch = result.ok
        ? { status: "succeeded", image_url: result.url, finished_at: new Date().toISOString() }
        : { status: "failed", error_code: result.code, finished_at: new Date().toISOString() };
    }
    await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", itemId]], {
      ...patch,
      regenerate_count: (item.regenerate_count ?? 0) + 1,
    });

    if (success) {
      await pgUpdate<TaskRow>("cs_generation_tasks", [["id", "eq", taskId]], {
        extra_quota: (taskRow.extra_quota ?? 0) + 1,
        updated_at: new Date().toISOString(),
      });
    }
    await finalizeTask(taskId);
  } catch (error) {
    console.error("[generation-task] regenerate failed", {
      taskId,
      itemId,
      message: error instanceof Error ? error.message : String(error),
    });
    await pgUpdate<ItemRow>("cs_generation_task_items", [["id", "eq", itemId]], {
      status: "failed",
      error_code: "TASK_RUNNER_ERROR",
      finished_at: new Date().toISOString(),
    }).catch(() => undefined);
    await finalizeTask(taskId).catch(() => null);
  } finally {
    itemInFlight.delete(itemId);
  }
}
