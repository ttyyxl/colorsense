import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCreateHref,
  clampLookIndex,
  filterGeneratableDiagnoses,
  findVirtualScheme,
  parseCreateQuery,
  selectInitialDiagnosis,
  sourceReturnHref,
  VIRTUAL_SCHEMES,
} from "../src/lib/create-workbench.ts";
import {
  COMMUNITY_HANDOFF_KEY,
  consumeCommunityHandoff,
  parseCommunityHandoff,
  writeCommunityHandoff,
} from "../src/lib/client/community-handoff.ts";
import type { Diagnosis } from "../src/lib/types.ts";

function makeDiagnosis(overrides: Partial<Diagnosis> = {}): Diagnosis {
  return {
    id: "d1",
    userId: "u1",
    createdAt: "2026-12-01T00:00:00.000Z",
    seasonType: "spring",
    confidence: 0.8,
    colorPalette: ["#FFB5A7"],
    styleKeywords: [],
    avoidColors: [],
    aiDescription: "",
    labFeatures: { L: 60, a: 5, b: 10 },
    source: "model",
    ...overrides,
  };
}

test("parseCreateQuery returns defaults for empty or invalid input", () => {
  const empty = parseCreateQuery({});
  assert.equal(empty.mode, "manual");
  assert.equal(empty.source, "direct");
  assert.equal(empty.lookIndex, 0);
  assert.equal(empty.diagnosisId, undefined);
  assert.equal(empty.itemId, undefined);
  assert.equal(empty.outfitId, undefined);
  const parsed = parseCreateQuery(new URLSearchParams("mode=video&source=hack&lookIndex=-3&diagnosisId=%20"));
  assert.equal(parsed.mode, "manual");
  assert.equal(parsed.source, "direct");
  assert.equal(parsed.lookIndex, 0);
  assert.equal(parsed.diagnosisId, undefined);
});

test("parseCreateQuery keeps valid context and rejects unsafe ids", () => {
  const parsed = parseCreateQuery({
    mode: "ai",
    source: "result",
    diagnosisId: "e91eb86e-9007-44ff-b3da-32de107fba10",
    itemId: "item_1",
    lookIndex: "2",
  });
  assert.equal(parsed.mode, "ai");
  assert.equal(parsed.source, "result");
  assert.equal(parsed.diagnosisId, "e91eb86e-9007-44ff-b3da-32de107fba10");
  assert.equal(parsed.itemId, "item_1");
  assert.equal(parsed.lookIndex, 2);
  assert.equal(parseCreateQuery({ diagnosisId: "../secret" }).diagnosisId, undefined);
});

test("buildCreateHref round-trips through parseCreateQuery and omits empty values", () => {
  const href = buildCreateHref({ mode: "ai", source: "history", diagnosisId: "d-1", lookIndex: 2 });
  assert.ok(href.startsWith("/create?"));
  const parsed = parseCreateQuery(new URLSearchParams(href.split("?")[1]));
  assert.equal(parsed.mode, "ai");
  assert.equal(parsed.source, "history");
  assert.equal(parsed.diagnosisId, "d-1");
  assert.equal(parsed.lookIndex, 2);
  assert.equal(buildCreateHref({}), "/create");
});

test("sourceReturnHref maps to fixed internal pages", () => {
  assert.equal(sourceReturnHref(parseCreateQuery({ source: "community" })), "/community");
  assert.equal(sourceReturnHref(parseCreateQuery({ source: "wardrobe" })), "/wardrobe");
  assert.equal(sourceReturnHref(parseCreateQuery({ source: "outfit" })), "/outfit");
  assert.equal(
    sourceReturnHref(parseCreateQuery({ source: "result", diagnosisId: "d-9" })),
    "/result/d-9",
  );
  assert.equal(sourceReturnHref(parseCreateQuery({ source: "result" })), "/history");
  assert.equal(sourceReturnHref(parseCreateQuery({})), "/");
});

test("filterGeneratableDiagnoses keeps executable records and drops blocked or palette-less ones", () => {
  const records = [
    makeDiagnosis({ id: "ok" }),
    makeDiagnosis({ id: "uncertain", diagnosisStatus: "UNCERTAIN" }),
    makeDiagnosis({ id: "degraded", diagnosisStatus: "DEGRADED" }),
    makeDiagnosis({ id: "retake", diagnosisStatus: "RETAKE_REQUIRED" }),
    makeDiagnosis({ id: "failed", diagnosisStatus: "FAILED" }),
    makeDiagnosis({ id: "empty", colorPalette: [] }),
  ];
  assert.deepEqual(
    filterGeneratableDiagnoses(records).map((item) => item.id),
    ["ok", "uncertain", "degraded"],
  );
});

test("selectInitialDiagnosis honors preferred id and reports missing preference", () => {
  const records = [makeDiagnosis({ id: "a" }), makeDiagnosis({ id: "b" })];
  assert.equal(selectInitialDiagnosis(records, "b").diagnosis?.id, "b");
  assert.equal(selectInitialDiagnosis(records, "b").preferredMissing, false);

  const missing = selectInitialDiagnosis(records, "nope");
  assert.equal(missing.diagnosis?.id, "a");
  assert.equal(missing.preferredMissing, true);

  assert.deepEqual(selectInitialDiagnosis([], "x"), { diagnosis: null, preferredMissing: true });
  assert.equal(selectInitialDiagnosis(records).diagnosis?.id, "a");
});

test("virtual schemes are static templates with unique ids and valid colors", () => {
  const ids = VIRTUAL_SCHEMES.map((scheme) => scheme.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const scheme of VIRTUAL_SCHEMES) {
    assert.ok(scheme.colors.length > 0);
    for (const color of scheme.colors) assert.match(color, /^#[0-9A-Fa-f]{6}$/);
  }
  assert.equal(findVirtualScheme(ids[0])?.id, ids[0]);
  assert.equal(findVirtualScheme("unknown"), null);
  assert.equal(findVirtualScheme(undefined), null);
});

test("clampLookIndex clamps out-of-range values and handles empty looks", () => {
  assert.equal(clampLookIndex(0, 3), 0);
  assert.equal(clampLookIndex(9, 3), 2);
  assert.equal(clampLookIndex(-2, 3), 0);
  assert.equal(clampLookIndex(1, 0), null);
});

test("parseCommunityHandoff validates version and content", () => {
  assert.equal(parseCommunityHandoff(null), null);
  assert.equal(parseCommunityHandoff("not-json"), null);
  assert.equal(parseCommunityHandoff(JSON.stringify({ version: 2, content: "x" })), null);
  assert.equal(parseCommunityHandoff(JSON.stringify({ version: 1, content: "  " })), null);
  assert.deepEqual(parseCommunityHandoff(JSON.stringify({ version: 1, content: " 你好 " })), {
    content: "你好",
    title: "",
    tags: [],
  });
  assert.deepEqual(
    parseCommunityHandoff(
      JSON.stringify({ version: 1, content: "正文", title: " 标题 ", tags: ["#穿搭", "穿搭", "  "] }),
    ),
    { content: "正文", title: "标题", tags: ["穿搭"] },
  );
});

test("community handoff is written once and consumed once", () => {
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  };
  try {
    assert.equal(writeCommunityHandoff("  "), false);
    assert.equal(
      writeCommunityHandoff(" 今日穿搭 ", [], { title: " 今日标题 ", tags: ["#日常穿搭", "日常穿搭"] }),
      true,
    );
    assert.ok(store.has(COMMUNITY_HANDOFF_KEY));
    assert.deepEqual(consumeCommunityHandoff(), {
      content: "今日穿搭",
      title: "今日标题",
      tags: ["日常穿搭"],
    });
    assert.equal(store.has(COMMUNITY_HANDOFF_KEY), false);
    assert.equal(consumeCommunityHandoff(), null);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("community handoff storage failures degrade to null/false without throwing", () => {
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    },
  };
  try {
    assert.equal(writeCommunityHandoff("content"), false);
    assert.equal(consumeCommunityHandoff(), null);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});
