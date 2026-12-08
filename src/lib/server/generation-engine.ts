import type { CreationParams } from "@/lib/create-parameters";
import {
  CREATION_BACKGROUNDS,
  CREATION_COMPOSITIONS,
  CREATION_STYLES,
  CREATION_SCENES,
} from "@/lib/create-parameters";
import { hexToChineseName } from "@/lib/color-name";
import type { Diagnosis } from "@/lib/types";

const DEFAULT_IMAGE_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";
const DEFAULT_IMAGE_MODEL = "doubao-seedream-5-0-flash-260915";
/** 3:4 竖版 2K 尺寸。 */
const DEFAULT_TASK_IMAGE_SIZE = "1728x2304";
const DEFAULT_TIMEOUT_MS = 90_000;

function labelOf(options: { id: string; label: string }[], id: string): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

/** 按 B02 参数与诊断色卡拼装单张图的提示词（不包含参考图）。 */
export function buildTaskPrompt(diagnosis: Pick<Diagnosis, "seasonType" | "colorPalette">, params: CreationParams): string {
  const colors = (diagnosis.colorPalette ?? []).slice(0, 6);
  const paletteText = colors.length
    ? `服装从这些推荐色中选择：${colors.map((hex) => `${hexToChineseName(hex)}（${hex}）`).join("、")}。`
    : "";
  const subject = params.mode === "real_person" ? "一位真实自然的亚洲女性" : "一位 AI 生成的亚洲女性模特";

  return [
    `竖版 3:4 单张人像照：${subject}。`,
    `场景：${labelOf(CREATION_SCENES, params.scene)}；风格：${labelOf(CREATION_STYLES, params.style)}；`,
    `背景：${labelOf(CREATION_BACKGROUNDS, params.background)}；构图：${labelOf(CREATION_COMPOSITIONS, params.composition)}。`,
    paletteText,
    "画面干净高级，自然光，真实质感，无文字水印。",
  ]
    .filter(Boolean)
    .join("");
}

export function readGenerationImageConfig() {
  return {
    enabled: (process.env.DOUBAO_IMAGE_ENABLED ?? "true") !== "false",
    apiKey: process.env.DOUBAO_IMAGE_API_KEY ?? "",
    baseUrl: (process.env.DOUBAO_IMAGE_BASE_URL || DEFAULT_IMAGE_BASE_URL).replace(/\/+$/, ""),
    model: process.env.DOUBAO_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
    size: process.env.DOUBAO_TASK_IMAGE_SIZE || DEFAULT_TASK_IMAGE_SIZE,
    timeoutMs: Number(process.env.DOUBAO_IMAGE_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  };
}

export type SeedreamResult =
  | { ok: true; url: string }
  | { ok: false; code: "IMAGE_DISABLED" | "IMAGE_UNAVAILABLE" | "IMAGE_TIMEOUT" | "IMAGE_UPSTREAM_ERROR" | "IMAGE_EMPTY_RESULT" };

/** 调用 Seedream 生成一张图；错误只返回稳定错误码，细节写服务端日志。 */
export async function requestSeedreamImage(prompt: string): Promise<SeedreamResult> {
  const config = readGenerationImageConfig();
  if (!config.enabled) return { ok: false, code: "IMAGE_DISABLED" };
  if (!config.apiKey) {
    console.error("[generation-task] DOUBAO_IMAGE_API_KEY is not configured");
    return { ok: false, code: "IMAGE_UNAVAILABLE" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const upstream = await fetch(`${config.baseUrl}/images/generations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        prompt,
        response_format: "url",
        size: config.size,
        watermark: false,
      }),
      signal: controller.signal,
    });
    const data = (await upstream.json().catch(() => null)) as
      | { data?: Array<{ url?: string }>; error?: { message?: string } }
      | null;

    if (!upstream.ok) {
      console.error("[generation-task] upstream error", {
        status: upstream.status,
        message: data?.error?.message ?? "unknown",
      });
      return { ok: false, code: "IMAGE_UPSTREAM_ERROR" };
    }
    const url = data?.data?.[0]?.url;
    if (!url || !/^https:\/\//i.test(url)) {
      console.error("[generation-task] upstream returned no usable url");
      return { ok: false, code: "IMAGE_EMPTY_RESULT" };
    }
    return { ok: true, url };
  } catch (error) {
    const aborted = controller.signal.aborted;
    console.error("[generation-task] request failed", {
      aborted,
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, code: aborted ? "IMAGE_TIMEOUT" : "IMAGE_UPSTREAM_ERROR" };
  } finally {
    clearTimeout(timeout);
  }
}
