import { z } from "zod";

/**
 * B02 创作参数与展示模式（FR-06-02 / FR-06-03）。
 *
 * 本模块只负责「配置 + 预览 + 预计额度」：
 * - 展示模式：AI 模特 / 真人出镜为基本能力；单品平铺、3D 静态为条件能力，当前标记不可用。
 * - 参数：场景、风格、背景、构图、目标平台，数量 1–6（默认 3），比例固定 3:4。
 * - 参数会随草稿保存，并在 B04 异步生成接入后用于提交任务；当前同步图卡不消费这些参数。
 */

export const CREATION_RATIO = "3:4" as const;
export const QUANTITY_MIN = 1;
export const QUANTITY_MAX = 6;
export const QUANTITY_DEFAULT = 3;

export type CreationModeKey = "ai_model" | "real_person" | "flat_lay" | "style_3d";

export interface CreationOption<T extends string = string> {
  id: T;
  label: string;
  /** 条件能力：生成能力满足后才提供，当前不可选。 */
  available: boolean;
}

export const CREATION_MODES: CreationOption<CreationModeKey>[] = [
  { id: "ai_model", label: "AI 模特", available: true },
  { id: "real_person", label: "真人出镜", available: true },
  { id: "flat_lay", label: "单品平铺", available: false },
  { id: "style_3d", label: "3D 静态风格", available: false },
];

export const CREATION_SCENES: CreationOption[] = [
  { id: "daily", label: "日常通勤", available: true },
  { id: "weekend", label: "周末休闲", available: true },
  { id: "date", label: "约会", available: true },
  { id: "business", label: "商务会议", available: true },
  { id: "travel", label: "旅行", available: true },
  { id: "home", label: "居家", available: true },
  { id: "party", label: "派对", available: true },
];

export const CREATION_STYLES: CreationOption[] = [
  { id: "minimal", label: "极简", available: true },
  { id: "elegant", label: "优雅", available: true },
  { id: "french", label: "法式", available: true },
  { id: "retro", label: "复古", available: true },
  { id: "street", label: "街头", available: true },
  { id: "sweet", label: "甜美", available: true },
];

export const CREATION_BACKGROUNDS: CreationOption[] = [
  { id: "studio", label: "纯净影棚", available: true },
  { id: "street", label: "城市街景", available: true },
  { id: "nature", label: "自然户外", available: true },
  { id: "interior", label: "室内家居", available: true },
  { id: "solid", label: "艺术纯色", available: true },
];

export const CREATION_COMPOSITIONS: CreationOption[] = [
  { id: "full_body", label: "全身", available: true },
  { id: "half_body", label: "半身", available: true },
  { id: "seated", label: "坐姿", available: true },
  { id: "closeup", label: "特写", available: true },
];

export const CREATION_PLATFORMS: CreationOption[] = [
  { id: "community", label: "站内社区", available: true },
  { id: "xiaohongshu", label: "小红书", available: true },
  { id: "moments", label: "朋友圈", available: true },
  { id: "douyin", label: "抖音", available: true },
  { id: "weibo", label: "微博", available: true },
];

export interface CreationParams {
  mode: CreationModeKey;
  scene: string;
  style: string;
  background: string;
  composition: string;
  platform: string;
  quantity: number;
}

export const DEFAULT_CREATION_PARAMS: CreationParams = {
  mode: "ai_model",
  scene: "daily",
  style: "minimal",
  background: "studio",
  composition: "full_body",
  platform: "community",
  quantity: QUANTITY_DEFAULT,
};

export const CreationModeSchema = z.enum(["ai_model", "real_person", "flat_lay", "style_3d"]);

export const CreationParamsSchema = z.object({
  mode: CreationModeSchema,
  scene: z.string().min(1).max(40),
  style: z.string().min(1).max(40),
  background: z.string().min(1).max(40),
  composition: z.string().min(1).max(40),
  platform: z.string().min(1).max(40),
  quantity: z.number().int().min(QUANTITY_MIN).max(QUANTITY_MAX),
});

export function clampQuantity(value: number): number {
  if (!Number.isFinite(value)) return QUANTITY_DEFAULT;
  return Math.min(QUANTITY_MAX, Math.max(QUANTITY_MIN, Math.round(value)));
}

function pickAvailable<T extends string>(options: CreationOption<T>[], id: unknown, fallback: T): T {
  const match = options.find((option) => option.id === id);
  return match?.available ? match.id : fallback;
}

/** 归一化外部输入：数量夹紧到 1–6，非法/停用选项回退默认值。 */
export function normalizeCreationParams(input: Partial<CreationParams> | null | undefined): CreationParams {
  if (!input) return { ...DEFAULT_CREATION_PARAMS };

  return {
    mode: pickAvailable(CREATION_MODES, input.mode, DEFAULT_CREATION_PARAMS.mode),
    scene: pickAvailable(CREATION_SCENES, input.scene, DEFAULT_CREATION_PARAMS.scene),
    style: pickAvailable(CREATION_STYLES, input.style, DEFAULT_CREATION_PARAMS.style),
    background: pickAvailable(CREATION_BACKGROUNDS, input.background, DEFAULT_CREATION_PARAMS.background),
    composition: pickAvailable(CREATION_COMPOSITIONS, input.composition, DEFAULT_CREATION_PARAMS.composition),
    platform: CREATION_PLATFORMS.some((option) => option.id === input.platform && option.available)
      ? (input.platform as string)
      : DEFAULT_CREATION_PARAMS.platform,
    quantity: clampQuantity(input.quantity ?? QUANTITY_DEFAULT),
  };
}

function labelOf<T extends string>(options: CreationOption<T>[], id: T): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

/** 生成给用户确认的创作描述预览（不调用任何模型）。 */
export function buildCreationDescription(params: CreationParams): string {
  const normalized = normalizeCreationParams(params);
  return [
    `${labelOf(CREATION_MODES, normalized.mode)}`,
    `场景「${labelOf(CREATION_SCENES, normalized.scene)}」`,
    `风格「${labelOf(CREATION_STYLES, normalized.style)}」`,
    `${labelOf(CREATION_BACKGROUNDS, normalized.background)}背景`,
    `${labelOf(CREATION_COMPOSITIONS, normalized.composition)}构图`,
    `目标平台「${labelOf(CREATION_PLATFORMS, normalized.platform)}」`,
    `输出 ${normalized.quantity} 张 ${CREATION_RATIO} 竖版图片`,
  ].join("，") + "。";
}

/** 预计消耗的生成额度：按张数计（1 张 = 1 点），仅作提交前提示。 */
export function estimateQuota(params: CreationParams): number {
  return clampQuantity(params.quantity);
}
