import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import * as nextEnv from "@next/env";
import {
  hashAdminPassword,
  validateAdminPasswordStrength,
  validateAdminUsername,
} from "../src/lib/server/member-c/admin-crypto";

const loadEnvConfig =
  nextEnv.loadEnvConfig ??
  (nextEnv as unknown as { default?: { loadEnvConfig?: typeof nextEnv.loadEnvConfig } }).default?.loadEnvConfig;

function loadProjectEnv() {
  if (typeof loadEnvConfig !== "function") {
    throw new Error("无法加载 @next/env 的 loadEnvConfig。");
  }
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  loadEnvConfig(projectRoot, process.env.NODE_ENV !== "production", {
    info: () => {},
    error: (...args: unknown[]) => console.error(...args),
  });
}

function parseArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args.set(key, true);
    } else {
      args.set(key, next);
      i += 1;
    }
  }
  return args;
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function promptPassword(label: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(`${label}: `);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function main() {
  loadProjectEnv();

  const args = parseArgs(process.argv.slice(2));
  const rawUsername = String(args.get("username") ?? "");
  const rawRole = String(args.get("role") ?? "admin").trim().toLowerCase();
  const nicknameArg = typeof args.get("nickname") === "string" ? String(args.get("nickname")).trim() : "";
  const passwordEnv = typeof args.get("password-env") === "string" ? String(args.get("password-env")).trim() : "";
  const sqlOnly = args.get("sql-only") === true;
  const resetPassword = args.get("reset-password") === true;
  const disableFlag = args.get("disable") === true;
  const enableFlag = args.get("enable") === true;

  const usernameCheck = validateAdminUsername(rawUsername);
  if (!usernameCheck.ok) {
    console.error(`[admin:create] 用户名不合法：${usernameCheck.message}`);
    console.error("用法示例: npm run admin:create -- --username csadmin --role admin --password-env ADMIN_INIT_PASSWORD");
    process.exit(1);
  }
  const username = usernameCheck.normalized;

  if (rawRole !== "admin" && rawRole !== "moderator") {
    console.error("[admin:create] --role 仅允许 admin 或 moderator。");
    process.exit(1);
  }
  const role = rawRole as "admin" | "moderator";
  const userId = `admin:${username}`;
  const nickname = nicknameArg || (role === "admin" ? `管理员(${username})` : `审核员(${username})`);

  let password = passwordEnv ? (process.env[passwordEnv] ?? "") : "";
  if (!disableFlag && !enableFlag && !password) {
    password = await promptPassword(`请输入 ${username} 的初始/新密码（至少 8 位且包含字母和数字）`);
  }

  if (!disableFlag && !enableFlag) {
    const strength = validateAdminPasswordStrength(password);
    if (!strength.ok) {
      console.error(`[admin:create] 密码强度不满足要求：${strength.message}`);
      process.exit(1);
    }
  }

  const passwordHash = !disableFlag && !enableFlag ? hashAdminPassword(password) : "";

  if (sqlOnly) {
    console.log("-- 将以下 SQL 粘贴到 CloudBase 控制台 -> 数据库 -> SQL 编辑器执行：");
    console.log(`insert into cs_users (user_id, email, nickname, role, onboarding_completed, persona_skipped)`);
    console.log(
      `values (${sqlLiteral(userId)}, '', ${sqlLiteral(nickname)}, ${sqlLiteral(role)}, true, true)`,
    );
    console.log(`on conflict (user_id) do update set nickname = excluded.nickname, role = excluded.role, updated_at = now();`);
    console.log("");
    console.log(
      `insert into cs_admin_accounts (username, password_hash, user_id, is_active, created_by)`,
    );
    console.log(
      `values (${sqlLiteral(username)}, ${sqlLiteral(passwordHash)}, ${sqlLiteral(userId)}, true, 'cli-sql-only')`,
    );
    console.log(
      `on conflict (user_id) do update set password_hash = excluded.password_hash, is_active = true, token_version = cs_admin_accounts.token_version + 1, updated_at = now();`,
    );
    return;
  }

  const { PgMemberCStore } = await import("../src/lib/server/member-c/pg-store");
  const store = new PgMemberCStore();

  if (disableFlag || enableFlag) {
    const existing = await store.getAdminAccountByUsername(username);
    if (!existing) {
      console.error(`[admin:create] 未找到管理员账号：${username}`);
      process.exit(1);
    }
    const nextActive = enableFlag ? true : false;
    await store.updateAdminAccount(existing.id, {
      isActive: nextActive,
      tokenVersion: nextActive ? existing.tokenVersion : existing.tokenVersion + 1,
      ...(nextActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
    });
    console.log(`[admin:create] 账号 ${username} 已${nextActive ? "启用" : "禁用"}。`);
    return;
  }

  const existingAdmin = await store.getAdminAccountByUsername(username);
  if (existingAdmin && !resetPassword) {
    console.error(`[admin:create] 管理员账号 ${username} 已存在；如需重置密码请追加 --reset-password。`);
    process.exit(1);
  }

  await store.upsertUser(userId, {
    email: "",
    nickname,
    role,
    onboardingCompleted: true,
    personaSkipped: true,
  });

  if (existingAdmin) {
    await store.updateAdminAccount(existingAdmin.id, {
      passwordHash,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: existingAdmin.tokenVersion + 1,
      passwordChangedAt: new Date().toISOString(),
    });
    console.log(`[admin:create] 已重置管理员账号密码并同步角色：username=${username}, role=${role}, userId=${userId}`);
  } else {
    const created = await store.createAdminAccount({
      username,
      passwordHash,
      userId,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 1,
      lastLoginAt: null,
      passwordChangedAt: new Date().toISOString(),
      createdBy: "cli-script",
    });
    console.log(`[admin:create] 管理员账号创建成功：id=${created.id}, username=${created.username}, role=${role}, userId=${created.userId}`);
  }
}

main().catch((err) => {
  console.error("[admin:create] 执行失败：", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
