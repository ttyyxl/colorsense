import { AdminService } from "./admin-service";
import {
  getOptionalRegularUser,
  getOptionalUser,
  requireAdminSession,
  requireModeratorActor,
  requireUser,
  requireUserOrModerator,
  verifyAdminCookieSession,
  type ResolvedActor,
} from "./auth";
import { PgMemberCStore } from "./pg-store";
import { MemberCService } from "./service";
import type { MemberCStore } from "./store";

let activeStore: MemberCStore = new PgMemberCStore();
let activeService = new MemberCService(activeStore);
let activeAdminService = new AdminService(activeStore);

/** 仅限自动化测试（NODE_ENV === "test"）切换隔离内存存储。 */
export function setTestMemberCStore(store: MemberCStore | null): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setTestMemberCStore is only allowed in NODE_ENV=test");
  }
  activeStore = store ?? new PgMemberCStore();
  activeService = new MemberCService(activeStore);
  activeAdminService = new AdminService(activeStore);
}

export function getMemberCStore(): MemberCStore {
  return activeStore;
}

export function getMemberCService(): MemberCService {
  return activeService;
}

export function getAdminService(): AdminService {
  return activeAdminService;
}

export async function getOptionalMemberCUser(): Promise<ResolvedActor | null> {
  return getOptionalUser(activeStore);
}

export async function getOptionalMemberCRegularUser(): Promise<ResolvedActor | null> {
  return getOptionalRegularUser(activeStore);
}

export async function requireMemberCUser(): Promise<ResolvedActor> {
  return requireUser(activeStore);
}

export async function requireMemberCModerator(): Promise<ResolvedActor> {
  return requireModeratorActor(activeStore);
}

export async function requireMemberCUserOrModerator(): Promise<ResolvedActor> {
  return requireUserOrModerator(activeStore);
}

export async function requireMemberCAdmin(): Promise<ResolvedActor> {
  return requireAdminSession(activeStore);
}

export async function getOptionalMemberCAdmin(): Promise<ResolvedActor | null> {
  return verifyAdminCookieSession(activeStore);
}
