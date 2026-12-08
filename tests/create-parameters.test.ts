import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CREATION_RATIO,
  DEFAULT_CREATION_PARAMS,
  buildCreationDescription,
  clampQuantity,
  estimateQuota,
  normalizeCreationParams,
} from "../src/lib/create-parameters";
import { DraftPayloadSchema } from "../src/lib/creation-draft-schema";

test("B02 默认参数：数量 3、比例 3:4", () => {
  assert.equal(DEFAULT_CREATION_PARAMS.quantity, 3);
  assert.equal(DEFAULT_CREATION_PARAMS.mode, "ai_model");
  assert.equal(CREATION_RATIO, "3:4");
});

test("数量夹紧到 1–6 并取整", () => {
  assert.equal(clampQuantity(0), 1);
  assert.equal(clampQuantity(-2), 1);
  assert.equal(clampQuantity(9), 6);
  assert.equal(clampQuantity(3.4), 3);
  assert.equal(clampQuantity(3.6), 4);
  assert.equal(clampQuantity(Number.NaN), 3);
  assert.equal(clampQuantity(Number.POSITIVE_INFINITY), 3);
});

test("非法与条件能力选项回退默认值", () => {
  const normalized = normalizeCreationParams({
    mode: "flat_lay", // 条件提供，当前不可选
    scene: "unknown-scene",
    style: "unknown-style",
    background: "unknown-bg",
    composition: "unknown-composition",
    platform: "unknown-platform",
    quantity: 99,
  });
  assert.equal(normalized.mode, DEFAULT_CREATION_PARAMS.mode);
  assert.equal(normalized.scene, DEFAULT_CREATION_PARAMS.scene);
  assert.equal(normalized.style, DEFAULT_CREATION_PARAMS.style);
  assert.equal(normalized.background, DEFAULT_CREATION_PARAMS.background);
  assert.equal(normalized.composition, DEFAULT_CREATION_PARAMS.composition);
  assert.equal(normalized.platform, DEFAULT_CREATION_PARAMS.platform);
  assert.equal(normalized.quantity, 6);
});

test("空输入返回默认参数副本", () => {
  const a = normalizeCreationParams(null);
  const b = normalizeCreationParams(undefined);
  assert.deepEqual(a, DEFAULT_CREATION_PARAMS);
  assert.deepEqual(b, DEFAULT_CREATION_PARAMS);
  assert.notEqual(a, DEFAULT_CREATION_PARAMS);
});

test("创作描述预览包含各项标签、张数与比例", () => {
  const description = buildCreationDescription({
    mode: "real_person",
    scene: "business",
    style: "elegant",
    background: "interior",
    composition: "half_body",
    platform: "xiaohongshu",
    quantity: 4,
  });
  assert.match(description, /真人出镜/);
  assert.match(description, /商务会议/);
  assert.match(description, /优雅/);
  assert.match(description, /室内家居背景/);
  assert.match(description, /半身构图/);
  assert.match(description, /小红书/);
  assert.match(description, /4 张 3:4/);
  assert.ok(description.endsWith("。"));
});

test("预计额度按张数计算", () => {
  assert.equal(estimateQuota({ ...DEFAULT_CREATION_PARAMS, quantity: 1 }), 1);
  assert.equal(estimateQuota({ ...DEFAULT_CREATION_PARAMS, quantity: 6 }), 6);
  assert.equal(estimateQuota({ ...DEFAULT_CREATION_PARAMS, quantity: 42 }), 6);
});

test("草稿 payload 兼容可选参数，老草稿无 params 仍合法", () => {
  const legacy = DraftPayloadSchema.safeParse({ material: { kind: "none" } });
  assert.equal(legacy.success, true);

  const withParams = DraftPayloadSchema.safeParse({
    material: { kind: "none" },
    params: { ...DEFAULT_CREATION_PARAMS, quantity: 5 },
  });
  assert.equal(withParams.success, true);
  if (withParams.success) {
    assert.equal(withParams.data.params?.quantity, 5);
  }

  const invalid = DraftPayloadSchema.safeParse({
    material: { kind: "none" },
    params: { ...DEFAULT_CREATION_PARAMS, quantity: 9 },
  });
  assert.equal(invalid.success, false);
});
