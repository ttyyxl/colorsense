import { cookies, headers } from "next/headers";
import { verifyAuth, type AuthenticatedUser } from "@/lib/auth-server";
import type { UserRole } from "@/lib/member-c/types";
import { ADMIN_SESSION_COOKIE_NAME, verifyAdminSessionToken } from "./admin-crypto";
import { MemberCError } from "./errors";
import type { MemberCStore } from "./store";

export interface ResolvedActor extends AuthenticatedUser {
  role: UserRole;
  legacyRole: string | null;
  authSource: "cloudbase" | "admin_session" | "test";
  adminAccountId?: string;
  adminUsername?: string;
}

type TestAuthResolver = () => Promise<AuthenticatedUser | null>;
type TestAdminCookieResolver = () => Promise<string | null>;

let testAuthResolver: TestAuthResolver | null = null;
let testAdminCookieResolver: TestAdminCookieResolver | null = null;

/** 仅限自动化测试（NODE_ENV === "test"）注入鉴权替身；生产与本地 dev 忽略。 */
export function setTestAuthResolver(resolver: TestAuthResolver | null): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setTestAuthResolver is only allowed in NODE_ENV=test");
  }
  testAuthResolver = resolver;
}

/** 仅限自动化测试（NODE_ENV === "test"）注入管理员 Cookie 替身。 */
export function setTestAdminCookieResolver(resolver: TestAdminCookieResolver | null): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setTestAdminCookieResolver is only allowed in NODE_ENV=test");
  }
  testAdminCookieResolver = resolver;
}

function parseAllowlist(raw: string | undefined): Set<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function resolveEffectiveRole(
  uid: string,
  email: string | null,
  storedRole: UserRole | undefined,
): UserRole {
  const modUids = parseAllowlist(process.env.MEMBER_C_MODERATOR_UIDS);
  const modEmails = parseAllowlist(process.env.MEMBER_C_MODERATOR_EMAILS);

  if (modUids.has(uid.toLowerCase()) || (email && modEmails.has(email.toLowerCase()))) {
    return storedRole === "admin" ? "admin" : "moderator";
  }
  if (storedRole === "admin" || storedRole === "moderator") {
    return storedRole;
  }
  return "user";
}

function readAdminCookieToken(): string | null {
  try {
    return cookies().get(ADMIN_SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

function isAdminContextHeader(): boolean {
  try {
    return headers().get("x-admin-context") === "1";
  } catch {
    return false;
  }
}

export async function verifyAdminCookieSession(store: MemberCStore): Promise<ResolvedActor | null> {
  const rawToken = testAdminCookieResolver ? await testAdminCookieResolver() : readAdminCookieToken();
  if (!rawToken) {
    return null;
  }

  const claims = verifyAdminSessionToken(rawToken);
  if (!claims) {
    return null;
  }

  const adminAcc = await store.getAdminAccountById(claims.sub).catch(() => null);
  if (!adminAcc || !adminAcc.isActive || adminAcc.tokenVersion !== claims.tv) {
    return null;
  }

  const userAcc = await store.getUser(adminAcc.userId).catch(() => null);
  if (!userAcc || (userAcc.role !== "admin" && userAcc.role !== "moderator")) {
    return null;
  }

  return {
    uid: userAcc.userId,
    email: userAcc.email || null,
    email_verified: true,
    role: userAcc.role,
    legacyRole: userAcc.legacyRole,
    authSource: "admin_session",
    adminAccountId: adminAcc.id,
    adminUsername: adminAcc.username,
  };
}

export async function getOptionalRegularUser(store: MemberCStore): Promise<ResolvedActor | null> {
  const baseUser = testAuthResolver ? await testAuthResolver() : await verifyAuth();
  if (!baseUser) {
    return null;
  }

  let account = null;
  try {
    account = await store.getUser(baseUser.uid);
  } catch {
    account = null;
  }

  return {
    ...baseUser,
    role: resolveEffectiveRole(baseUser.uid, baseUser.email ?? account?.email ?? null, account?.role),
    legacyRole: account?.legacyRole ?? null,
    authSource: testAuthResolver ? "test" : "cloudbase",
  };
}

export async function getOptionalUser(store: MemberCStore): Promise<ResolvedActor | null> {
  if (isAdminContextHeader()) {
    return verifyAdminCookieSession(store);
  }

  const regular = await getOptionalRegularUser(store);
  if (regular) {
    return regular;
  }

  return verifyAdminCookieSession(store);
}

export async function requireUser(store: MemberCStore): Promise<ResolvedActor> {
  const actor = await getOptionalRegularUser(store);
  if (!actor) {
    const adminActor = await verifyAdminCookieSession(store);
    if (adminActor) {
      throw new MemberCError(
        401,
        "USER_SESSION_REQUIRED",
        "请先使用普通用户账号登录后再执行此操作（管理员会话不可用于普通社区互动）。",
      );
    }
    throw new MemberCError(401, "UNAUTHORIZED", "请先登录后再执行此操作。");
  }
  return actor;
}

export async function requireModeratorActor(store: MemberCStore): Promise<ResolvedActor> {
  const actor = isAdminContextHeader()
    ? await verifyAdminCookieSession(store)
    : (await getOptionalRegularUser(store)) ?? (await verifyAdminCookieSession(store));
  if (!actor) {
    throw new MemberCError(401, "UNAUTHORIZED", "请先登录后再执行此操作。");
  }
  requireModerator(actor);
  return actor;
}

export async function requireUserOrModerator(store: MemberCStore): Promise<ResolvedActor> {
  const actor = isAdminContextHeader()
    ? await verifyAdminCookieSession(store)
    : (await getOptionalRegularUser(store)) ?? (await verifyAdminCookieSession(store));
  if (!actor) {
    throw new MemberCError(401, "UNAUTHORIZED", "请先登录后再执行此操作。");
  }
  return actor;
}

export async function requireAdminSession(store: MemberCStore): Promise<ResolvedActor> {
  const adminActor = await verifyAdminCookieSession(store);
  if (!adminActor) {
    // 若普通用户带着 CloudBase token 直接请求管理员接口，明确拒绝
    const regularUser = testAuthResolver ? await testAuthResolver() : await verifyAuth();
    if (regularUser) {
      throw new MemberCError(403, "ADMIN_SESSION_REQUIRED", "普通用户无权访问管理员接口，请使用管理员账号登录。");
    }
    throw new MemberCError(401, "ADMIN_UNAUTHORIZED", "管理员会话已失效或未登录，请重新登录。");
  }
  return adminActor;
}

export function requireOwner(ownerUid: string, actor: ResolvedActor, resourceLabel = "资源"): void {
  if (actor.uid !== ownerUid) {
    throw new MemberCError(403, "FORBIDDEN", `无权访问或修改他人的${resourceLabel}。`);
  }
}

export function requireModerator(actor: ResolvedActor): void {
  if (actor.role !== "moderator" && actor.role !== "admin") {
    throw new MemberCError(403, "MODERATOR_REQUIRED", "仅独立管理员或审核员账号可执行内容审核或治理操作。");
  }
}

export function requireAdminRole(actor: ResolvedActor): void {
  if (actor.role !== "admin") {
    throw new MemberCError(403, "ADMIN_ROLE_REQUIRED", "仅管理员（admin）角色可执行该系统管理操作。");
  }
}
