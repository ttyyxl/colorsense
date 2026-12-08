import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GenerateTaskCreateSchema,
  canCancelTask,
  isTerminalTaskStatus,
  refundForFailures,
  resolveTaskOutcome,
  taskProgress,
} from "../src/lib/generation-task";
import { DEFAULT_CREATION_PARAMS } from "../src/lib/create-parameters";

const base = {
  diagnosisId: "0b3c1f0e-8a67-4f3d-9b2e-1c2d3e4f5a6b",
  requestKey: "req-12345678",
  params: { ...DEFAULT_CREATION_PARAMS, quantity: 3 },
};

test("任务创建契约：合法输入通过", () => {
  assert.equal(GenerateTaskCreateSchema.safeParse(base).success, true);
});

test("任务创建契约：非法诊断 ID / 过短请求键 / 越界数量被拒", () => {
  assert.equal(
    GenerateTaskCreateSchema.safeParse({ ...base, diagnosisId: "not-a-uuid" }).success,
    false,
  );
  assert.equal(
    GenerateTaskCreateSchema.safeParse({ ...base, requestKey: "short" }).success,
    false,
  );
  assert.equal(
    GenerateTaskCreateSchema.safeParse({ ...base, params: { ...base.params, quantity: 0 } }).success,
    false,
  );
  assert.equal(
    GenerateTaskCreateSchema.safeParse({ ...base, params: { ...base.params, quantity: 7 } }).success,
    false,
  );
});

test("终态判定", () => {
  assert.equal(isTerminalTaskStatus("succeeded"), true);
  assert.equal(isTerminalTaskStatus("partial"), true);
  assert.equal(isTerminalTaskStatus("failed"), true);
  assert.equal(isTerminalTaskStatus("cancelled"), true);
  assert.equal(isTerminalTaskStatus("queued"), false);
  assert.equal(isTerminalTaskStatus("running"), false);
});

test("只有未启动的排队任务可取消", () => {
  assert.equal(canCancelTask("queued", null), true);
  assert.equal(canCancelTask("queued", "2026-12-07T00:00:00.000Z"), false);
  assert.equal(canCancelTask("running", null), false);
  assert.equal(canCancelTask("succeeded", null), false);
});

test("部分成功与全失败判定", () => {
  assert.equal(resolveTaskOutcome(3, 0), "succeeded");
  assert.equal(resolveTaskOutcome(2, 1), "partial");
  assert.equal(resolveTaskOutcome(0, 3), "failed");
  assert.equal(resolveTaskOutcome(0, 0), "failed");
});

test("失败图片不计费（额度退回）", () => {
  assert.equal(refundForFailures(3, 0), 3);
  assert.equal(refundForFailures(3, 1), 2);
  assert.equal(refundForFailures(3, 3), 0);
  assert.equal(refundForFailures(3, 9), 0);
  assert.equal(refundForFailures(3, -1), 3);
});

test("进度统计", () => {
  assert.deepEqual(taskProgress({ total: 3, succeeded: 1, failed: 0 }), { done: 1, total: 3, percent: 33 });
  assert.deepEqual(taskProgress({ total: 3, succeeded: 2, failed: 1 }), { done: 3, total: 3, percent: 100 });
  assert.deepEqual(taskProgress({ total: 0, succeeded: 0, failed: 0 }), { done: 0, total: 0, percent: 0 });
  // done 不允许超过 total
  assert.deepEqual(taskProgress({ total: 2, succeeded: 5, failed: 5 }), { done: 2, total: 2, percent: 100 });
});
