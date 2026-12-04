import { randomUUID } from "node:crypto";
import { API_ERRORS, type ApiErrorCode } from "./api-types";

export const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export function readLogLevel(value = process.env.D01_LOG_LEVEL): LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value ?? "") ? value as LogLevel : "info";
}
export type ModuleId = "A" | "B" | "C" | "D" | "shared";
export const LOG_EVENTS = [
  "api.completed", "storage.access", "storage.failure", "integration.completed", "integration.failure",
] as const;
export type LogEvent = (typeof LOG_EVENTS)[number];
const REQUEST_ID = /^req_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** 默认生成本服务追踪ID，不信任客户端任意文本/请求头。 */
export function createRequestId(): string {
  return "req_" + randomUUID();
}

export function normalizeRequestId(value?: string): string {
  return value && REQUEST_ID.test(value) ? value : createRequestId();
}

export interface LogContext {
  requestId: string;
  module: ModuleId;
  httpStatus?: number;
  durationMs?: number;
  code?: ApiErrorCode;
}

/** 与现有诊断日志相同的白名单策略；不接收message、headers或error原文。 */
export function createLogger(
  minimum: LogLevel = readLogLevel(),
  sink: (line: string) => void = (line) => console.info(line),
) {
  return (level: Exclude<LogLevel, "silent">, event: LogEvent, context: LogContext): void => {
    if (LOG_LEVELS.indexOf(level) < LOG_LEVELS.indexOf(minimum)) return;
    // 事件也使用白名单，防止把凭证或图片内容误作事件名。
    const safeEvent = (LOG_EVENTS as readonly string[]).includes(event) ? event : "log.invalid_event";
    const safe: Record<string, string | number> = {
      timestamp: new Date().toISOString(),
      level,
      event: safeEvent,
      requestId: normalizeRequestId(context.requestId),
      module: ["A", "B", "C", "D", "shared"].includes(context.module) ? context.module : "shared",
    };
    if (context.code && Object.hasOwn(API_ERRORS, context.code)) safe.code = context.code;
    if (Number.isInteger(context.httpStatus) && context.httpStatus! >= 100 && context.httpStatus! <= 599) {
      safe.httpStatus = context.httpStatus!;
    }
    if (typeof context.durationMs === "number" && Number.isFinite(context.durationMs) && context.durationMs >= 0) {
      safe.durationMs = context.durationMs;
    }
    // 只重建允许字段；即使JS调用者传入嵌套敏感对象，也不序列化它。
    sink(JSON.stringify(safe));
  };
}
