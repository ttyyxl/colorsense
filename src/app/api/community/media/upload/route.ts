import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { MemberCError } from "@/lib/server/member-c/errors";
import { handleMemberCApiError } from "@/lib/server/member-c/http";
import {
  getCommunityMediaStorage,
  MAX_COMMUNITY_IMAGE_BYTES,
  validateAndSanitizeImageBuffer,
} from "@/lib/server/member-c/media-storage";
import { requireMemberCUser } from "@/lib/server/member-c/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const actor = await requireMemberCUser();

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new MemberCError(400, "INVALID_FORM_DATA", "请使用 multipart/form-data 上传图片文件。");
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string" || typeof fileEntry.arrayBuffer !== "function") {
      throw new MemberCError(400, "MISSING_MEDIA_FILE", "请选择需要上传的图片文件。");
    }

    if (typeof fileEntry.size === "number" && fileEntry.size > MAX_COMMUNITY_IMAGE_BYTES) {
      throw new MemberCError(413, "MEDIA_TOO_LARGE", "单张图片大小不能超过 8 MB。");
    }

    const rawBuffer = Buffer.from(await fileEntry.arrayBuffer());
    const sanitized = await validateAndSanitizeImageBuffer(rawBuffer, fileEntry.type);

    const assetId = randomUUID();
    const meta = await getCommunityMediaStorage().putObject({
      assetId,
      ownerUid: actor.uid,
      payload: sanitized,
    });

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
    return handleMemberCApiError("api/community/media/upload", error);
  }
}
