import { API_ERRORS, ApiError } from "@/lib/shared/api-types";

export class MemberCError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "MemberCError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isMemberCError(error: unknown): error is MemberCError {
  return error instanceof MemberCError;
}

export function errorResponsePayload(error: unknown): {
  status: number;
  body: { success: false; error: string; message: string; details?: Record<string, unknown> };
} {
  if (isMemberCError(error)) {
    return {
      status: error.status,
      body: {
        success: false,
        error: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  if (error instanceof ApiError) {
    const def = API_ERRORS[error.code] ?? API_ERRORS.INTERNAL_ERROR;
    return {
      status: def.status,
      body: {
        success: false,
        error: error.code,
        message: def.message,
      },
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("SCHEMA_MIGRATION_REQUIRED")) {
    return {
      status: 503,
      body: {
        success: false,
        error: "SCHEMA_MIGRATION_REQUIRED",
        message: "数据库尚未执行成员 C 增量迁移脚本（db/migrations/20261203_member_c_up.sql、20261205_member_c_admin_auth_up.sql 与 20261206_member_c_c10_up.sql），请先在 CloudBase SQL 编辑器执行迁移。",
      },
    };
  }
  return {
    status: 500,
    body: {
      success: false,
      error: "INTERNAL_ERROR",
      message: "服务端处理失败，请稍后重试。",
    },
  };
}
