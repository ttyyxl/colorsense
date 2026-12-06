/** V2.0 任务状态；不包含任何队列或调度实现。 */
export const TASK_STATES = [
  "queued", "processing", "partial_success", "success", "failed", "cancelled", "unknown",
] as const;
export type TaskState = (typeof TASK_STATES)[number];

/** 独立渠道状态，exported 不代表 published。 */
export const CHANNEL_STATES = [
  "draft", "pending_auth", "pending_user_action", "exported", "submitting",
  "reviewing", "published", "failed", "unknown",
] as const;
export type ChannelState = (typeof CHANNEL_STATES)[number];

export function isTaskState(value: unknown): value is TaskState {
  return typeof value === "string" && (TASK_STATES as readonly string[]).includes(value);
}

export function isChannelState(value: unknown): value is ChannelState {
  return typeof value === "string" && (CHANNEL_STATES as readonly string[]).includes(value);
}

/** 只能作为重试的必要条件；调用者还须核验幂等记录、渠道权限和实际结果。 */
export function canRetryChannel(state: ChannelState, confirmedNotPublished: boolean): boolean {
  return state === "failed" && confirmedNotPublished;
}

export function isChannelPublished(state: ChannelState): boolean {
  return state === "published";
}
