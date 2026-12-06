import { z } from "zod";
import type { AdminAccountPublicDTO, AdminSessionDTO, UserRole } from "@/lib/member-c/types";
import {
  ADMIN_LOCK_DURATION_MS,
  ADMIN_MAX_FAILED_ATTEMPTS,
  hashAdminPassword,
  signAdminSessionToken,
  validateAdminPasswordStrength,
  validateAdminUsername,
  verifyAdminPassword,
} from "./admin-crypto";
import { requireAdminRole, type ResolvedActor } from "./auth";
import { MemberCError } from "./errors";
import type { MemberCStore } from "./store";

const adminLoginSchema = z.object({
  username: z.string().trim().min(1, "请输入管理员用户名").max(32),
  password: z.string().min(1, "请输入密码").max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "请输入当前密码").max(128),
  newPassword: z.string().min(8, "新密码至少需要 8 位").max(128),
});

const toggleAccountSchema = z.object({
  isActive: z.boolean(),
});

export class AdminService {
  constructor(private readonly store: MemberCStore) {}

  async login(rawBody: unknown, nowMs = Date.now()): Promise<{
    admin: AdminSessionDTO;
    token: string;
    maxAgeSeconds: number;
  }> {
    const parsed = adminLoginSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "登录参数格式无效。");
    }

    const usernameCheck = validateAdminUsername(parsed.data.username);
    if (!usernameCheck.ok) {
      throw new MemberCError(401, "INVALID_CREDENTIALS", "用户名或密码错误。");
    }

    const account = await this.store.getAdminAccountByUsername(usernameCheck.normalized);
    if (!account) {
      throw new MemberCError(401, "INVALID_CREDENTIALS", "用户名或密码错误。");
    }

    if (!account.isActive) {
      throw new MemberCError(403, "ACCOUNT_DISABLED", "该管理员账号已被禁用，请联系系统管理员。");
    }

    if (account.lockedUntil) {
      const lockedMs = new Date(account.lockedUntil).getTime();
      if (Number.isFinite(lockedMs) && lockedMs > nowMs) {
        const remainMin = Math.max(1, Math.ceil((lockedMs - nowMs) / 60000));
        throw new MemberCError(
          429,
          "ACCOUNT_LOCKED",
          `连续登录失败次数过多，账号已临时锁定，请约 ${remainMin} 分钟后再试。`,
        );
      }
    }

    const valid = verifyAdminPassword(parsed.data.password, account.passwordHash);
    if (!valid) {
      const nextFails = account.failedLoginAttempts + 1;
      const shouldLock = nextFails >= ADMIN_MAX_FAILED_ATTEMPTS;
      await this.store.updateAdminAccount(account.id, {
        failedLoginAttempts: nextFails,
        lockedUntil: shouldLock ? new Date(nowMs + ADMIN_LOCK_DURATION_MS).toISOString() : null,
      });

      if (shouldLock) {
        throw new MemberCError(
          429,
          "ACCOUNT_LOCKED",
          "连续登录失败已达 5 次，账号已锁定 15 分钟。",
        );
      }
      throw new MemberCError(401, "INVALID_CREDENTIALS", "用户名或密码错误。");
    }

    const userRow = await this.store.getUser(account.userId);
    if (!userRow || (userRow.role !== "admin" && userRow.role !== "moderator")) {
      throw new MemberCError(403, "ADMIN_ROLE_REVOKED", "该账号未具备管理员或审核员权限，禁止登录后台。");
    }

    const nowIso = new Date(nowMs).toISOString();
    const updated = await this.store.updateAdminAccount(account.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: nowIso,
    });

    const role = userRow.role as Extract<UserRole, "admin" | "moderator">;
    const { token, maxAgeSeconds } = signAdminSessionToken(
      {
        sub: account.id,
        uid: userRow.userId,
        username: account.username,
        role,
        tv: updated?.tokenVersion ?? account.tokenVersion,
      },
      nowMs,
    );

    return {
      admin: {
        adminAccountId: account.id,
        uid: userRow.userId,
        username: account.username,
        nickname: userRow.nickname || account.username,
        role,
        lastLoginAt: updated?.lastLoginAt ?? nowIso,
      },
      token,
      maxAgeSeconds,
    };
  }

  async getSessionInfo(actor: ResolvedActor): Promise<AdminSessionDTO> {
    if (!actor.adminAccountId) {
      throw new MemberCError(401, "ADMIN_UNAUTHORIZED", "无效的管理员会话。");
    }
    const [account, userRow] = await Promise.all([
      this.store.getAdminAccountById(actor.adminAccountId),
      this.store.getUser(actor.uid),
    ]);
    if (!account || !account.isActive || !userRow || (userRow.role !== "admin" && userRow.role !== "moderator")) {
      throw new MemberCError(401, "ADMIN_UNAUTHORIZED", "管理员账号已被禁用或权限已变更。");
    }

    return {
      adminAccountId: account.id,
      uid: userRow.userId,
      username: account.username,
      nickname: userRow.nickname || account.username,
      role: userRow.role,
      lastLoginAt: account.lastLoginAt,
    };
  }

  async logout(actor: ResolvedActor): Promise<void> {
    if (!actor.adminAccountId) {
      return;
    }
    const account = await this.store.getAdminAccountById(actor.adminAccountId);
    if (account) {
      await this.store.updateAdminAccount(account.id, {
        tokenVersion: account.tokenVersion + 1,
      });
    }
  }

  async changePassword(actor: ResolvedActor, rawBody: unknown): Promise<{
    token: string;
    maxAgeSeconds: number;
  }> {
    if (!actor.adminAccountId) {
      throw new MemberCError(401, "ADMIN_UNAUTHORIZED", "无效的管理员会话。");
    }
    const parsed = changePasswordSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "密码参数无效。");
    }

    const strength = validateAdminPasswordStrength(parsed.data.newPassword);
    if (!strength.ok) {
      throw new MemberCError(400, "WEAK_PASSWORD", strength.message);
    }
    if (parsed.data.currentPassword === parsed.data.newPassword) {
      throw new MemberCError(400, "PASSWORD_UNCHANGED", "新密码不能与当前密码相同。");
    }

    const account = await this.store.getAdminAccountById(actor.adminAccountId);
    if (!account || !account.isActive) {
      throw new MemberCError(401, "ADMIN_UNAUTHORIZED", "管理员账号不存在或已禁用。");
    }

    if (!verifyAdminPassword(parsed.data.currentPassword, account.passwordHash)) {
      throw new MemberCError(400, "INVALID_CURRENT_PASSWORD", "当前密码不正确。");
    }

    const nowIso = new Date().toISOString();
    const nextHash = hashAdminPassword(parsed.data.newPassword);
    const nextTv = account.tokenVersion + 1;
    await this.store.updateAdminAccount(account.id, {
      passwordHash: nextHash,
      tokenVersion: nextTv,
      passwordChangedAt: nowIso,
    });

    const userRow = await this.store.getUser(account.userId);
    const role = (userRow?.role === "admin" ? "admin" : "moderator") as Extract<UserRole, "admin" | "moderator">;
    const signed = signAdminSessionToken({
      sub: account.id,
      uid: account.userId,
      username: account.username,
      role,
      tv: nextTv,
    });

    return { token: signed.token, maxAgeSeconds: signed.maxAgeSeconds };
  }

  async listAccounts(actor: ResolvedActor): Promise<AdminAccountPublicDTO[]> {
    requireAdminRole(actor);
    const accounts = await this.store.listAdminAccounts();
    const usersMap = await this.store.getUsersByIds(accounts.map((a) => a.userId));

    return accounts.map((acc) => {
      const user = usersMap.get(acc.userId);
      const role = user?.role === "admin" ? "admin" : "moderator";
      return {
        id: acc.id,
        username: acc.username,
        userId: acc.userId,
        nickname: user?.nickname || acc.username,
        role,
        isActive: acc.isActive,
        failedLoginAttempts: acc.failedLoginAttempts,
        lockedUntil: acc.lockedUntil,
        lastLoginAt: acc.lastLoginAt,
        passwordChangedAt: acc.passwordChangedAt,
        createdAt: acc.createdAt,
      };
    });
  }

  async setAccountActive(actor: ResolvedActor, targetAccountId: string, rawBody: unknown): Promise<AdminAccountPublicDTO> {
    requireAdminRole(actor);
    const parsed = toggleAccountSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MemberCError(400, "VALIDATION_ERROR", "缺少有效的 isActive 布尔值。");
    }

    const target = await this.store.getAdminAccountById(targetAccountId);
    if (!target) {
      throw new MemberCError(404, "ACCOUNT_NOT_FOUND", "目标管理员账号不存在。");
    }

    if (target.id === actor.adminAccountId && !parsed.data.isActive) {
      throw new MemberCError(400, "CANNOT_DISABLE_SELF", "不能禁用当前正在使用的管理员账号。");
    }

    const updated = await this.store.updateAdminAccount(target.id, {
      isActive: parsed.data.isActive,
      // 禁用时递增 token_version 立即吊销已签发会话；启用时顺带解锁失败计数
      tokenVersion: parsed.data.isActive ? target.tokenVersion : target.tokenVersion + 1,
      ...(parsed.data.isActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
    });

    const user = await this.store.getUser(target.userId);
    const role = user?.role === "admin" ? "admin" : "moderator";

    return {
      id: updated!.id,
      username: updated!.username,
      userId: updated!.userId,
      nickname: user?.nickname || updated!.username,
      role,
      isActive: updated!.isActive,
      failedLoginAttempts: updated!.failedLoginAttempts,
      lockedUntil: updated!.lockedUntil,
      lastLoginAt: updated!.lastLoginAt,
      passwordChangedAt: updated!.passwordChangedAt,
      createdAt: updated!.createdAt,
    };
  }
}
