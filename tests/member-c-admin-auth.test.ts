import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as nextEnv from "@next/env";

(process.env as Record<string, string>).NODE_ENV = "test";

import {
  ADMIN_SESSION_COOKIE_NAME,
  hashAdminPassword,
  signAdminSessionToken,
  validateAdminPasswordStrength,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from "../src/lib/server/member-c/admin-crypto.ts";
import { setTestAdminCookieResolver, setTestAuthResolver } from "../src/lib/server/member-c/auth.ts";
import { InMemoryMemberCStore } from "../src/lib/server/member-c/memory-store.ts";
import { setTestMemberCStore } from "../src/lib/server/member-c/runtime.ts";
import {
  clearAdminSessionState,
  getAdminSessionSnapshot,
  getServerAdminSessionSnapshot,
  isValidAdminSession,
  resetAdminSessionStoreForTests,
  setAdminSessionVerified,
  shouldShowAdminEntry,
  shouldShowNavbarAdminEntry,
  subscribeAdminSession,
  verifyAdminSession,
} from "../src/lib/client/admin-session-store.ts";

import * as adminLoginRoute from "../src/app/api/admin/auth/login/route.ts";
import * as adminLogoutRoute from "../src/app/api/admin/auth/logout/route.ts";
import * as adminMeRoute from "../src/app/api/admin/auth/me/route.ts";
import * as adminSessionRoute from "../src/app/api/admin/auth/session/route.ts";
import * as adminChangePwRoute from "../src/app/api/admin/auth/change-password/route.ts";
import * as adminAccountsRoute from "../src/app/api/admin/accounts/route.ts";
import * as adminAccountPatchRoute from "../src/app/api/admin/accounts/[id]/route.ts";
import * as postsRoute from "../src/app/api/community/posts/route.ts";
import * as postDetailRoute from "../src/app/api/community/posts/[id]/route.ts";
import * as postLikeRoute from "../src/app/api/community/posts/[id]/like/route.ts";
import * as postFavoriteRoute from "../src/app/api/community/posts/[id]/favorite/route.ts";
import * as postCommentsRoute from "../src/app/api/community/posts/[id]/comments/route.ts";
import * as postCommentDeleteRoute from "../src/app/api/community/posts/[id]/comments/[commentId]/route.ts";
import * as myPostsRoute from "../src/app/api/me/posts/route.ts";
import * as myAppealsRoute from "../src/app/api/me/appeals/route.ts";
import * as modQueueRoute from "../src/app/api/community/moderation/queue/route.ts";
import * as modReviewRoute from "../src/app/api/community/moderation/posts/[id]/review/route.ts";
import * as modResolveAppealRoute from "../src/app/api/community/moderation/appeals/[id]/resolve/route.ts";

let currentCloudBaseActor: { uid: string; email: string } | null = null;
let currentAdminCookie: string | null = null;

function extractSetCookieValue(res: Response, cookieName: string): string | null {
  const raw = res.headers.get("set-cookie");
  if (!raw) return null;
  const match = new RegExp(`${cookieName}=([^;]+)`).exec(raw);
  return match ? decodeURIComponent(match[1]) : null;
}

function jsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function setupAdminFixture() {
  const store = new InMemoryMemberCStore();
  setTestMemberCStore(store);
  currentCloudBaseActor = null;
  currentAdminCookie = null;

  setTestAuthResolver(async () =>
    currentCloudBaseActor
      ? { uid: currentCloudBaseActor.uid, email: currentCloudBaseActor.email, email_verified: true }
      : null,
  );
  setTestAdminCookieResolver(async () => currentAdminCookie);

  // 普通用户（CloudBase 邮箱用户）
  await store.upsertUser("user-regular-1", {
    email: "regular@example.com",
    nickname: "普通用户A",
    role: "user",
    onboardingCompleted: true,
  });

  // 独立管理员账号（无邮箱、无手机号）
  await store.upsertUser("admin:csadmin", {
    email: "",
    nickname: "管理员(csadmin)",
    role: "admin",
    onboardingCompleted: true,
    personaSkipped: true,
  });
  const adminAccount = await store.createAdminAccount({
    username: "csadmin",
    passwordHash: hashAdminPassword("AdminPass123"),
    userId: "admin:csadmin",
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 1,
    lastLoginAt: null,
    passwordChangedAt: new Date().toISOString(),
    createdBy: "test-fixture",
  });

  // 独立审核员账号（无邮箱、无手机号）
  await store.upsertUser("admin:csmod", {
    email: "",
    nickname: "审核员(csmod)",
    role: "moderator",
    onboardingCompleted: true,
    personaSkipped: true,
  });
  const modAccount = await store.createAdminAccount({
    username: "csmod",
    passwordHash: hashAdminPassword("ModPass123"),
    userId: "admin:csmod",
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 1,
    lastLoginAt: null,
    passwordChangedAt: new Date().toISOString(),
    createdBy: "test-fixture",
  });

  return { store, adminAccount, modAccount };
}

test("Admin Crypto: Argon2id PHC hashing, password strength, and tamper-evident session tokens", () => {
  const hash = hashAdminPassword("SecurePass99");
  assert.match(hash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(verifyAdminPassword("SecurePass99", hash), true);
  assert.equal(verifyAdminPassword("WrongPass99", hash), false);

  assert.equal(validateAdminPasswordStrength("short1").ok, false);
  assert.equal(validateAdminPasswordStrength("onlyletters").ok, false);
  assert.equal(validateAdminPasswordStrength("ValidPass1").ok, true);

  const signed = signAdminSessionToken(
    { sub: "id-1", uid: "admin:csadmin", username: "csadmin", role: "admin", tv: 1 },
    1_700_000_000_000,
  );
  assert.ok(verifyAdminSessionToken(signed.token, 1_700_000_060_000));
  // 篡改签名失效
  assert.equal(verifyAdminSessionToken(`${signed.token}tamper`, 1_700_000_060_000), null);
  // 过期失效
  assert.equal(verifyAdminSessionToken(signed.token, 1_700_000_000_000 + 20 * 3600 * 1000), null);
});

test("Admin Auth: username-only login, lockout after 5 failures, disable, password change, logout revocation, and regular user isolation", async () => {
  const { store, modAccount } = await setupAdminFixture();

  // 1. 管理员登录（无邮箱），返回信息绝不含 passwordHash
  const loginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "CSAdmin",
      password: "AdminPass123",
    }),
  );
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.equal(loginJson.admin.username, "csadmin");
  assert.equal(loginJson.admin.role, "admin");
  assert.equal("passwordHash" in loginJson.admin, false);
  assert.equal("password_hash" in loginJson.admin, false);

  const cookieToken = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(cookieToken);
  currentAdminCookie = cookieToken;

  // 2. 会话验证通过
  const meRes = await adminMeRoute.GET();
  assert.equal(meRes.status, 200);
  assert.equal((await meRes.json()).admin.username, "csadmin");

  // 3. 管理员列表不返回 passwordHash
  const accountsRes = await adminAccountsRoute.GET();
  assert.equal(accountsRes.status, 200);
  const accountsJson = await accountsRes.json();
  assert.equal(accountsJson.accounts.length, 2);
  for (const acc of accountsJson.accounts) {
    assert.equal("passwordHash" in acc, false);
    assert.equal("password_hash" in acc, false);
  }

  // 4. 修改密码后轮换新 Cookie，且旧 Cookie 与旧密码立即失效
  const oldCookie = currentAdminCookie;
  const changeRes = await adminChangePwRoute.POST(
    jsonReq("http://localhost/api/admin/auth/change-password", "POST", {
      currentPassword: "AdminPass123",
      newPassword: "NewAdminPass456",
    }),
  );
  assert.equal(changeRes.status, 200);
  const rotatedCookie = extractSetCookieValue(changeRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(rotatedCookie);

  currentAdminCookie = oldCookie;
  assert.equal((await adminMeRoute.GET()).status, 401);

  currentAdminCookie = rotatedCookie;
  assert.equal((await adminMeRoute.GET()).status, 200);

  // 5. 退出登录后吊销 token_version，重放旧 Cookie 仍返回 401
  const logoutRes = await adminLogoutRoute.POST();
  assert.equal(logoutRes.status, 200);
  currentAdminCookie = rotatedCookie;
  assert.equal((await adminMeRoute.GET()).status, 401);

  // 6. 连续 5 次输错密码触发 429 锁定
  currentAdminCookie = null;
  for (let i = 1; i <= 4; i += 1) {
    const failRes = await adminLoginRoute.POST(
      jsonReq("http://localhost/api/admin/auth/login", "POST", {
        username: "csmod",
        password: "WrongPassword99",
      }),
    );
    assert.equal(failRes.status, 401);
  }
  const fifthFail = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csmod",
      password: "WrongPassword99",
    }),
  );
  assert.equal(fifthFail.status, 429);

  // 7. 禁用账号禁止登录，且已有会话失效
  await store.updateAdminAccount(modAccount.id, { isActive: false, failedLoginAttempts: 0, lockedUntil: null });
  const disabledLogin = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csmod",
      password: "ModPass123",
    }),
  );
  assert.equal(disabledLogin.status, 403);

  // 8. 普通用户无法访问 /api/admin/* 与 /api/community/moderation/*
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  currentAdminCookie = null;
  assert.equal((await adminMeRoute.GET()).status, 403);
  assert.equal((await adminAccountsRoute.GET()).status, 403);
  assert.equal((await modQueueRoute.GET()).status, 403);

  // 9. 普通用户通过修改参数也无法成为管理员
  const disableAttempt = await adminAccountPatchRoute.PATCH(
    jsonReq(`http://localhost/api/admin/accounts/${modAccount.id}`, "PATCH", { isActive: true }),
    { params: { id: modAccount.id } },
  );
  assert.equal(disableAttempt.status, 403);
});

test("End-to-End Moderation Flow: regular user submits posts, admin approves/rejects/removes/restores, author sees review reason", async () => {
  await setupAdminFixture();

  // 1. 普通用户投稿两篇帖子
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  const p1Res = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "合规夏型通勤穿搭",
      content: "雾霾蓝西装搭配米白内搭，温柔知性。",
      adaptedSeasons: ["summer"],
      userConfirmed: true,
      idempotencyKey: "e2e-post-1-key",
    }),
  );
  const p2Res = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "违规广告测试帖",
      content: "包含未经授权内容，用于测试审核拒绝原因。",
      adaptedSeasons: ["spring"],
      userConfirmed: true,
      idempotencyKey: "e2e-post-2-key",
    }),
  );
  assert.equal(p1Res.status, 201);
  assert.equal(p2Res.status, 201);
  const p1Id = (await p1Res.json()).id as string;
  const p2Id = (await p2Res.json()).id as string;

  // 2. 管理员登录后台
  currentCloudBaseActor = null;
  const loginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csadmin",
      password: "AdminPass123",
    }),
  );
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(currentAdminCookie);

  // 3. 查询待审核队列包含 p1 与 p2
  const queueRes = await (await modQueueRoute.GET()).json();
  assert.equal(queueRes.counts.pending, 2);

  // 4. 审核通过 p1，审核拒绝 p2 并写明原因
  const approveRes = await modReviewRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${p1Id}/review`, "POST", {
      decision: "approve",
      reason: "内容优质，准予公开",
    }),
    { params: { id: p1Id } },
  );
  assert.equal(approveRes.status, 200);

  const rejectRes = await modReviewRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${p2Id}/review`, "POST", {
      decision: "reject",
      reason: "存在未经授权营销内容",
    }),
    { params: { id: p2Id } },
  );
  assert.equal(rejectRes.status, 200);

  // 5. 公开社区仅能看到 p1，看不到 p2
  currentAdminCookie = null;
  const publicFeed = await (await postsRoute.GET(new Request("http://localhost/api/community/posts?feed=latest"))).json();
  assert.equal(publicFeed.posts.some((p: { id: string }) => p.id === p1Id), true);
  assert.equal(publicFeed.posts.some((p: { id: string }) => p.id === p2Id), false);

  // 6. 作者在个人作品列表能看到 p2 的拒绝原因
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  const myPostsJson = await (await myPostsRoute.GET()).json();
  const rejectedMine = myPostsJson.posts.find((p: { id: string }) => p.id === p2Id);
  assert.equal(rejectedMine.status, "rejected");
  assert.equal(rejectedMine.reviewNote, "存在未经授权营销内容");

  // 7. 管理员下架 p1 -> 作者申诉 -> 管理员审批恢复
  currentCloudBaseActor = null;
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  await modReviewRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${p1Id}/review`, "POST", {
      decision: "remove",
      reason: "临时核查下架",
    }),
    { params: { id: p1Id } },
  );

  currentAdminCookie = null;
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  const appealRes = await myAppealsRoute.POST(
    jsonReq("http://localhost/api/me/appeals", "POST", {
      postId: p1Id,
      reason: "已完成自查并补充说明，申请恢复。",
    }),
  );
  assert.equal(appealRes.status, 201);
  const appealId = (await appealRes.json()).appeal.id as string;

  currentCloudBaseActor = null;
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  const resolveAppealRes = await modResolveAppealRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/appeals/${appealId}/resolve`, "POST", {
      decision: "approve",
      note: "申诉通过恢复公开",
    }),
    { params: { id: appealId } },
  );
  assert.equal(resolveAppealRes.status, 200);
});

test("Admin Auth SQL Migration: idempotent, RLS enabled, and safe down script", () => {
  const upSql = fs.readFileSync(
    path.resolve(process.cwd(), "db/migrations/20261205_member_c_admin_auth_up.sql"),
    "utf8",
  );
  const downSql = fs.readFileSync(
    path.resolve(process.cwd(), "db/migrations/20261205_member_c_admin_auth_down.sql"),
    "utf8",
  );

  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_admin_accounts/i);
  assert.match(upSql, /cs_admin_accounts_username_lower_uidx/i);
  assert.match(upSql, /alter\s+table\s+cs_admin_accounts\s+enable\s+row\s+level\s+security/i);
  assert.match(upSql, /references\s+cs_users\s*\(user_id\)/i);
  assert.match(downSql, /drop\s+table\s+if\s+exists\s+cs_admin_accounts/i);
  assert.equal(/drop\s+table[^;]*\bcs_users\b/i.test(downSql), false);
});

test("PostgreSQL env reading: isDatabaseConfigured reads process.env dynamically at runtime", async () => {
  const { isDatabaseConfigured } = await import("../src/lib/server/pg.ts");
  const prevEnvId = process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
  const prevApiKey = process.env.CLOUDBASE_APIKEY;

  try {
    delete process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
    delete process.env.CLOUDBASE_APIKEY;
    assert.equal(isDatabaseConfigured(), false);

    process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = "dummy-env-id";
    assert.equal(isDatabaseConfigured(), false);

    process.env.CLOUDBASE_APIKEY = "dummy-api-key";
    assert.equal(isDatabaseConfigured(), true);
  } finally {
    if (prevEnvId === undefined) delete process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
    else process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = prevEnvId;

    if (prevApiKey === undefined) delete process.env.CLOUDBASE_APIKEY;
    else process.env.CLOUDBASE_APIKEY = prevApiKey;
  }
});

test("Admin CLI --sql-only succeeds without database env vars or API keys", () => {
  const scriptPath = path.resolve(process.cwd(), "scripts/create-admin-account.ts");
  const stdout = execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      scriptPath,
      "--username",
      "sqlcheck",
      "--role",
      "admin",
      "--password-env",
      "TEST_SQL_ONLY_PW",
      "--sql-only",
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        CLOUDBASE_APIKEY: "",
        NEXT_PUBLIC_CLOUDBASE_ENV_ID: "",
        TEST_SQL_ONLY_PW: "SqlOnlyPass123",
      },
      encoding: "utf8",
    },
  );

  assert.match(stdout, /insert into cs_users/i);
  assert.match(stdout, /insert into cs_admin_accounts/i);
  assert.match(stdout, /'admin:sqlcheck'/);
  assert.match(stdout, /\$argon2id\$/);
  assert.equal(stdout.includes("尚未配置"), false);
  assert.equal(stdout.includes("执行失败"), false);
});

test("@next/env loadEnvConfig loads .env.local from project dir before DB check", async () => {
  const { isDatabaseConfigured } = await import("../src/lib/server/pg.ts");
  const loadEnvConfig =
    nextEnv.loadEnvConfig ??
    (nextEnv as unknown as { default?: { loadEnvConfig?: typeof nextEnv.loadEnvConfig } }).default?.loadEnvConfig;
  const resetEnv =
    nextEnv.resetEnv ??
    (nextEnv as unknown as { default?: { resetEnv?: typeof nextEnv.resetEnv } }).default?.resetEnv;

  assert.equal(typeof loadEnvConfig, "function");

  const prevNodeEnv = process.env.NODE_ENV;
  const prevEnvId = process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
  const prevApiKey = process.env.CLOUDBASE_APIKEY;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "colorsense-env-test-"));

  try {
    fs.writeFileSync(
      path.join(tmpDir, ".env.local"),
      "NEXT_PUBLIC_CLOUDBASE_ENV_ID=tmp-cloudbase-env\nCLOUDBASE_APIKEY=tmp-cloudbase-key\n",
      "utf8",
    );
    delete process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
    delete process.env.CLOUDBASE_APIKEY;
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    if (typeof resetEnv === "function") resetEnv();

    assert.equal(isDatabaseConfigured(), false);
    loadEnvConfig!(tmpDir, true, { info: () => {}, error: () => {} }, true);
    assert.equal(isDatabaseConfigured(), true);
  } finally {
    if (typeof resetEnv === "function") resetEnv();
    if (prevNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;

    if (prevEnvId === undefined) delete process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID;
    else process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID = prevEnvId;

    if (prevApiKey === undefined) delete process.env.CLOUDBASE_APIKEY;
    else process.env.CLOUDBASE_APIKEY = prevApiKey;

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Admin Session Probe & Dual-Session Logout: /api/admin/auth/session isolates regular users and dual-session logout preserves regular session", async () => {
  await setupAdminFixture();

  // 1. 游客态返回 200 { authenticated: false, admin: null }
  const guestRes = await adminSessionRoute.GET();
  assert.equal(guestRes.status, 200);
  assert.deepEqual(await guestRes.json(), { authenticated: false, admin: null });

  // 2. 仅普通用户登录时，不视为管理员
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  const regularRes = await adminSessionRoute.GET();
  assert.equal(regularRes.status, 200);
  assert.deepEqual(await regularRes.json(), { authenticated: false, admin: null });

  // 3. 管理员登录后（即便同浏览器仍有普通用户态），session 探针准确返回 admin 会话
  const adminLoginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csadmin",
      password: "AdminPass123",
    }),
  );
  assert.equal(adminLoginRes.status, 200);
  currentAdminCookie = extractSetCookieValue(adminLoginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(currentAdminCookie);

  const dualAdminSessionRes = await adminSessionRoute.GET();
  assert.equal(dualAdminSessionRes.status, 200);
  const dualAdminJson = await dualAdminSessionRes.json();
  assert.equal(dualAdminJson.authenticated, true);
  assert.equal(dualAdminJson.admin.username, "csadmin");
  assert.equal(dualAdminJson.admin.role, "admin");

  // 4. 双会话状态下执行管理员退出登录，仍能吊销管理员 token_version 且不影响普通用户接口
  const savedCookie = currentAdminCookie;
  const logoutRes = await adminLogoutRoute.POST();
  assert.equal(logoutRes.status, 200);
  assert.equal(extractSetCookieValue(logoutRes, ADMIN_SESSION_COOKIE_NAME) ?? "", "");

  // 旧 Cookie 已吊销：/me 拒绝、/session 返回未登录
  currentAdminCookie = savedCookie;
  assert.equal((await adminMeRoute.GET()).status, 403);
  assert.deepEqual(await (await adminSessionRoute.GET()).json(), { authenticated: false, admin: null });

  // 普通用户自身业务接口仍保持可用
  currentAdminCookie = null;
  const myPostsRes = await myPostsRoute.GET();
  assert.equal(myPostsRes.status, 200);
});

test("Moderator Role Boundary: moderator can access moderation queue & session probe, but is blocked from admin account management", async () => {
  const { modAccount } = await setupAdminFixture();

  const modLoginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csmod",
      password: "ModPass123",
    }),
  );
  assert.equal(modLoginRes.status, 200);
  currentAdminCookie = extractSetCookieValue(modLoginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(currentAdminCookie);

  // 1. 审核员 session 探针返回 role=moderator
  const modSessionRes = await adminSessionRoute.GET();
  assert.equal(modSessionRes.status, 200);
  const modSessionJson = await modSessionRes.json();
  assert.equal(modSessionJson.authenticated, true);
  assert.equal(modSessionJson.admin.username, "csmod");
  assert.equal(modSessionJson.admin.role, "moderator");

  // 2. 审核员可正常访问审核队列
  const queueRes = await modQueueRoute.GET();
  assert.equal(queueRes.status, 200);

  // 3. 审核员访问管理员账号管理接口必须被服务端拒绝（403 ADMIN_ROLE_REQUIRED）
  const listAccountsRes = await adminAccountsRoute.GET();
  assert.equal(listAccountsRes.status, 403);
  assert.equal((await listAccountsRes.json()).error, "ADMIN_ROLE_REQUIRED");

  const patchAccountRes = await adminAccountPatchRoute.PATCH(
    jsonReq(`http://localhost/api/admin/accounts/${modAccount.id}`, "PATCH", { isActive: false }),
    { params: { id: modAccount.id } },
  );
  assert.equal(patchAccountRes.status, 403);
  assert.equal((await patchAccountRes.json()).error, "ADMIN_ROLE_REQUIRED");
});

test("Admin Session API Edge Cases: anti-cache headers, expired token, disabled account, revoked tokenVersion, and regular user isolation", async () => {
  const { store, adminAccount } = await setupAdminFixture();

  // 1. Anti-cache headers & unauthenticated payload
  const unauthRes = await adminSessionRoute.GET();
  assert.equal(unauthRes.status, 200);
  assert.match(unauthRes.headers.get("cache-control") ?? "", /no-store/i);
  assert.match(unauthRes.headers.get("vary") ?? "", /cookie/i);
  assert.deepEqual(await unauthRes.json(), { authenticated: false, admin: null });

  // 2. Expired token -> unauthenticated
  const expiredToken = signAdminSessionToken(
    { sub: adminAccount.id, uid: adminAccount.userId, username: adminAccount.username, role: "admin", tv: 1 },
    Date.now() - 24 * 3600 * 1000,
  ).token;
  currentAdminCookie = expiredToken;
  const expiredRes = await adminSessionRoute.GET();
  assert.equal(expiredRes.status, 200);
  assert.deepEqual(await expiredRes.json(), { authenticated: false, admin: null });

  // 3. Valid login -> authenticated: true
  const loginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csadmin",
      password: "AdminPass123",
    }),
  );
  assert.equal(loginRes.status, 200);
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(currentAdminCookie);
  assert.equal((await (await adminSessionRoute.GET()).json()).authenticated, true);

  // 4. Disabled account -> unauthenticated immediately
  await store.updateAdminAccount(adminAccount.id, { isActive: false });
  assert.deepEqual(await (await adminSessionRoute.GET()).json(), { authenticated: false, admin: null });

  // 5. Re-enable account with bumped tokenVersion -> old token still rejected
  await store.updateAdminAccount(adminAccount.id, { isActive: true, tokenVersion: 2 });
  assert.deepEqual(await (await adminSessionRoute.GET()).json(), { authenticated: false, admin: null });

  // 6. Regular CloudBase user without admin cookie -> unauthenticated
  currentAdminCookie = null;
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  assert.deepEqual(await (await adminSessionRoute.GET()).json(), { authenticated: false, admin: null });
});

test("Client Admin Session Store: default hidden, unmounted logout clears cache, race guard discards stale verify, and fail-closed on error", async () => {
  resetAdminSessionStoreForTests();

  const validAdmin = {
    adminAccountId: "adm-1",
    uid: "admin:csadmin",
    username: "csadmin",
    nickname: "管理员",
    role: "admin" as const,
    lastLoginAt: null,
  };
  const validMod = { ...validAdmin, adminAccountId: "mod-1", uid: "admin:csmod", username: "csmod", role: "moderator" as const };

  // 1. Default / SSR / checking state never shows admin entry
  assert.equal(shouldShowAdminEntry(getServerAdminSessionSnapshot()), false);
  assert.equal(shouldShowAdminEntry(getAdminSessionSnapshot()), false);
  assert.equal(getAdminSessionSnapshot().status, "checking");

  // 2. Role & DTO validation
  assert.equal(isValidAdminSession(validAdmin), true);
  assert.equal(isValidAdminSession(validMod), true);
  assert.equal(isValidAdminSession({ ...validAdmin, role: "user" }), false);
  assert.equal(isValidAdminSession({ ...validAdmin, username: "" }), false);

  // 3. Bug #1 regression: unmounted Navbar (0 listeners) + clearAdminSessionState clears module cache immediately
  setAdminSessionVerified(validAdmin);
  assert.equal(shouldShowAdminEntry(getAdminSessionSnapshot()), true);

  // Ensure zero subscribers when clearing (simulating Navbar unmounted on /admin)
  clearAdminSessionState();
  const nextSnap = getAdminSessionSnapshot();
  assert.equal(nextSnap.status, "unauthenticated");
  assert.equal(nextSnap.authenticated, false);
  assert.equal(nextSnap.adminSession, null);
  assert.equal(shouldShowAdminEntry(nextSnap), false);

  let notifiedCount = 0;
  const unsub = subscribeAdminSession(() => {
    notifiedCount += 1;
  });
  assert.equal(shouldShowAdminEntry(getAdminSessionSnapshot()), false);

  // 4. Bug #2 race guard: in-flight verifyAdminSession started before logout must NOT overwrite post-logout state
  let resolveSlowFetch!: (val: { authenticated: boolean; admin: typeof validAdmin | null }) => void;
  const slowPromise = verifyAdminSession(
    () =>
      new Promise((resolve) => {
        resolveSlowFetch = resolve;
      }),
  );
  // Logout happens while slow fetch is still in flight
  clearAdminSessionState();
  resolveSlowFetch({ authenticated: true, admin: validAdmin });
  const afterRace = await slowPromise;
  assert.equal(afterRace.status, "unauthenticated");
  assert.equal(shouldShowAdminEntry(getAdminSessionSnapshot()), false);

  // 5. Fail-closed on network / server error even if previously authenticated
  setAdminSessionVerified(validMod);
  assert.equal(shouldShowAdminEntry(getAdminSessionSnapshot()), true);
  const failedState = await verifyAdminSession(async () => {
    throw new Error("network error");
  });
  assert.equal(failedState.status, "unauthenticated");
  assert.equal(failedState.adminSession, null);
  assert.equal(shouldShowAdminEntry(failedState), false);
  assert.ok(notifiedCount >= 2);
  unsub();
  resetAdminSessionStoreForTests();
});

test("Dual-Session Isolation (Bug 2.2): Navbar hides admin entry for regular users & admin cookie is rejected on regular user endpoints", async () => {
  const { store } = await setupAdminFixture();

  const validAdmin = {
    adminAccountId: "adm-1",
    uid: "admin:csadmin",
    username: "csadmin",
    nickname: "管理员",
    role: "admin" as const,
    lastLoginAt: null,
  };
  const authedAdminState = {
    status: "authenticated" as const,
    authenticated: true,
    adminSession: validAdmin,
    loading: false,
  };
  const unauthedAdminState = {
    status: "unauthenticated" as const,
    authenticated: false,
    adminSession: null,
    loading: false,
  };

  // 1. shouldShowNavbarAdminEntry across all 5 states
  assert.equal(shouldShowNavbarAdminEntry({ authLoading: false, isAuthenticated: false, adminState: unauthedAdminState }), false);
  assert.equal(shouldShowNavbarAdminEntry({ authLoading: false, isAuthenticated: true, adminState: unauthedAdminState }), false);
  assert.equal(shouldShowNavbarAdminEntry({ authLoading: false, isAuthenticated: true, adminState: authedAdminState }), false);
  assert.equal(shouldShowNavbarAdminEntry({ authLoading: true, isAuthenticated: false, adminState: authedAdminState }), false);
  assert.equal(shouldShowNavbarAdminEntry({ authLoading: false, isAuthenticated: false, adminState: authedAdminState }), true);

  // 2. Seed a published post & a pending post by regular user-regular-1, plus another user's pending post
  currentCloudBaseActor = { uid: "user-regular-1", email: "regular@example.com" };
  const pubRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "公开帖子",
      content: "公开帖子内容",
      userConfirmed: true,
      idempotencyKey: "dual-iso-pub-1",
    }),
  );
  const pubId = (await pubRes.json()).id as string;

  const pendRes = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "他人待审帖子",
      content: "待审核隐私内容",
      userConfirmed: true,
      idempotencyKey: "dual-iso-pend-2",
    }),
  );
  const pendId = (await pendRes.json()).id as string;

  // Approve pubId
  currentCloudBaseActor = null;
  const loginRes = await adminLoginRoute.POST(
    jsonReq("http://localhost/api/admin/auth/login", "POST", {
      username: "csadmin",
      password: "AdminPass123",
    }),
  );
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);
  assert.ok(currentAdminCookie);
  await modReviewRoute.POST(
    jsonReq(`http://localhost/api/community/moderation/posts/${pubId}/review`, "POST", {
      decision: "approve",
      reason: "通过",
    }),
    { params: { id: pubId } },
  );

  // Regular user B creates a comment on pubId
  currentAdminCookie = null;
  await store.upsertUser("user-regular-2", { email: "u2@example.com", nickname: "用户B", role: "user", onboardingCompleted: true });
  currentCloudBaseActor = { uid: "user-regular-2", email: "u2@example.com" };
  const commentRes = await postCommentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${pubId}/comments`, "POST", { content: "测试评论" }),
    { params: { id: pubId } },
  );
  assert.equal(commentRes.status, 201);
  const commentId = (await commentRes.json()).id as string;

  // 3. Admin-only session (NO CloudBase regular user) MUST be rejected with 401 USER_SESSION_REQUIRED on regular user endpoints
  currentCloudBaseActor = null;
  currentAdminCookie = extractSetCookieValue(loginRes, ADMIN_SESSION_COOKIE_NAME);

  const adminPostAttempt = await postsRoute.POST(
    jsonReq("http://localhost/api/community/posts", "POST", {
      title: "管理员越权发帖",
      content: "不应允许",
      userConfirmed: true,
    }),
  );
  assert.equal(adminPostAttempt.status, 401);
  assert.equal((await adminPostAttempt.json()).error, "USER_SESSION_REQUIRED");

  const adminLikeAttempt = await postLikeRoute.PUT(
    jsonReq(`http://localhost/api/community/posts/${pubId}/like`, "PUT", {}),
    { params: { id: pubId } },
  );
  assert.equal(adminLikeAttempt.status, 401);
  assert.equal((await adminLikeAttempt.json()).error, "USER_SESSION_REQUIRED");

  const adminFavAttempt = await postFavoriteRoute.PUT(
    jsonReq(`http://localhost/api/community/posts/${pubId}/favorite`, "PUT", {}),
    { params: { id: pubId } },
  );
  assert.equal(adminFavAttempt.status, 401);
  assert.equal((await adminFavAttempt.json()).error, "USER_SESSION_REQUIRED");

  const adminCommentAttempt = await postCommentsRoute.POST(
    jsonReq(`http://localhost/api/community/posts/${pubId}/comments`, "POST", { content: "管理员评论" }),
    { params: { id: pubId } },
  );
  assert.equal(adminCommentAttempt.status, 401);
  assert.equal((await adminCommentAttempt.json()).error, "USER_SESSION_REQUIRED");

  const adminMyPostsAttempt = await myPostsRoute.GET();
  assert.equal(adminMyPostsAttempt.status, 401);
  assert.equal((await adminMyPostsAttempt.json()).error, "USER_SESSION_REQUIRED");

  // 4. Admin cookie STILL works for moderation queue & comment governance deletion
  assert.equal((await modQueueRoute.GET()).status, 200);
  const modDeleteComment = await postCommentDeleteRoute.DELETE(
    new Request(`http://localhost/api/community/posts/${pubId}/comments/${commentId}`, { method: "DELETE" }),
    { params: { id: pubId, commentId } },
  );
  assert.equal(modDeleteComment.status, 200);

  // 5. Dual-session: user-regular-2 (non-author) WITHOUT X-Admin-Context cannot view user-regular-1's pending post
  currentCloudBaseActor = { uid: "user-regular-2", email: "u2@example.com" };
  const dualRegularDetail = await postDetailRoute.GET(
    new Request(`http://localhost/api/community/posts/${pendId}`),
    { params: { id: pendId } },
  );
  assert.equal(dualRegularDetail.status, 404);
});
