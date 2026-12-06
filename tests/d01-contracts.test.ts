import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { API_ERRORS, ApiError, type ApiResult } from "../src/lib/shared/api-types.ts";
import {
  OutfitCompositionSchema, CompositionPublicationSnapshotSchema, WardrobeAssetMockSchema,
  TaskExampleSchema, ChannelExampleSchema, ChannelResultEventSchema,
} from "../src/lib/shared/compositions.ts";
import { ResourceMetadataSchema } from "../src/lib/shared/resources.ts";
import { TASK_STATES, CHANNEL_STATES } from "../src/lib/shared/states.ts";
import { consumeCompositionForB, buildPublicationSnapshot, consumeSnapshotForC, consumeChannelResultForC } from "../examples/d01/consumers.ts";

function fixture(name: string): unknown {
  const wrapper = JSON.parse(readFileSync(new URL("../mocks/d01/" + name + ".json", import.meta.url), "utf8"));
  assert.equal(wrapper.mock, true, "Every fixture must be explicitly marked as mock");
  return wrapper.data;
}
const composition = () => OutfitCompositionSchema.parse(fixture("outfit-composition"));
const user = { uid: "mock-user-1" };

test("all JSON mock fixtures conform to runtime schemas and contain no real URLs/tokens", () => {
  z.array(ResourceMetadataSchema).parse(fixture("resources"));
  z.array(WardrobeAssetMockSchema).parse(fixture("wardrobe-assets"));
  OutfitCompositionSchema.parse(fixture("outfit-composition"));
  CompositionPublicationSnapshotSchema.parse(fixture("publication-snapshot"));
  const tasks = z.array(TaskExampleSchema).parse(fixture("task-states"));
  const channels = z.array(ChannelExampleSchema).parse(fixture("channel-states"));
  assert.deepEqual(tasks.map((entry) => entry.status), [...TASK_STATES]);
  assert.deepEqual(channels.map((entry) => entry.status), [...CHANNEL_STATES]);
  ChannelResultEventSchema.parse(fixture("channel-result-event"));
  ChannelResultEventSchema.parse(fixture("channel-result-authorized"));
  const meta = z.strictObject({ requestId: z.string().startsWith("req_"), apiVersion: z.literal("1.0") });
  const success: ApiResult<{ resourceId: string }> = z.strictObject({
    success: z.literal(true), data: z.strictObject({ resourceId: z.string() }), meta,
  }).parse(fixture("api-success"));
  const failure: ApiResult<never> = z.strictObject({
    success: z.literal(false),
    error: z.strictObject({ code: z.literal("FORBIDDEN"), message: z.string(), retryable: z.boolean() }), meta,
  }).parse(fixture("api-error"));
  assert.equal(success.success, true);
  assert.equal(failure.error.message, API_ERRORS.FORBIDDEN.message);
  for (const name of ["resources", "wardrobe-assets", "outfit-composition", "publication-snapshot", "channel-result-event", "channel-result-authorized"]) {
    assert.doesNotMatch(JSON.stringify(fixture(name)), /https?:|Bearer |data:image|access_token|apiKey/);
  }
});

test("cross-module mocks reference the same assets/resources and include top plus bottom", () => {
  const assets = z.array(WardrobeAssetMockSchema).parse(fixture("wardrobe-assets"));
  const resources = z.array(ResourceMetadataSchema).parse(fixture("resources"));
  const outfit = composition();
  assert.deepEqual(outfit.items.map((item) => item.category), ["top", "bottom"]);
  for (const item of outfit.items) {
    const asset = assets.find((candidate) => candidate.itemId === item.itemId)!;
    assert.equal(item.resourceId, asset.resourceId);
    assert.equal(item.ownership, asset.ownership);
    assert.equal(resources.some((resource) => resource.resourceId === item.resourceId), true);
  }
  assert.equal(outfit.items[1].ownership, "wishlist");
  for (const id of [outfit.coverResourceId, outfit.previewResourceId]) {
    assert.equal(resources.some((resource) => resource.resourceId === id), true);
  }
  assert.deepEqual(new Set(resources.map((resource) => resource.access)), new Set(["private", "authorized", "public"]));
});

test("B example reads saved layout, preserves wishlist, detects wrong owner/version/deleted resource references", () => {
  const source = composition();
  const result = consumeCompositionForB(source, user, 1);
  assert.equal(result.composition.items[1].ownership, "wishlist");
  assert.equal(result.composition.items[0].x, source.items[0].x);
  assert.equal(result.resourceIds.length, 2);
  assert.throws(() => consumeCompositionForB(source, { uid: "other" }, 1), (e) => e instanceof ApiError && e.code === "FORBIDDEN");
  assert.throws(() => consumeCompositionForB(source, user, 2), (e) => e instanceof ApiError && e.code === "CONFLICT");
  source.items[0].resourceId = null;
  assert.deepEqual(consumeCompositionForB(source, user, 1).missingItemIds, [source.items[0].itemId]);
  source.status = "deleted";
  assert.throws(() => consumeCompositionForB(source, user, 1), (e) => e instanceof ApiError && e.code === "RESOURCE_UNAVAILABLE");
});

test("C snapshot example has no post/review state and refuses unpublished cover or wrong owner", () => {
  const source = composition();
  const snapshot = buildPublicationSnapshot(source, user, source.updatedAt);
  assert.deepEqual(snapshot, fixture("publication-snapshot"));
  assert.deepEqual(consumeSnapshotForC(snapshot, user), snapshot);
  assert.equal("postId" in snapshot, false);
  assert.equal("reviewStatus" in snapshot, false);
  assert.equal("body" in snapshot, false);
  assert.throws(() => consumeSnapshotForC(snapshot, { uid: "other" }));
  source.coverResourceId = null;
  assert.throws(() => buildPublicationSnapshot(source, user, source.updatedAt));
});

test("composition validation rejects malformed versions, layout, timestamps and unexpected authority fields", () => {
  const source = composition();
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, version: 0 }).success, false);
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, items: [{ ...source.items[0], scale: -1 }] }).success, false);
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, items: [{ ...source.items[0], x: Infinity }] }).success, false);
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, roles: ["admin"] }).success, false);
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, updatedAt: "2025-12-05T00:00:00Z" }).success, false);
  assert.equal(OutfitCompositionSchema.safeParse({ ...source, createdAt: "2026-12-05T00:00:00Z", updatedAt: "2026-12-05T00:00:00.100Z" }).success, true);
});

test("C10 example distinguishes exported/verified metrics and rejects invented publication/unauthorized metrics", () => {
  const exported = consumeChannelResultForC(fixture("channel-result-event"), user);
  assert.equal(exported.status, "exported");
  assert.equal(exported.metrics, undefined);
  const published = consumeChannelResultForC(fixture("channel-result-authorized"), user);
  assert.equal(published.metrics?.source, "official_api");
  assert.equal(ChannelResultEventSchema.safeParse({ ...exported, status: "published" }).success, false);
  assert.equal(ChannelResultEventSchema.safeParse({ ...exported, metrics: published.metrics }).success, false);
  assert.equal(ChannelResultEventSchema.safeParse({ ...published, metrics: { ...published.metrics, authorized: false } }).success, false);
  assert.throws(() => consumeChannelResultForC(published, { uid: "other" }));
});
