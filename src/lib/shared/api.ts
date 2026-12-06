import { z } from "zod";
import { API_ERRORS, ApiError, type ApiFailure, type ApiSuccess } from "./api-types";
import { createLogger, createRequestId, normalizeRequestId } from "./logger";

export { ApiError } from "./api-types";
export type { ApiResult, ApiSuccess, ApiFailure, ApiErrorCode } from "./api-types";

export function apiSuccess<T>(
  data: T,
  options: { requestId?: string; status?: 200 | 201 | 202 } = {},
): Response {
  const requestId = normalizeRequestId(options.requestId);
  const body: ApiSuccess<T> = { success: true, data, meta: { requestId, apiVersion: "1.0" } };
  return Response.json(body, {
    status: options.status ?? 200,
    headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" },
  });
}

export function apiFailure(error: unknown, options: { requestId?: string } = {}): Response {
  const code = error instanceof ApiError ? error.code : "INTERNAL_ERROR";
  const definition = API_ERRORS[code];
  const requestId = normalizeRequestId(options.requestId);
  const body: ApiFailure = {
    success: false,
    error: { code, message: definition.message, retryable: definition.retryable },
    meta: { requestId, apiVersion: "1.0" },
  };
  return Response.json(body, {
    status: definition.status,
    headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" },
  });
}

export async function parseJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new ApiError("VALIDATION_ERROR");
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError("VALIDATION_ERROR");
  return result.data;
}

/** 显式标记上游调用边界；不自动重试有副作用的操作。 */
export async function callUpstream<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const timeout = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    throw new ApiError(timeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR");
  }
}

/** 可选的最小异常边界：由现有Route Handler显式调用，不自动接管路由。 */
export async function runApi(
  handler: (context: { requestId: string }) => Promise<Response>,
): Promise<Response> {
  const requestId = createRequestId();
  const started = Date.now();
  let response: Response;
  try {
    response = await handler({ requestId });
  } catch (error) {
    response = apiFailure(error, { requestId });
  }
  createLogger()(response.status >= 500 ? "error" : "info", "api.completed", {
    requestId, module: "shared", httpStatus: response.status, durationMs: Date.now() - started,
  });
  return response;
}
