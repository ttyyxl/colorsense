"use client";

import { apiJson } from "@/lib/client/api";
import type {
  GenerateTaskCreateInput,
  GenerationTask,
  GenerationTaskItem,
} from "@/lib/generation-task";
import type { ResultItemPatch } from "@/lib/result-management";

interface TaskResponse {
  success: boolean;
  task?: GenerationTask;
  items?: GenerationTaskItem[];
}

/** 创建异步生成任务；失败返回 null，由调用方提示。 */
export async function createGenerationTask(
  input: GenerateTaskCreateInput,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] } | null> {
  try {
    const data = await apiJson<TaskResponse>("/api/generation-tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!data.success || !data.task) return null;
    return { task: data.task, items: data.items ?? [] };
  } catch {
    return null;
  }
}

export async function getGenerationTask(
  id: string,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] } | null> {
  try {
    const data = await apiJson<TaskResponse>(`/api/generation-tasks/${id}`);
    if (!data.success || !data.task) return null;
    return { task: data.task, items: data.items ?? [] };
  } catch {
    return null;
  }
}

export async function listGenerationTasks(): Promise<GenerationTask[]> {
  try {
    const data = await apiJson<{ success: boolean; tasks?: GenerationTask[] }>("/api/generation-tasks");
    return data.success ? (data.tasks ?? []) : [];
  } catch {
    return [];
  }
}

export async function cancelGenerationTask(id: string): Promise<GenerationTask | null> {
  try {
    const data = await apiJson<TaskResponse>(`/api/generation-tasks/${id}/cancel`, { method: "POST" });
    return data.success ? (data.task ?? null) : null;
  } catch {
    return null;
  }
}

/** 选图 / 排序 / 裁剪。 */
export async function updateGenerationTaskItem(
  taskId: string,
  itemId: string,
  patch: ResultItemPatch,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] } | null> {
  try {
    const data = await apiJson<TaskResponse>(`/api/generation-tasks/${taskId}/items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!data.success || !data.task) return null;
    return { task: data.task, items: data.items ?? [] };
  } catch {
    return null;
  }
}

export async function setGenerationTaskCover(
  taskId: string,
  coverItemId: string | null,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] } | null> {
  try {
    const data = await apiJson<TaskResponse>(`/api/generation-tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coverItemId }),
    });
    if (!data.success || !data.task) return null;
    return { task: data.task, items: data.items ?? [] };
  } catch {
    return null;
  }
}

/** 单张重生。 */
export async function regenerateGenerationTaskItem(
  taskId: string,
  itemId: string,
): Promise<{ task: GenerationTask; items: GenerationTaskItem[] } | null> {
  try {
    const data = await apiJson<TaskResponse>(`/api/generation-tasks/${taskId}/items/${itemId}/regenerate`, {
      method: "POST",
    });
    if (!data.success || !data.task) return null;
    return { task: data.task, items: data.items ?? [] };
  } catch {
    return null;
  }
}
