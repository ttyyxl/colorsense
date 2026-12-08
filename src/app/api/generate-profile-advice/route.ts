import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth-server";
import { generateAndSaveProfileAdvice } from "@/lib/server/user-profiles";

export const runtime = "nodejs";

export async function POST() {
  const user = await verifyAuth();
  if (!user) {
    return NextResponse.json({ success: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    console.info("[api/generate-profile-advice] Generating profile advice for user:", user.uid);

    const result = await generateAndSaveProfileAdvice(user.uid);
    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.reason },
        { status: result.reason === "PROFILE_NOT_FOUND" ? 404 : 400 },
      );
    }

    return NextResponse.json({
      success: true,
      data: result.advice,
    });
  } catch (error) {
    console.error("[api/generate-profile-advice] Request failed:", error);
    return NextResponse.json(
      { success: false, error: "Internal server error during profile advice generation." },
      { status: 500 },
    );
  }
}
