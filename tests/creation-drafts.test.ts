import test from "node:test";
import assert from "node:assert/strict";
import type { WardrobeItem } from "../src/lib/wardrobe-types.ts";
import type { OutfitHistoryRecord } from "../src/lib/outfit-types.ts";
import {
  DraftPayloadSchema,
  DraftSaveInputSchema,
  type DraftMaterial,
} from "../src/lib/creation-draft-schema.ts";
import { VIRTUAL_SCHEMES } from "../src/lib/create-workbench.ts";
import { draftToMaterial, materialToDraft, type CreateMaterial } from "../src/lib/create-material.ts";

function wardrobeItem(overrides: Partial<WardrobeItem> = {}): WardrobeItem {
  return {
    id: "w-1",
    name: "白色衬衫",
    imageUrl: "https://example.com/shirt.jpg",
    category: "top",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as WardrobeItem;
}

function outfitRecord(overrides: Partial<OutfitHistoryRecord> = {}): OutfitHistoryRecord {
  return {
    id: "o-1",
    imageUrl: "https://example.com/outfit.jpg",
    result: { looks: [] },
    request: {},
    source: "mock",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as unknown as OutfitHistoryRecord;
}

test("materialToDraft: none", () => {
  assert.deepEqual(materialToDraft({ kind: "none" }), { kind: "none" });
});

test("materialToDraft: wardrobe 只保留引用字段", () => {
  const draft = materialToDraft({ kind: "wardrobe", item: wardrobeItem() });
  assert.equal(draft.kind, "wardrobe");
  if (draft.kind === "wardrobe") {
    assert.equal(draft.itemId, "w-1");
    assert.equal(draft.name, "白色衬衫");
    assert.equal(draft.imageUrl, "https://example.com/shirt.jpg");
  }
});

test("materialToDraft: upload 丢弃 object URL，只保留文件名", () => {
  const draft = materialToDraft({ kind: "upload", url: "blob:http://localhost/abc", name: "look.png" });
  assert.deepEqual(draft, { kind: "upload", name: "look.png" });
});

test("materialToDraft: virtual / outfit 只保留引用", () => {
  assert.deepEqual(materialToDraft({ kind: "virtual", scheme: VIRTUAL_SCHEMES[0] }), {
    kind: "virtual",
    schemeId: VIRTUAL_SCHEMES[0].id,
  });
  assert.deepEqual(materialToDraft({ kind: "outfit", record: outfitRecord(), lookIndex: 2 }), {
    kind: "outfit",
    outfitId: "o-1",
    lookIndex: 2,
  });
});

test("draftToMaterial 往返还原", () => {
  const roundtrip = (material: CreateMaterial) => draftToMaterial(materialToDraft(material));

  assert.equal(roundtrip({ kind: "none" }).kind, "none");

  const w = roundtrip({ kind: "wardrobe", item: wardrobeItem() });
  assert.equal(w.kind, "wardrobe");
  if (w.kind === "wardrobe") assert.equal(w.item.id, "w-1");

  const u = roundtrip({ kind: "upload", url: "blob:x", name: "a.png" });
  assert.equal(u.kind, "upload");
  if (u.kind === "upload") {
    assert.equal(u.url, "");
    assert.equal(u.name, "a.png");
  }

  const v = roundtrip({ kind: "virtual", scheme: VIRTUAL_SCHEMES[1] });
  assert.equal(v.kind, "virtual");
  if (v.kind === "virtual") assert.equal(v.scheme.id, VIRTUAL_SCHEMES[1].id);

  const o = roundtrip({ kind: "outfit", record: outfitRecord(), lookIndex: 1 });
  assert.equal(o.kind, "outfit");
  if (o.kind === "outfit") {
    assert.equal(o.record.id, "o-1");
    assert.equal(o.lookIndex, 1);
  }
});

test("draftToMaterial: 失效的虚拟方案回退为 none", () => {
  const material = draftToMaterial({ kind: "virtual", schemeId: "does-not-exist" });
  assert.equal(material.kind, "none");
});

test("DraftPayloadSchema: 缺省 material 自动补 none", () => {
  const parsed = DraftPayloadSchema.safeParse({});
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.deepEqual(parsed.data.material, { kind: "none" });
  }
});

test("DraftSaveInputSchema: 合法输入通过并应用默认值", () => {
  const parsed = DraftSaveInputSchema.safeParse({
    content: "hello",
    mode: "manual",
    payload: { material: { kind: "none" } },
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.title, "");
    assert.equal(parsed.data.mode, "manual");
    assert.equal(parsed.data.content, "hello");
  }
});

test("DraftSaveInputSchema: 非法 mode 被拒", () => {
  assert.equal(DraftSaveInputSchema.safeParse({ mode: "video" }).success, false);
});

test("DraftSaveInputSchema: 文案超长被拒", () => {
  assert.equal(
    DraftSaveInputSchema.safeParse({ content: "x".repeat(8001) }).success,
    false,
  );
});

test("DraftSaveInputSchema: 未知 material kind 被拒", () => {
  const bad: DraftMaterial = { kind: "none" } as DraftMaterial;
  // 构造一个运行时非法但 TS 侧绕过的对象
  const payload = { material: { kind: "url" } };
  assert.equal(DraftSaveInputSchema.safeParse({ payload }).success, false);
  void bad;
});

test("DraftSaveInputSchema: imageUrls 超过上限被拒", () => {
  const urls = Array.from({ length: 21 }, (_, i) => `https://example.com/${i}.png`);
  assert.equal(
    DraftSaveInputSchema.safeParse({ payload: { material: { kind: "none" }, imageUrls: urls } }).success,
    false,
  );
});

test("DraftSaveInputSchema: 提供 id 时必须是 uuid", () => {
  assert.equal(
    DraftSaveInputSchema.safeParse({ id: "not-a-uuid", content: "x" }).success,
    false,
  );
  assert.equal(
    DraftSaveInputSchema.safeParse({ id: "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", content: "x" }).success,
    true,
  );
});
