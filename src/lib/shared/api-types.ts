export const API_ERRORS = {
  AUTH_REQUIRED: { status: 401, message: "请先登录", retryable: false },
  FORBIDDEN: { status: 403, message: "无权执行此操作", retryable: false },
  NOT_FOUND: { status: 404, message: "资源不存在", retryable: false },
  VALIDATION_ERROR: { status: 400, message: "请求参数无效", retryable: false },
  CONFLICT: { status: 409, message: "资源版本或操作状态冲突", retryable: false },
  RESOURCE_UNAVAILABLE: { status: 410, message: "资源已失效或删除", retryable: false },
  RATE_LIMITED: { status: 429, message: "请求过于频繁，请稍后重试", retryable: true },
  UPSTREAM_TIMEOUT: { status: 504, message: "上游服务响应超时，请先查询操作结果", retryable: false },
  UPSTREAM_ERROR: { status: 502, message: "上游服务暂时异常", retryable: false },
  INTERNAL_ERROR: { status: 500, message: "服务暂时异常", retryable: false },
} as const;
export type ApiErrorCode = keyof typeof API_ERRORS;
export interface ApiMeta { requestId: string; apiVersion: "1.0" }
export interface ApiSuccess<T> { success: true; data: T; meta: ApiMeta }
export interface ApiFailure {
  success: false;
  error: { code: ApiErrorCode; message: string; retryable: boolean };
  meta: ApiMeta;
}
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

/** 仅公开固定安全消息，不把供应商响应、SQL详情或异常原文返回前端。 */
export class ApiError extends Error {
  constructor(public readonly code: ApiErrorCode) {
    super(API_ERRORS[code].message);
    this.name = "ApiError";
  }
}
