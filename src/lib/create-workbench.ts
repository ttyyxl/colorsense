import type { Diagnosis } from "./types";
import { isExecutableDiagnosisStatus, resolveDiagnosisStatusOf } from "./diagnosis-status";

/** 创作工作台（B01）的 URL 契约与来源/素材纯函数，供各入口页面与 /create 共用。 */

export const CREATE_MODES = ["manual", "ai"] as const;
export type CreateMode = (typeof CREATE_MODES)[number];

export const CREATE_SOURCES = ["direct", "community", "wardrobe", "history", "result", "outfit"] as const;
export type CreateSource = (typeof CREATE_SOURCES)[number];

export interface CreateQuery {
  mode: CreateMode;
  source: CreateSource;
  diagnosisId?: string;
  itemId?: string;
  outfitId?: string;
  lookIndex: number;
}

export const SOURCE_LABELS: Record<CreateSource, string> = {
  direct: "直接创作",
  community: "来自美学社区",
  wardrobe: "来自我的衣橱",
  history: "来自历史记录",
  result: "来自诊断结果",
  outfit: "来自穿搭方案",
};

type QueryInput = URLSearchParams | Record<string, string | undefined>;

function readParam(input: QueryInput, key: string): string | undefined {
  const raw = typeof (input as URLSearchParams).get === "function"
    ? (input as URLSearchParams).get(key) ?? undefined
    : (input as Record<string, string | undefined>)[key];
  const value = raw?.trim();
  return value ? value : undefined;
}

function normalizeId(value: string | undefined): string | undefined {
  if (!value) return undefined;
  // ID 只允许安全字符，避免把异常输入带入后续请求路径。
  return /^[\w-]{1,80}$/.test(value) ? value : undefined;
}

export function parseCreateQuery(input: QueryInput): CreateQuery {
  const mode = readParam(input, "mode");
  const source = readParam(input, "source");
  const lookIndexRaw = readParam(input, "lookIndex");
  const parsedIndex = lookIndexRaw ? Number.parseInt(lookIndexRaw, 10) : 0;

  return {
    mode: (CREATE_MODES as readonly string[]).includes(mode ?? "") ? (mode as CreateMode) : "manual",
    source: (CREATE_SOURCES as readonly string[]).includes(source ?? "") ? (source as CreateSource) : "direct",
    diagnosisId: normalizeId(readParam(input, "diagnosisId")),
    itemId: normalizeId(readParam(input, "itemId")),
    outfitId: normalizeId(readParam(input, "outfitId")),
    lookIndex: Number.isFinite(parsedIndex) && parsedIndex > 0 ? parsedIndex : 0,
  };
}

/** 统一由 builder 生成入口链接，避免各页面自行拼接与转义。 */
export function buildCreateHref(query: Partial<CreateQuery>): string {
  const params = new URLSearchParams();
  if (query.mode && (CREATE_MODES as readonly string[]).includes(query.mode)) {
    params.set("mode", query.mode);
  }
  if (query.source && (CREATE_SOURCES as readonly string[]).includes(query.source)) {
    params.set("source", query.source);
  }
  for (const key of ["diagnosisId", "itemId", "outfitId"] as const) {
    const value = normalizeId(query[key]);
    if (value) params.set(key, value);
  }
  if (query.lookIndex && query.lookIndex > 0) {
    params.set("lookIndex", String(Math.floor(query.lookIndex)));
  }
  const search = params.toString();
  return search ? `/create?${search}` : "/create";
}

/** 来源对应的固定返回地址，不接受外部传入的任意 returnTo。 */
export function sourceReturnHref(query: CreateQuery): string {
  switch (query.source) {
    case "community":
      return "/community";
    case "wardrobe":
      return "/wardrobe";
    case "history":
      return "/history";
    case "result":
      return query.diagnosisId ? `/result/${encodeURIComponent(query.diagnosisId)}` : "/history";
    case "outfit":
      return "/outfit";
    default:
      return "/";
  }
}

/** 与现有生图接口约束一致：硬阻断状态与缺少色卡的记录不可用于 AI 形象图卡。 */
export function filterGeneratableDiagnoses(diagnoses: Diagnosis[]): Diagnosis[] {
  return diagnoses.filter(
    (diagnosis) =>
      isExecutableDiagnosisStatus(resolveDiagnosisStatusOf(diagnosis)) &&
      Array.isArray(diagnosis.colorPalette) &&
      diagnosis.colorPalette.length > 0,
  );
}

export interface InitialDiagnosisSelection {
  diagnosis: Diagnosis | null;
  /** 入口指定的 diagnosisId 不存在或不可用时为 true，用于提示用户重新选择。 */
  preferredMissing: boolean;
}

export function selectInitialDiagnosis(
  diagnoses: Diagnosis[],
  preferredId?: string,
): InitialDiagnosisSelection {
  const usable = filterGeneratableDiagnoses(diagnoses);
  if (preferredId) {
    const preferred = usable.find((item) => item.id === preferredId);
    if (preferred) return { diagnosis: preferred, preferredMissing: false };
    return { diagnosis: usable[0] ?? null, preferredMissing: true };
  }
  return { diagnosis: usable[0] ?? null, preferredMissing: false };
}

/** 虚拟方案：空衣橱时的静态配色模板，非 AI 生成、非个性化推荐。 */
export interface VirtualScheme {
  id: string;
  name: string;
  description: string;
  colors: string[];
  items: string[];
}

export const VIRTUAL_SCHEMES: VirtualScheme[] = [
  {
    id: "daily-neutral",
    name: "日常中性色",
    description: "白 T、直筒牛仔裤与浅色外套的基础组合。",
    colors: ["#F5F5F4", "#93A5B8", "#D6C7B0"],
    items: ["白色上衣", "直筒下装", "浅色外套"],
  },
  {
    id: "soft-pastel",
    name: "柔和浅彩",
    description: "低饱和浅色系的清爽搭配参考。",
    colors: ["#DCE9F5", "#F6DFE5", "#E9F2E4"],
    items: ["浅色针织衫", "半身裙", "同色系鞋包"],
  },
  {
    id: "city-contrast",
    name: "都市对比",
    description: "深色主调配一个亮色点缀的通勤参考。",
    colors: ["#2F3A4A", "#8C99A8", "#C4756B"],
    items: ["深色上装", "深色下装", "亮色配饰"],
  },
];

export function findVirtualScheme(id: string | undefined): VirtualScheme | null {
  if (!id) return null;
  return VIRTUAL_SCHEMES.find((scheme) => scheme.id === id) ?? null;
}

/** 选择穿搭记录中的方案序号，空列表返回 null，越界时夹紧到有效范围。 */
export function clampLookIndex(index: number, looksLength: number): number | null {
  if (looksLength <= 0) return null;
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), looksLength - 1);
}
