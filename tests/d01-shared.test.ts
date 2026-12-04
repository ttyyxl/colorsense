import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { API_ERRORS, ApiError } from "../src/lib/shared/api-types.ts";
import { apiFailure, apiSuccess, callUpstream, parseJson, runApi } from "../src/lib/shared/api.ts";
import { readSharedApiResponse } from "../src/lib/shared/api-client.ts";
import { createLogger, createRequestId, normalizeRequestId, readLogLevel, type LogContext, type LogEvent } from "../src/lib/shared/logger.ts";
import { assertResourceOwner } from "../src/lib/shared/ownership.ts";
import { canAccessResource, type ResourceMetadata } from "../src/lib/shared/resources.ts";
import { MockStorageAdapter } from "../src/lib/shared/mock-storage.ts";
import { TASK_STATES, CHANNEL_STATES, isTaskState, isChannelState, canRetryChannel, isChannelPublished } from "../src/lib/shared/states.ts";

const user = { uid: "mock-owner" };
const other = { uid: "mock-other" };
const privateResource: ResourceMetadata = {
  resourceId: "mock-private", ownerUserId: user.uid, kind: "wardrobe_original",
  mediaType: "image/png", access: "private", version: 1, status: "active", createdAt: "2026-12-05T00:00:00Z",
};
const errorCode = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;

test("API error codes map to HTTP and do not expose raw exceptions", async () => {
  for (const [code, definition] of Object.entries(API_ERRORS)) {
    const response = apiFailure(new ApiError(code as keyof typeof API_ERRORS));
    assert.equal(response.status, definition.status);
    const payload = await response.json();
    assert.equal(payload.error.code, code);
    assert.equal(payload.meta.requestId, response.headers.get("X-Request-Id"));
  }
  const unknown = apiFailure(new Error("password=private-secret; data:image/png;base64,AAAA"));
  const text = await unknown.text();
  assert.equal(unknown.status, 500);
  assert.doesNotMatch(text, /private-secret|base64|password/);
});

test("success keeps one requestId and new client reader validates payload", async () => {
  const requestId = createRequestId();
  const response = apiSuccess({ value: 1 }, { requestId, status: 201 });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("X-Request-Id"), requestId);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await readSharedApiResponse(response, z.object({ value: z.number() })), { value: 1 });
  await assert.rejects(readSharedApiResponse(apiFailure(new ApiError("FORBIDDEN")), z.unknown()), errorCode("FORBIDDEN"));
  await assert.rejects(readSharedApiResponse(Response.json({ success: true, data: {} }), z.string()), errorCode("UPSTREAM_ERROR"));
  await assert.rejects(readSharedApiResponse(new Response("invalid"), z.unknown()), errorCode("UPSTREAM_ERROR"));
  assert.notEqual(normalizeRequestId("Bearer secret\r\ninjection"), "Bearer secret\r\ninjection");
});

test("JSON parameters reject malformed and semantically invalid input", async () => {
  const schema = z.strictObject({ count: z.number().int().positive() });
  const request = (body: string) => new Request("http://localhost/mock", { method: "POST", body });
  await assert.rejects(parseJson(request("{"), schema), errorCode("VALIDATION_ERROR"));
  await assert.rejects(parseJson(request('{"count":-1}'), schema), errorCode("VALIDATION_ERROR"));
  assert.deepEqual(await parseJson(request('{"count":2}'), schema), { count: 2 });
});

test("upstream timeout and failure are safe and never automatically retried", async () => {
  let calls = 0;
  await assert.rejects(callUpstream(async () => {
    calls++;
    throw new DOMException("secret URL", "TimeoutError");
  }), errorCode("UPSTREAM_TIMEOUT"));
  assert.equal(calls, 1);
  await assert.rejects(callUpstream(async () => { throw new Error("vendor key"); }), errorCode("UPSTREAM_ERROR"));
  assert.equal(await callUpstream(async () => 42), 42);
});

test("API boundary shares tracing ID on caught errors and successful handlers", async () => {
  const failure = await runApi(async () => { throw new ApiError("AUTH_REQUIRED"); });
  assert.equal(failure.status, 401);
  const success = await runApi(async ({ requestId }) => apiSuccess({ ok: true }, { requestId }));
  const payload = await success.json();
  assert.equal(payload.meta.requestId, success.headers.get("X-Request-Id"));
});

test("ownership requires explicit server-side uid mapping and nonempty IDs", () => {
  assert.doesNotThrow(() => assertResourceOwner(user, user.uid));
  assert.throws(() => assertResourceOwner(other, user.uid), errorCode("FORBIDDEN"));
  assert.throws(() => assertResourceOwner({ uid: "" }, ""), errorCode("FORBIDDEN"));
});

test("private/public/authorized resources and usage permissions fail closed", async () => {
  assert.equal(await canAccessResource(privateResource, { user, purpose: "canvas" }), true);
  assert.equal(await canAccessResource(privateResource, { user: other, purpose: "view", policy: () => true }), false);
  assert.equal(await canAccessResource(privateResource, { user: null, purpose: "view" }), false);
  assert.equal(await canAccessResource(privateResource, { user, purpose: "external_publish" }), false);
  assert.equal(await canAccessResource(privateResource, { user, purpose: "external_publish", policy: () => true }), true);
  const authorized = { ...privateResource, access: "authorized" as const };
  assert.equal(await canAccessResource(authorized, { user: other, purpose: "ai_reference" }), false);
  assert.equal(await canAccessResource(authorized, { user: other, purpose: "ai_reference", policy: () => true }), true);
  const publicResource = { ...privateResource, access: "public" as const };
  assert.equal(await canAccessResource(publicResource, { user: null, purpose: "view" }), true);
  assert.equal(await canAccessResource(publicResource, { user: other, purpose: "community_publish" }), false);
  for (const status of ["deleted", "revoked", "expired"] as const) {
    assert.equal(await canAccessResource({ ...publicResource, status }, { user, purpose: "view" }), false);
  }
});

test("mock storage copies bytes, checks owner/version, returns no URL and deletes idempotently", async () => {
  const storage = new MockStorageAdapter();
  const bytes = new Uint8Array([1, 2, 3]);
  const written = await storage.put({ kind: "garment_cutout", mediaType: "image/png", bytes }, { user, purpose: "canvas" });
  assert.equal(written.mode, "mock");
  assert.equal(written.persisted, false);
  assert.equal("url" in written, false);
  const ref = { resourceId: written.resource.resourceId, version: written.resource.version };
  bytes[0] = 9;
  written.resource.ownerUserId = "tampered";
  const read = await storage.read(ref, { user, purpose: "view" });
  assert.equal(read.bytes[0], 1);
  read.bytes[0] = 7;
  assert.equal((await storage.read(ref, { user, purpose: "view" })).bytes[0], 1);
  await assert.rejects(storage.read(ref, { user: other, purpose: "view" }), errorCode("FORBIDDEN"));
  await assert.rejects(storage.read({ ...ref, version: 2 }, { user, purpose: "view" }), errorCode("CONFLICT"));
  await assert.rejects(storage.remove(ref, other), errorCode("FORBIDDEN"));
  await storage.remove(ref, user);
  await storage.remove(ref, user);
  await assert.rejects(storage.read(ref, { user, purpose: "view" }), errorCode("RESOURCE_UNAVAILABLE"));
});

test("mock storage rejects unsigned public writes, missing identity and invalid data", async () => {
  const storage = new MockStorageAdapter();
  const input = { kind: "garment_cutout" as const, mediaType: "image/png" as const, bytes: new Uint8Array([1]) };
  await assert.rejects(storage.put(input, { user: null, purpose: "canvas" }), errorCode("AUTH_REQUIRED"));
  await assert.rejects(storage.put({ ...input, access: "public" }, { user, purpose: "canvas" }), errorCode("FORBIDDEN"));
  await assert.rejects(storage.put({ ...input, bytes: new Uint8Array() }, { user, purpose: "canvas" }), errorCode("VALIDATION_ERROR"));
  const result = await storage.put({ ...input, access: "authorized" }, { user, purpose: "canvas", policy: () => true });
  await assert.rejects(storage.read(result.resource, { user: other, purpose: "view" }), errorCode("FORBIDDEN"));
  assert.equal((await storage.read(result.resource, { user: other, purpose: "view", policy: () => true })).mode, "mock");
});

test("delete during an asynchronous policy check blocks the pending read", async () => {
  const storage = new MockStorageAdapter();
  const result = await storage.put({ kind: "garment_cutout", mediaType: "image/png", bytes: new Uint8Array([1]), access: "authorized" }, { user, purpose: "canvas", policy: () => true });
  await assert.rejects(storage.read(result.resource, {
    user: other, purpose: "view",
    policy: async () => { await storage.remove(result.resource, user); return true; },
  }), errorCode("RESOURCE_UNAVAILABLE"));
});

test("mock adapter is unavailable in production even if constructed earlier", async (t) => {
  const storage = new MockStorageAdapter();
  const prior = process.env.NODE_ENV;
  Reflect.set(process.env, "NODE_ENV", "production");
  t.after(() => {
    if (prior === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", prior);
  });
  await assert.rejects(storage.put({ kind: "garment_cutout", mediaType: "image/png", bytes: new Uint8Array([1]) }, { user, purpose: "view" }), errorCode("RESOURCE_UNAVAILABLE"));
});

test("task/channel vocabularies stay separate and unknown/exported cannot retry or claim publication", () => {
  assert.equal(TASK_STATES.length, 7);
  assert.equal(CHANNEL_STATES.length, 9);
  assert.equal(isTaskState("exported"), false);
  assert.equal(isChannelState("processing"), false);
  assert.equal(isTaskState({ status: "success" }), false);
  assert.equal(isChannelPublished("exported"), false);
  assert.equal(isChannelPublished("published"), true);
  assert.equal(canRetryChannel("unknown", true), false);
  assert.equal(canRetryChannel("failed", false), false);
  assert.equal(canRetryChannel("failed", true), true);
});

test("log whitelist rejects nested credentials, error text, URLs, images and malicious IDs/events", () => {
  const lines: string[] = [];
  const log = createLogger("info", (line) => lines.push(line));
  const context = {
    requestId: "Bearer credential-secret", module: "D", durationMs: 5, httpStatus: 504, code: "UPSTREAM_TIMEOUT",
    Authorization: "Bearer credential-secret", password: "password-secret",
    nested: { apiKey: "key-secret", image: "data:image/png;base64,AAAA" },
    error: new Error("vendor-secret"), url: "https://private.invalid/?token=secret",
  } as LogContext;
  log("debug", "api.completed", context);
  assert.equal(lines.length, 0);
  log("error", "data:image/png;base64,AAAA" as LogEvent, context);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.event, "log.invalid_event");
  assert.equal(entry.module, "D");
  assert.equal(entry.code, "UPSTREAM_TIMEOUT");
  assert.equal(Number.isNaN(Date.parse(entry.timestamp)), false);
  assert.doesNotMatch(lines[0], /credential-secret|password-secret|key-secret|vendor-secret|base64|private.invalid/);
  assert.deepEqual(Object.keys(entry).sort(), ["timestamp", "level", "event", "requestId", "module", "durationMs", "httpStatus", "code"].sort());
});

test("log configuration has a safe default and can suppress all logs", () => {
  assert.equal(readLogLevel("invalid"), "info");
  assert.equal(readLogLevel("warn"), "warn");
  const lines: string[] = [];
  createLogger("silent", (line) => lines.push(line))("error", "api.completed", {
    requestId: createRequestId(), module: "D",
  });
  assert.equal(lines.length, 0);
});
