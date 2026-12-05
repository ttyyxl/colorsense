import crypto from "node:crypto";
import type { UserRole } from "@/lib/member-c/types";

export const ADMIN_SESSION_COOKIE_NAME = "cs_admin_session";
export const ADMIN_MAX_FAILED_ATTEMPTS = 5;
export const ADMIN_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 分钟

const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LEN = 32;

interface Argon2SyncOptions {
  message: string | Buffer;
  nonce: Buffer;
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
}

function runArgon2idSync(options: Argon2SyncOptions): Buffer {
  const fn = (crypto as unknown as {
    argon2Sync?: (algorithm: "argon2id", opts: Argon2SyncOptions) => Buffer;
  }).argon2Sync;
  if (typeof fn !== "function") {
    throw new Error("当前 Node.js 运行时不支持原生 argon2Sync，请升级至 Node.js 24+。");
  }
  return fn("argon2id", options);
}

export interface AdminSessionTokenPayload {
  sub: string; // admin_account_id
  uid: string; // cs_users.user_id
  username: string;
  role: Extract<UserRole, "admin" | "moderator">;
  tv: number; // token_version
  iat: number; // epoch seconds
  exp: number; // epoch seconds
}

function b64UrlEncode(buf: Buffer): string {
  return buf.toString("base64url");
}

function b64UrlDecode(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

function getSessionTtlSeconds(): number {
  const hoursRaw = Number(process.env.ADMIN_SESSION_TTL_HOURS ?? "8");
  const hours = Number.isFinite(hoursRaw) && hoursRaw >= 1 && hoursRaw <= 168 ? hoursRaw : 8;
  return Math.floor(hours * 3600);
}

function getSessionSecret(): Buffer {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) {
    return crypto.createHash("sha256").update(`explicit:${explicit}`).digest();
  }
  const cbKey = process.env.CLOUDBASE_APIKEY?.trim();
  if (cbKey) {
    return crypto.createHmac("sha256", "colorsense-admin-session-key-v1").update(cbKey).digest();
  }
  if (process.env.NODE_ENV === "test") {
    return crypto.createHash("sha256").update("colorsense-isolated-test-admin-session").digest();
  }
  throw new Error("尚未配置 ADMIN_SESSION_SECRET 或 CLOUDBASE_APIKEY，无法签发管理员会话。");
}

export function validateAdminUsername(username: string): { ok: true; normalized: string } | { ok: false; message: string } {
  const trimmed = username.trim();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(trimmed)) {
    return { ok: false, message: "用户名需为 3–32 位字母、数字或 . _ - 字符。" };
  }
  return { ok: true, normalized: trimmed.toLowerCase() };
}

export function validateAdminPasswordStrength(password: string): { ok: true } | { ok: false; message: string } {
  if (password.length < 8 || password.length > 128) {
    return { ok: false, message: "管理员密码长度需为 8–128 位。" };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, message: "管理员密码必须同时包含字母和数字。" };
  }
  return { ok: true };
}

/**
 * 使用 Node.js 原生 Argon2id（PHC 标准格式）生成不可逆密码哈希。
 */
export function hashAdminPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16);
  const tag = runArgon2idSync({
    message: plainPassword,
    nonce: salt,
    memory: ARGON2_MEMORY_KIB,
    passes: ARGON2_PASSES,
    parallelism: ARGON2_PARALLELISM,
    tagLength: ARGON2_TAG_LEN,
  });
  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString("base64")}$${tag.toString("base64")}`;
}

export function verifyAdminPassword(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash || !storedHash.startsWith("$argon2id$")) {
    return false;
  }
  const parts = storedHash.split("$");
  // ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
  if (parts.length !== 6) {
    return false;
  }
  const params = new Map<string, number>();
  for (const item of parts[3].split(",")) {
    const [k, v] = item.split("=");
    const num = Number(v);
    if (!k || !Number.isInteger(num) || num <= 0) {
      return false;
    }
    params.set(k, num);
  }
  const memory = params.get("m");
  const passes = params.get("t");
  const parallelism = params.get("p");
  if (!memory || !passes || !parallelism) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (salt.length < 8 || expected.length < 16) {
      return false;
    }
    const derived = runArgon2idSync({
      message: plainPassword,
      nonce: salt,
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signAdminSessionToken(
  claims: Omit<AdminSessionTokenPayload, "iat" | "exp">,
  nowMs = Date.now(),
): { token: string; maxAgeSeconds: number; expiresAt: string } {
  const maxAgeSeconds = getSessionTtlSeconds();
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + maxAgeSeconds;
  const payload: AdminSessionTokenPayload = { ...claims, iat, exp };

  const headerPart = b64UrlEncode(Buffer.from(JSON.stringify({ alg: "HS256", typ: "CSADM" })));
  const payloadPart = b64UrlEncode(Buffer.from(JSON.stringify(payload)));
  const signingInput = `${headerPart}.${payloadPart}`;
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(signingInput).digest();
  return {
    token: `${signingInput}.${b64UrlEncode(sig)}`,
    maxAgeSeconds,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAdminSessionToken(token: string, nowMs = Date.now()): AdminSessionTokenPayload | null {
  if (!token || typeof token !== "string") {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) {
    return null;
  }

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(`${headerPart}.${payloadPart}`)
      .digest();
    const actualSig = b64UrlDecode(sigPart);
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }

    const payload = JSON.parse(b64UrlDecode(payloadPart).toString("utf8")) as Partial<AdminSessionTokenPayload>;
    if (
      !payload.sub ||
      !payload.uid ||
      !payload.username ||
      (payload.role !== "admin" && payload.role !== "moderator") ||
      typeof payload.tv !== "number" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (payload.exp <= nowSec) {
      return null;
    }

    return payload as AdminSessionTokenPayload;
  } catch {
    return null;
  }
}

export function buildAdminCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: maxAgeSeconds,
    ...(maxAgeSeconds <= 0 ? { expires: new Date(0) } : {}),
  };
}
