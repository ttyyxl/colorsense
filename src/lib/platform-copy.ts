import { z } from "zod";
import {
  CREATION_BACKGROUNDS,
  CREATION_COMPOSITIONS,
  CREATION_SCENES,
  CREATION_STYLES,
  type CreationParams,
} from "./create-parameters";

/**
 * B06 平台文案（FR-07）：按平台生成标题/正文/Tag，校验字数上限，
 * 并提供 AI 生成标注与人像授权说明。
 */

export type PlatformKey = "community" | "xiaohongshu" | "moments" | "douyin" | "weibo";

export interface PlatformDefinition {
  key: PlatformKey;
  label: string;
  /** 标题上限；0 表示该平台不使用标题。 */
  titleLimit: number;
  bodyLimit: number;
  tagLimit: number;
  hint: string;
}

export const PLATFORM_DEFINITIONS: PlatformDefinition[] = [
  { key: "community", label: "站内社区", titleLimit: 30, bodyLimit: 2000, tagLimit: 8, hint: "支持标题与长正文" },
  { key: "xiaohongshu", label: "小红书", titleLimit: 20, bodyLimit: 1000, tagLimit: 10, hint: "标题短、Tag 多" },
  { key: "moments", label: "朋友圈", titleLimit: 0, bodyLimit: 700, tagLimit: 0, hint: "无标题、纯正文" },
  { key: "douyin", label: "抖音", titleLimit: 0, bodyLimit: 300, tagLimit: 5, hint: "短文案 + 话题" },
  { key: "weibo", label: "微博", titleLimit: 0, bodyLimit: 140, tagLimit: 3, hint: "140 字以内" },
];

export function getPlatformDefinition(key: PlatformKey): PlatformDefinition {
  return PLATFORM_DEFINITIONS.find((item) => item.key === key) ?? PLATFORM_DEFINITIONS[0];
}

export const AI_DISCLOSURE_TEXT = "本内容中的图片由 AI 辅助生成，已按平台规范标注。";
export const PORTRAIT_AUTHORIZATION_TEXT =
  "出镜人像已获得本人授权，仅用于本次内容发布，不用于其他商业用途。";

export const PlatformCopySchema = z.object({
  platform: z.enum(["community", "xiaohongshu", "moments", "douyin", "weibo"]),
  title: z.string().max(30),
  body: z.string().min(1).max(2000),
  tags: z.array(z.string().min(1).max(20)).max(10),
  aiDisclosure: z.boolean(),
  portraitAuthorized: z.boolean(),
});

export type PlatformCopy = z.infer<typeof PlatformCopySchema>;

export interface PlatformCopyInput {
  /** 用户在工作台写的原始文案（可为空）。 */
  content: string;
  params: CreationParams;
  /** 已选成片数量，缺省按参数数量。 */
  selectedCount?: number;
  seasonLabel?: string;
  /** 重新生成时的版本号，用于轮换标题/正文/Tag 模板。 */
  variant?: number;
}

function labelOf(options: { id: string; label: string }[], id: string): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

/** 按字符（而非字节）截断，超限时保留省略号。 */
export function truncateText(text: string, limit: number): string {
  if (limit <= 0) return "";
  const chars = Array.from(text.trim());
  if (chars.length <= limit) return chars.join("");
  return `${chars.slice(0, Math.max(0, limit - 1)).join("")}…`;
}

/** 清洗 Tag：去 #、去空白、去重、限制数量与长度。 */
export function normalizeTags(input: string[] | string, limit: number): string[] {
  const raw = Array.isArray(input) ? input : input.split(/[,，\s#]+/);
  const result: string[] = [];
  for (const tag of raw) {
    const cleaned = tag.replace(/^#+/, "").trim().slice(0, 20);
    if (!cleaned || result.includes(cleaned)) continue;
    result.push(cleaned);
    if (result.length >= limit) break;
  }
  return result;
}

const BASE_TAGS: Record<PlatformKey, string[]> = {
  community: ["ColorSense", "色彩诊断", "穿搭分享"],
  xiaohongshu: ["色彩诊断", "穿搭分享", "显白穿搭", "季型测试", "ColorSense"],
  moments: [],
  douyin: ["色彩诊断", "穿搭灵感"],
  weibo: ["色彩诊断", "穿搭"],
};

/** 标题模板：重新生成时按 variant 轮换，避免每次都得到完全相同的文案。 */
const TITLE_PATTERNS: ((scene: string, style: string) => string)[] = [
  (scene, style) => `${scene}穿搭｜${style}配色`,
  (scene, style) => `${style}配色｜${scene}灵感`,
  (scene, style) => `今日穿搭｜${scene}的${style}配色`,
];

/** 正文补充说明模板：同样按 variant 轮换。 */
const DETAIL_TEMPLATES: ((count: number) => string)[] = [
  (count) => `这次一共生成了 ${count} 张成片，颜色上身很提气色，日常照抄也不容易出错。`,
  (count) => `从 ${count} 张成片里挑了最喜欢的一套，同色系叠穿更耐看，通勤和周末都能穿。`,
  (count) => `${count} 张成片保持主色不变，用点缀色提亮，显白又不挑人。`,
  (count) => `这组 ${count} 张成片的版型简单、配色有重点，照着穿就能直接出门。`,
];

function rotateTags(tags: string[], offset: number): string[] {
  if (tags.length <= 1) return tags;
  const shift = ((offset % tags.length) + tags.length) % tags.length;
  return [...tags.slice(shift), ...tags.slice(0, shift)];
}

/** 若用户把整段生成文案导入回手写框，去掉已带的补充说明，避免重新生成时重复叠加。 */
function stripGeneratedDetail(text: string, count: number): string {
  for (const template of DETAIL_TEMPLATES) {
    const detail = template(count);
    if (text.endsWith(detail)) return text.slice(0, -detail.length).trimEnd();
  }
  return text;
}

/** 为指定平台生成一版文案（模板化、可再编辑）。 */
export function buildPlatformCopy(platform: PlatformKey, input: PlatformCopyInput): PlatformCopy {
  const def = getPlatformDefinition(platform);
  const scene = labelOf(CREATION_SCENES, input.params.scene);
  const style = labelOf(CREATION_STYLES, input.params.style);
  const background = labelOf(CREATION_BACKGROUNDS, input.params.background);
  const composition = labelOf(CREATION_COMPOSITIONS, input.params.composition);
  const count = input.selectedCount ?? input.params.quantity;
  const variant = input.variant ?? 0;

  const titleBase = TITLE_PATTERNS[variant % TITLE_PATTERNS.length](scene, style);
  const titleSource = input.seasonLabel ? `${input.seasonLabel}｜${titleBase}` : titleBase;
  const title = truncateText(titleSource, def.titleLimit);

  const rawContent = input.content.trim();
  const intro =
    (rawContent ? stripGeneratedDetail(rawContent, count) : "") ||
    `用 ColorSense 做了一次个人色彩诊断，按推荐色卡搭了一套${scene}造型：${style}风格，${background}背景，${composition}构图。`;
  const detail = DETAIL_TEMPLATES[variant % DETAIL_TEMPLATES.length](count);
  const body = truncateText(`${intro}\n\n${detail}`, def.bodyLimit);

  return {
    platform,
    title,
    body,
    tags: normalizeTags(rotateTags(BASE_TAGS[platform], variant), def.tagLimit),
    aiDisclosure: true,
    portraitAuthorized: input.params.mode !== "real_person",
  };
}

export function buildAllPlatformCopies(input: PlatformCopyInput): Record<PlatformKey, PlatformCopy> {
  return PLATFORM_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.key] = buildPlatformCopy(def.key, input);
      return acc;
    },
    {} as Record<PlatformKey, PlatformCopy>,
  );
}

export interface PlatformCopyIssues {
  ok: boolean;
  titleTooLong: boolean;
  bodyTooLong: boolean;
  bodyEmpty: boolean;
  tooManyTags: boolean;
  hint: string;
}

/** 提交/导出前的平台规范校验。 */
export function validatePlatformCopy(copy: PlatformCopy): PlatformCopyIssues {
  const def = getPlatformDefinition(copy.platform);
  const titleLen = Array.from(copy.title).length;
  const bodyLen = Array.from(copy.body).length;
  return {
    ok:
      (def.titleLimit === 0 || titleLen <= def.titleLimit) &&
      bodyLen > 0 &&
      bodyLen <= def.bodyLimit &&
      copy.tags.length <= def.tagLimit,
    titleTooLong: def.titleLimit > 0 && titleLen > def.titleLimit,
    bodyTooLong: bodyLen > def.bodyLimit,
    bodyEmpty: bodyLen === 0,
    tooManyTags: copy.tags.length > def.tagLimit,
    hint: def.hint,
  };
}

/** 导出为纯文本（含 Tag 与标注），便于复制或下载。 */
export function formatCopyAsText(copy: PlatformCopy): string {
  const def = getPlatformDefinition(copy.platform);
  const lines: string[] = [];
  if (def.titleLimit > 0 && copy.title) lines.push(copy.title, "");
  lines.push(copy.body);
  if (copy.tags.length > 0) {
    lines.push("", copy.tags.map((tag) => `#${tag}`).join(" "));
  }
  if (copy.aiDisclosure) {
    lines.push("", AI_DISCLOSURE_TEXT);
  }
  if (!copy.portraitAuthorized) {
    lines.push(PORTRAIT_AUTHORIZATION_TEXT);
  }
  return lines.join("\n");
}

/** 文本字符数（按 Unicode 字符，避免 emoji 被算成多个）。 */
export function charCount(text: string): number {
  return Array.from(text).length;
}
