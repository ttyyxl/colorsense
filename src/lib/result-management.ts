import { z } from "zod";
import {
  CropSchema,
  type CropSettings,
  type GenerationTaskItem,
} from "./generation-task";

export { CROP_ASPECTS, CropSchema, type CropAspect, type CropSettings } from "./generation-task";

/**
 * B05 结果管理（FR-06-05）：选图、排序、封面、裁剪视图、单张重生。
 *
 * 裁剪只保存展示参数（比例 + 缩放），不在服务端做破坏性图片处理；
 * 原始生成图始终保留，便于撤销。
 */

export const ResultItemPatchSchema = z
  .object({
    selected: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(999).nullable().optional(),
    crop: CropSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "EMPTY_PATCH" });

export type ResultItemPatch = z.infer<typeof ResultItemPatchSchema>;

export const TaskCoverPatchSchema = z.object({
  coverItemId: z.string().uuid().nullable(),
});

/** 单张重生只允许在任务不再执行该图时发起。 */
export function canRegenerateItem(item: Pick<GenerationTaskItem, "status">): boolean {
  return item.status === "succeeded" || item.status === "failed";
}

/** 当前封面：优先指定项，否则第一个已选中的成功图，再否则第一张成功图。 */
export function resolveCoverItem(
  items: GenerationTaskItem[],
  coverItemId: string | null,
): GenerationTaskItem | null {
  const succeeded = items.filter((item) => item.status === "succeeded");
  if (coverItemId) {
    const explicit = succeeded.find((item) => item.id === coverItemId);
    if (explicit) return explicit;
  }
  return succeeded.find((item) => item.selected) ?? succeeded[0] ?? null;
}

/** 结果排序：显式 sort_order 优先，其次场景位置；仅取成功图。 */
export function orderedResultItems(items: GenerationTaskItem[]): GenerationTaskItem[] {
  return items
    .filter((item) => item.status === "succeeded")
    .slice()
    .sort((a, b) => {
      const orderA = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return a.position - b.position;
    });
}

/**
 * 在上/下移：仅针对成功且已选中的图重排，返回需要落库的 {id, sortOrder} 列表。
 * 未参与排序的图保持原样。
 */
export function moveSelectedItem(
  items: GenerationTaskItem[],
  itemId: string,
  direction: "up" | "down",
): Array<{ id: string; sortOrder: number }> | null {
  const selected = orderedResultItems(items).filter((item) => item.selected);
  const index = selected.findIndex((item) => item.id === itemId);
  if (index < 0) return null;
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= selected.length) return null;

  const next = selected.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next.map((item, order) => ({ id: item.id, sortOrder: order }));
}

/** 裁剪视图的容器比例。 */
export function cropAspectRatio(crop: CropSettings | null): number {
  switch (crop?.aspect) {
    case "1:1":
      return 1;
    case "9:16":
      return 9 / 16;
    default:
      return 3 / 4;
  }
}

/**
 * 把裁剪设置转换为展示用图片样式：
 * 容器负责裁切比例，图片用 object-cover + scale 实现缩放。
 */
export function cropImageStyle(crop: CropSettings | null): { transform: string } {
  const zoom = crop?.zoom ?? 1;
  return { transform: `scale(${zoom})` };
}
