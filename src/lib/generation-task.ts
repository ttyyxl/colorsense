import { z } from "zod";
import { CreationParamsSchema } from "./create-parameters";

/**
 * B04 异步生成任务（FR-06-04）。
 *
 * 本模块只放纯函数与契约，便于离线单测；数据库与调用逻辑在 server 侧。
 */

export type GenerationTaskStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "partial"
  | "failed"
  | "cancelled";

export type GenerationItemStatus = "pending" | "running" | "succeeded" | "failed" | "cancelled";

export const TERMINAL_TASK_STATUSES: GenerationTaskStatus[] = [
  "succeeded",
  "partial",
  "failed",
  "cancelled",
];

export const CROP_ASPECTS = ["3:4", "1:1", "9:16"] as const;
export type CropAspect = (typeof CROP_ASPECTS)[number];

export const CropSchema = z.object({
  aspect: z.enum(CROP_ASPECTS),
  zoom: z.number().min(1).max(2),
});

export type CropSettings = z.infer<typeof CropSchema>;

export interface GenerationTask {
  id: string;
  userId: string;
  requestKey: string;
  diagnosisId: string;
  params: z.infer<typeof CreationParamsSchema>;
  model: string;
  status: GenerationTaskStatus;
  total: number;
  succeeded: number;
  failed: number;
  quotaConsumed: number;
  extraQuota: number;
  coverItemId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface GenerationTaskItem {
  id: string;
  taskId: string;
  position: number;
  status: GenerationItemStatus;
  imageUrl: string | null;
  errorCode: string | null;
  selected: boolean;
  sortOrder: number | null;
  crop: CropSettings | null;
  regenerateCount: number;
  startedAt: string | null;
  finishedAt: string | null;
}

export const GenerateTaskCreateSchema = z.object({
  diagnosisId: z.string().uuid(),
  /** 客户端每次确认生成时生成的请求键；重复提交同一键不会重复创建/扣额度。 */
  requestKey: z.string().min(8).max(64),
  params: CreationParamsSchema,
});

export type GenerateTaskCreateInput = z.infer<typeof GenerateTaskCreateSchema>;

export function isTerminalTaskStatus(status: GenerationTaskStatus): boolean {
  return TERMINAL_TASK_STATUSES.includes(status);
}

/** 只有尚未启动的任务可以取消（FR-06-04）。 */
export function canCancelTask(status: GenerationTaskStatus, startedAt: string | null): boolean {
  return status === "queued" && !startedAt;
}

/** 逐图状态推导任务终态：全成功 / 部分成功 / 全失败。 */
export function resolveTaskOutcome(succeeded: number, failed: number): GenerationTaskStatus {
  if (succeeded > 0 && failed === 0) return "succeeded";
  if (succeeded > 0) return "partial";
  return "failed";
}

/** 任务结束后实际消耗额度：失败图不计费。 */
export function refundForFailures(total: number, failed: number): number {
  return Math.max(0, total - Math.max(0, failed));
}

export function taskProgress(task: Pick<GenerationTask, "total" | "succeeded" | "failed">): {
  done: number;
  total: number;
  percent: number;
} {
  const done = Math.min(task.total, task.succeeded + task.failed);
  return {
    done,
    total: task.total,
    percent: task.total === 0 ? 0 : Math.round((done / task.total) * 100),
  };
}
