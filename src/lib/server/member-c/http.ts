import { NextResponse } from "next/server";
import { errorResponsePayload, MemberCError } from "./errors";

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new MemberCError(400, "INVALID_JSON", "请求体必须是合法的 JSON 格式。");
  }
}

export function handleMemberCApiError(scope: string, error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "digest" in error &&
    (error as { digest?: unknown }).digest === "DYNAMIC_SERVER_USAGE"
  ) {
    throw error;
  }
  const { status, body } = errorResponsePayload(error);
  if (status >= 500) {
    console.error(`[${scope}] failed`, {
      code: body.error,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return NextResponse.json(body, { status });
}
