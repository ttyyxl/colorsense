import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";

export const runtime = "nodejs";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export async function POST(request: Request) {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const hex =
    typeof payload === "object" && payload !== null && typeof (payload as Record<string, unknown>).colorHex === "string"
      ? ((payload as Record<string, string>).colorHex).trim()
      : "";
  if (!HEX_RE.test(hex)) {
    return NextResponse.json({ success: false, error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  // 与 /api/diagnose 一致的下游服务地址取法
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.INFERENCE_SERVICE_URL ?? "http://localhost:8000";
  try {
    const response = await fetch(`${base}/color-to-season`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hex }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json({ success: false, error: "INFERENCE_FAILED" }, { status: 502 });
    }

    const data = (await response.json()) as { season?: string; confidence?: number; scores?: Record<string, number> };
    if (typeof data.season !== "string") {
      return NextResponse.json({ success: false, error: "INFERENCE_FAILED" }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      season: data.season,
      confidence: data.confidence ?? 0,
      scores: data.scores ?? {},
    });
  } catch {
    // 推理服务未启动 / 网络不可达：让前端降级为手动选择
    return NextResponse.json({ success: false, error: "INFERENCE_UNAVAILABLE" }, { status: 502 });
  }
}
