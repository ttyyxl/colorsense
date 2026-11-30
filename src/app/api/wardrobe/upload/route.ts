import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";

const UPLOAD_DIRNAME = "uploads/wardrobe";
const MAX_BYTES = 8 * 1024 * 1024; // 8MB

// 仅允许常见图片类型，扩展名由 MIME 决定，不信任客户端文件名
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export async function POST(request: Request) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ success: false, error: "INVALID_FORM_DATA" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ success: false, error: "MISSING_FILE" }, { status: 400 });
  }

  const ext = EXT_BY_MIME[file.type];
  if (!ext) {
    return NextResponse.json({ success: false, error: "UNSUPPORTED_IMAGE_TYPE" }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ success: false, error: "IMAGE_TOO_LARGE" }, { status: 400 });
  }

  const uploadDir = join(process.cwd(), "public", UPLOAD_DIRNAME);
  const filename = `${randomUUID()}.${ext}`;
  const filepath = join(uploadDir, filename);

  try {
    await mkdir(uploadDir, { recursive: true });
    await writeFile(filepath, Buffer.from(await file.arrayBuffer()));
  } catch {
    return NextResponse.json({ success: false, error: "UPLOAD_FAILED" }, { status: 500 });
  }

  // 返回可直接用于 <img src> 的公共路径
  const url = `/${UPLOAD_DIRNAME}/${filename}`;
  return NextResponse.json({ success: true, url });
}
