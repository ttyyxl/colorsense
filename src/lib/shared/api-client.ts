import { z } from "zod";
import { API_ERRORS, ApiError } from "./api-types";

/** 与原apiFetch配合使用；不修改旧apiJson，也不负责获取/复制Token。 */
export async function readSharedApiResponse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const envelope = z.discriminatedUnion("success", [
    z.object({ success: z.literal(true), data: schema }),
    z.object({ success: z.literal(false), error: z.object({ code: z.string() }) }),
  ]);
  const payload = envelope.safeParse(await response.json().catch(() => null));
  if (!payload.success) throw new ApiError("UPSTREAM_ERROR");
  if (!payload.data.success) {
    const code = payload.data.error.code;
    throw new ApiError(Object.hasOwn(API_ERRORS, code) ? code as keyof typeof API_ERRORS : "UPSTREAM_ERROR");
  }
  if (!response.ok) throw new ApiError("UPSTREAM_ERROR");
  return payload.data.data;
}
