import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AI_DISCLOSURE_TEXT,
  PLATFORM_DEFINITIONS,
  PORTRAIT_AUTHORIZATION_TEXT,
  PlatformCopySchema,
  buildAllPlatformCopies,
  buildPlatformCopy,
  charCount,
  formatCopyAsText,
  normalizeTags,
  truncateText,
  validatePlatformCopy,
} from "../src/lib/platform-copy";
import { DEFAULT_CREATION_PARAMS } from "../src/lib/create-parameters";

const params = { ...DEFAULT_CREATION_PARAMS, mode: "ai_model" as const, quantity: 3 };

test("按字符截断并保留省略号", () => {
  assert.equal(truncateText("一二三四五", 5), "一二三四五");
  assert.equal(truncateText("一二三四五六", 5), "一二三四…");
  assert.equal(truncateText("任意内容", 0), "");
  assert.equal(truncateText(" 前后空格 ", 10), "前后空格");
});

test("Tag 清洗：去 #、去重、限长限量", () => {
  assert.deepEqual(normalizeTags(["#穿搭", " 穿搭 ", "显白", ""], 10), ["穿搭", "显白"]);
  assert.deepEqual(normalizeTags("穿搭，显白 #配色", 2), ["穿搭", "显白"]);
  assert.deepEqual(normalizeTags("a b c d", 3), ["a", "b", "c"]);
  assert.deepEqual(normalizeTags([], 5), []);
});

test("各平台生成的标题/正文/Tag 不超上限", () => {
  const copies = buildAllPlatformCopies({ content: "我的第一套配色分享", params, selectedCount: 2 });
  for (const def of PLATFORM_DEFINITIONS) {
    const copy = copies[def.key];
    assert.equal(copy.platform, def.key);
    if (def.titleLimit === 0) {
      assert.equal(copy.title, "");
    } else {
      assert.ok(charCount(copy.title) <= def.titleLimit);
    }
    assert.ok(charCount(copy.body) > 0);
    assert.ok(charCount(copy.body) <= def.bodyLimit);
    assert.ok(copy.tags.length <= def.tagLimit);
    assert.equal(validatePlatformCopy(copy).ok, true);
  }
});

test("正文包含用户文案与成片数量，朋友圈无 Tag", () => {
  const xhs = buildPlatformCopy("xiaohongshu", { content: "这是我自己写的开头", params, selectedCount: 2 });
  assert.match(xhs.body, /这是我自己写的开头/);
  assert.match(xhs.body, /2 张成片/);

  const moments = buildPlatformCopy("moments", { content: "", params });
  assert.deepEqual(moments.tags, []);
  assert.equal(moments.title, "");
});

test("超限校验能定位具体问题", () => {
  const copy = buildPlatformCopy("weibo", { content: "短文案", params });
  const ok = validatePlatformCopy(copy);
  assert.equal(ok.ok, true);
  assert.equal(ok.bodyTooLong, false);

  const tooLong = validatePlatformCopy({ ...copy, body: "字".repeat(141) });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.bodyTooLong, true);

  const empty = validatePlatformCopy({ ...copy, body: "" });
  assert.equal(empty.ok, false);
  assert.equal(empty.bodyEmpty, true);

  const manyTags = validatePlatformCopy({ ...copy, tags: ["a", "b", "c", "d"] });
  assert.equal(manyTags.ok, false);
  assert.equal(manyTags.tooManyTags, true);
});

test("导出文本包含 Tag、AI 标注与授权说明", () => {
  const copy = buildPlatformCopy("xiaohongshu", { content: "配色分享", params });
  const text = formatCopyAsText(copy);
  assert.ok(text.includes(copy.title));
  assert.ok(text.includes("#"));
  assert.ok(text.includes(AI_DISCLOSURE_TEXT));

  const portrait = formatCopyAsText({
    ...copy,
    aiDisclosure: false,
    portraitAuthorized: false,
  });
  assert.ok(portrait.includes(PORTRAIT_AUTHORIZATION_TEXT));
  assert.ok(!portrait.includes(AI_DISCLOSURE_TEXT));
});

test("真人出镜默认需要授权确认", () => {
  const copy = buildPlatformCopy("community", {
    content: "",
    params: { ...params, mode: "real_person" },
  });
  assert.equal(copy.portraitAuthorized, false);
  const ai = buildPlatformCopy("community", { content: "", params });
  assert.equal(ai.portraitAuthorized, true);
});

test("平台文案 schema 校验", () => {
  const copy = buildPlatformCopy("community", { content: "内容", params });
  assert.equal(PlatformCopySchema.safeParse(copy).success, true);
  assert.equal(PlatformCopySchema.safeParse({ ...copy, platform: "unknown" }).success, false);
  assert.equal(PlatformCopySchema.safeParse({ ...copy, body: "" }).success, false);
  assert.equal(PlatformCopySchema.safeParse({ ...copy, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }).success, false);
});
