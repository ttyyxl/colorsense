import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ResultItemPatchSchema,
  TaskCoverPatchSchema,
  canRegenerateItem,
  cropAspectRatio,
  cropImageStyle,
  moveSelectedItem,
  orderedResultItems,
  resolveCoverItem,
} from "../src/lib/result-management";
import type { GenerationTaskItem } from "../src/lib/generation-task";

function item(partial: Partial<GenerationTaskItem> & Pick<GenerationTaskItem, "id" | "position">): GenerationTaskItem {
  return {
    taskId: "task-1",
    status: "succeeded",
    imageUrl: `https://example.com/${partial.id}.png`,
    errorCode: null,
    selected: false,
    sortOrder: null,
    crop: null,
    regenerateCount: 0,
    startedAt: null,
    finishedAt: null,
    ...partial,
  };
}

test("结果排序：sortOrder 优先，其次位置；只取成功图", () => {
  const items = [
    item({ id: "a", position: 1 }),
    item({ id: "b", position: 2, sortOrder: 0 }),
    item({ id: "c", position: 3, sortOrder: 1 }),
    item({ id: "d", position: 4, status: "failed" }),
  ];
  const ordered = orderedResultItems(items).map((entry) => entry.id);
  assert.deepEqual(ordered, ["b", "c", "a"]);
});

test("封面解析：指定优先，其次首个选中，再其次首张成功图", () => {
  const items = [
    item({ id: "a", position: 1 }),
    item({ id: "b", position: 2, selected: true }),
    item({ id: "c", position: 3, selected: true }),
  ];
  assert.equal(resolveCoverItem(items, "a")?.id, "a");
  assert.equal(resolveCoverItem(items, null)?.id, "b");
  assert.equal(resolveCoverItem(items, "not-exist")?.id, "b");
  assert.equal(resolveCoverItem([item({ id: "x", position: 1 })], null)?.id, "x");
  assert.equal(resolveCoverItem([], null), null);
});

test("选中项上下移动返回完整排序映射", () => {
  const items = [
    item({ id: "a", position: 1, selected: true, sortOrder: 0 }),
    item({ id: "b", position: 2, selected: true, sortOrder: 1 }),
    item({ id: "c", position: 3, selected: true, sortOrder: 2 }),
    item({ id: "d", position: 4, selected: false }),
  ];
  const up = moveSelectedItem(items, "b", "up");
  assert.deepEqual(up, [
    { id: "b", sortOrder: 0 },
    { id: "a", sortOrder: 1 },
    { id: "c", sortOrder: 2 },
  ]);
  assert.equal(moveSelectedItem(items, "a", "up"), null);
  assert.equal(moveSelectedItem(items, "c", "down"), null);
  assert.equal(moveSelectedItem(items, "d", "up"), null);
});

test("重生可用性：仅成功或失败图可重生", () => {
  assert.equal(canRegenerateItem({ status: "succeeded" }), true);
  assert.equal(canRegenerateItem({ status: "failed" }), true);
  assert.equal(canRegenerateItem({ status: "pending" }), false);
  assert.equal(canRegenerateItem({ status: "running" }), false);
});

test("裁剪：比例与缩放", () => {
  assert.equal(cropAspectRatio(null), 3 / 4);
  assert.equal(cropAspectRatio({ aspect: "1:1", zoom: 1 }), 1);
  assert.equal(cropAspectRatio({ aspect: "9:16", zoom: 1 }), 9 / 16);
  assert.deepEqual(cropImageStyle({ aspect: "3:4", zoom: 1.5 }), { transform: "scale(1.5)" });
  assert.deepEqual(cropImageStyle(null), { transform: "scale(1)" });
});

test("补丁契约：合法/非法输入", () => {
  assert.equal(ResultItemPatchSchema.safeParse({ selected: true }).success, true);
  assert.equal(ResultItemPatchSchema.safeParse({ sortOrder: 2 }).success, true);
  assert.equal(ResultItemPatchSchema.safeParse({ crop: null }).success, true);
  assert.equal(ResultItemPatchSchema.safeParse({}).success, false);
  assert.equal(ResultItemPatchSchema.safeParse({ crop: { aspect: "5:5", zoom: 1 } }).success, false);
  assert.equal(ResultItemPatchSchema.safeParse({ crop: { aspect: "1:1", zoom: 3 } }).success, false);
  assert.equal(TaskCoverPatchSchema.safeParse({ coverItemId: null }).success, true);
  assert.equal(TaskCoverPatchSchema.safeParse({ coverItemId: "not-uuid" }).success, false);
});
