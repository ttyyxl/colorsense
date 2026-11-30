/**
 * 衣橱季型识别的客户端封装：经 /api/wardrobe/season-tag 转发到推理服务。
 * 识别失败时返回 null，由调用方降级为手动选择。
 */
import { getAuthToken } from "@/lib/client/api";

export interface ColorSeasonResult {
  season: string;
  confidence: number;
  scores: Record<string, number>;
}

export async function colorToSeason(colorHex: string): Promise<ColorSeasonResult | null> {
  try {
    const token = await getAuthToken();
    const response = await fetch("/api/wardrobe/season-tag", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ colorHex }),
    });

    const payload = (await response.json()) as { success?: boolean; season?: string; confidence?: number; scores?: Record<string, number> };
    if (!response.ok || !payload.success || typeof payload.season !== "string") {
      return null;
    }

    return {
      season: payload.season,
      confidence: payload.confidence ?? 0,
      scores: payload.scores ?? {},
    };
  } catch {
    return null;
  }
}
