/**
 * 衣橱智能抠图的客户端封装：经 /api/wardrobe/segment 转发到推理服务。
 * 成功返回透明背景 PNG 的 Blob 与前景面积占比（推理服务返回，供页面做质量兜底），
 * 失败返回 null，由调用方降级为使用原图。
 */
import { getAuthToken } from "@/lib/client/api";
import type { WardrobeCategory } from "@/lib/wardrobe-types";

export interface SegmentClothResult {
  blob: Blob;
  /** 前景像素占整图的比例（0-1），缺失时为 null */
  maskRatio: number | null;
}

export async function segmentClothImage(
  file: File,
  category?: WardrobeCategory,
): Promise<SegmentClothResult | null> {
  try {
    const token = await getAuthToken();
    const formData = new FormData();
    formData.append("file", file);
    if (category) {
      formData.append("category", category);
    }

    const response = await fetch("/api/wardrobe/segment", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/png")) return null;

    const rawMaskRatio = response.headers.get("x-mask-ratio");
    const maskRatio = rawMaskRatio ? Number(rawMaskRatio) : null;

    return { blob: await response.blob(), maskRatio: Number.isFinite(maskRatio) ? maskRatio : null };
  } catch {
    return null;
  }
}
