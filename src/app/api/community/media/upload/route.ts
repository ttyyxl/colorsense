import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { errorResponsePayload, MemberCError } from "@/lib/server/member-c/errors";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import {
  getCommunityMediaStorage,
  MAX_COMMUNITY_IMAGE_BYTES,
  validateAndSanitizeImageBuffer,
} from "@/lib/server/member-c/media-storage";
import { requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function logUploadTiming(fields: {
  assetId?: string;
  authMs?: number;
  formDataMs?: number;
  sanitizeMs?: number;
  storagePutMs?: number;
  totalMs: number;
  inputBytes?: number;
  outputBytes?: number;
  width?: number;
  height?: number;
  httpStatus: number;
  errorCode?: string;
}) {
  if (process.env.D01_LOG_LEVEL === "silent") return;
  const payload: Record<string, string | number> = {
    timestamp: new Date().toISOString(),
    event: "community.media.upload",
    kind: "community_image",
    totalMs: Math.round(fields.totalMs),
    httpStatus: fields.httpStatus,
  };
  if (fields.assetId) payload.assetId = fields.assetId;
  if (typeof fields.authMs === "number") payload.authMs = Math.round(fields.authMs);
  if (typeof fields.formDataMs === "number") payload.formDataMs = Math.round(fields.formDataMs);
  if (typeof fields.sanitizeMs === "number") payload.sanitizeMs = Math.round(fields.sanitizeMs);
  if (typeof fields.storagePutMs === "number") payload.storagePutMs = Math.round(fields.storagePutMs);
  if (typeof fields.inputBytes === "number") payload.inputBytes = fields.inputBytes;
  if (typeof fields.outputBytes === "number") payload.outputBytes = fields.outputBytes;
  if (typeof fields.width === "number") payload.width = fields.width;
  if (typeof fields.height === "number") payload.height = fields.height;
  if (fields.errorCode) payload.errorCode = fields.errorCode;

  const line = JSON.stringify(payload);
  if (fields.httpStatus >= 500) {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export async function POST(request: Request) {
  const totalStarted = performance.now();
  let assetId: string | undefined;
  let authMs: number | undefined;
  let formDataMs: number | undefined;
  let sanitizeMs: number | undefined;
  let storagePutMs: number | undefined;
  let inputBytes: number | undefined;
  let outputBytes: number | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let httpStatus = 500;
  let errorCode: string | undefined;

  try {
    const authStarted = performance.now();
    const actor = await requireMemberCUser();
    authMs = performance.now() - authStarted;

    const formDataStarted = performance.now();
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      formDataMs = performance.now() - formDataStarted;
      throw new MemberCError(400, "INVALID_FORM_DATA", "请使用 multipart/form-data 上传图片文件。");
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string" || typeof fileEntry.arrayBuffer !== "function") {
      formDataMs = performance.now() - formDataStarted;
      throw new MemberCError(400, "MISSING_MEDIA_FILE", "请选择需要上传的图片文件。");
    }

    if (typeof fileEntry.size === "number" && fileEntry.size > MAX_COMMUNITY_IMAGE_BYTES) {
      inputBytes = fileEntry.size;
      formDataMs = performance.now() - formDataStarted;
      throw new MemberCError(413, "MEDIA_TOO_LARGE", "单张图片大小不能超过 8 MB。");
    }

    const rawBuffer = Buffer.from(await fileEntry.arrayBuffer());
    formDataMs = performance.now() - formDataStarted;
    inputBytes = rawBuffer.length;

    const sanitizeStarted = performance.now();
    const sanitized = await validateAndSanitizeImageBuffer(rawBuffer, fileEntry.type);
    sanitizeMs = performance.now() - sanitizeStarted;
    outputBytes = sanitized.sizeBytes;
    width = sanitized.width;
    height = sanitized.height;

    assetId = randomUUID();
    const storageStarted = performance.now();
    const meta = await getCommunityMediaStorage().putObject({
      assetId,
      ownerUid: actor.uid,
      payload: sanitized,
    });
    storagePutMs = performance.now() - storageStarted;

    httpStatus = 201;
    return NextResponse.json(
      {
        success: true,
        asset: {
          id: meta.id,
          url: `/api/community/media/${meta.id}`,
          mimeType: meta.mimeType,
          sizeBytes: meta.sizeBytes,
          width: meta.width,
          height: meta.height,
          storageMode: meta.storageMode,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    const mapped = errorResponsePayload(error);
    httpStatus = mapped.status;
    errorCode = mapped.body.error;
    return handleMemberCApiError("api/community/media/upload", error);
  } finally {
    logUploadTiming({
      assetId,
      authMs,
      formDataMs,
      sanitizeMs,
      storagePutMs,
      totalMs: performance.now() - totalStarted,
      inputBytes,
      outputBytes,
      width,
      height,
      httpStatus,
      errorCode,
    });
  }
}
