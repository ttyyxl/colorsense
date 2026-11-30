import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";

export const runtime = "nodejs";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
// 与推理服务 /segment 的衣橱品类一致：服装类走 u2net_cloth_seg，鞋/包/配饰走 isnet-general-use
const ALLOWED_CATEGORIES = new Set(["top", "bottom", "outerwear", "shoes", "bag", "accessories"]);
const MAX_BYTES = 10 * 1024 * 1024; // 与推理服务 /segment 的上限一致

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
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ success: false, error: "UNSUPPORTED_IMAGE_TYPE" }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ success: false, error: "IMAGE_TOO_LARGE" }, { status: 400 });
  }

  const rawCategory = formData.get("category");
  const category =
    typeof rawCategory === "string" && ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "top";

  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.INFERENCE_SERVICE_URL ?? "http://localhost:8000";
  try {
    const upstream = new FormData();
    upstream.append("image", file, file.name || "wardrobe.jpg");
    upstream.append("category", category);

    const response = await fetch(`${base}/segment`, {
      method: "POST",
      body: upstream,
      signal: AbortSignal.timeout(60000), // 抠图比颜色识别慢，首次调用还要惰性加载模型
      cache: "no-store",
    });

    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.startsWith("image/png")) {
      return NextResponse.json({ success: false, error: "SEGMENTATION_FAILED" }, { status: 502 });
    }

    // 透传透明背景 PNG；同时把推理服务返回的前景面积占比带给前端做质量兜底
    const maskRatio = response.headers.get("x-mask-ratio");
    const png = await response.arrayBuffer();
    const headers: Record<string, string> = {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
    };
    if (maskRatio) {
      headers["X-Mask-Ratio"] = maskRatio;
    }
    return new Response(png, { status: 200, headers });
  } catch {
    // 推理服务未启动 / 网络不可达：让前端降级为使用原图
    return NextResponse.json({ success: false, error: "INFERENCE_UNAVAILABLE" }, { status: 502 });
  }
}
