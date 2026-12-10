"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, Send, Sparkles } from "lucide-react";
import {
  AI_DISCLOSURE_TEXT,
  PLATFORM_DEFINITIONS,
  PORTRAIT_AUTHORIZATION_TEXT,
  buildAllPlatformCopies,
  charCount,
  formatCopyAsText,
  getPlatformDefinition,
  normalizeTags,
  validatePlatformCopy,
  type PlatformCopy,
  type PlatformKey,
} from "@/lib/platform-copy";
import type { CreationParams } from "@/lib/create-parameters";

interface PlatformCopyPanelProps {
  content: string;
  params: CreationParams;
  /** 站内社区正文变化时同步回工作台，供图文发布和草稿使用。 */
  onContentChange: (text: string) => void;
  /** 图文发布到社区，同时带入站内社区标题和话题。 */
  onHandoff: (meta: { title: string; tags: string[] }) => void;
  /** 打开小红书笔记预览与辅助发布面板。 */
  onOpenXhsPublish?: (copy: PlatformCopy) => void;
}

function createBlankCopies(params: CreationParams): Record<PlatformKey, PlatformCopy> {
  return PLATFORM_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.key] = {
        platform: def.key,
        title: "",
        body: "",
        tags: [],
        aiDisclosure: true,
        portraitAuthorized: params.mode !== "real_person",
      };
      return acc;
    },
    {} as Record<PlatformKey, PlatformCopy>,
  );
}

/**
 * B06 平台文案：多平台版本、Tag、字数校验、AI 标注、授权说明与导出。
 * 初始正文为空，用户可直接输入或点击「文案生成」生成一版模板文案。
 */
export function PlatformCopyPanel({
  content,
  params,
  onContentChange,
  onHandoff,
  onOpenXhsPublish,
}: PlatformCopyPanelProps) {
  const [copies, setCopies] = useState<Record<PlatformKey, PlatformCopy>>(() => {
    const blank = createBlankCopies(params);
    return { ...blank, community: { ...blank.community, body: content } };
  });
  const [active, setActive] = useState<PlatformKey>("community");
  const [variant, setVariant] = useState(0);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  // 工作台正文变化（草稿恢复、生成、外部带入）时同步到站内社区正文。
  useEffect(() => {
    setCopies((prev) =>
      prev.community.body === content ? prev : { ...prev, community: { ...prev.community, body: content } },
    );
  }, [content]);

  useEffect(() => {
    setCopied(false);
    setNotice("");
  }, [active]);

  const copy = copies[active];
  const def = getPlatformDefinition(active);
  const issues = useMemo(() => validatePlatformCopy(copy), [copy]);

  function patch(partial: Partial<PlatformCopy>) {
    setCopies((prev) => ({ ...prev, [active]: { ...prev[active], ...partial } }));
  }

  function generate() {
    // 模板是确定性的，轮换版本号让连续生成得到不同版本。
    const nextVariant = variant + 1;
    setVariant(nextVariant);
    const next = buildAllPlatformCopies({ content, params, variant: nextVariant });
    setCopies(next);
    // 生成后的站内社区正文回写工作台，保证「图文发布到社区」使用最新文案。
    onContentChange(next.community.body);
    setNotice("已生成一版文案，可继续编辑或再次生成。");
  }

  function handleBodyChange(text: string) {
    if (active === "community") onContentChange(text);
    patch({ body: text });
  }

  async function handleCopy() {
    const text = formatCopyAsText(copy);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setNotice("已复制到剪贴板。");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice("复制失败，请手动选择文本复制。");
    }
  }

  function handleDownload() {
    const blob = new Blob([formatCopyAsText(copy)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `colorsense-${active}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("文案已导出为 txt。");
  }

  return (
    <section className="mt-5 border-t border-[#81bfe9]/20 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#181698]">平台文案</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">直接输入正文，或点击「文案生成」按当前正文和参数生成一版。</p>
        </div>
        <button
          type="button"
          onClick={generate}
          data-tour-step="generate-copy"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
        >
          <Sparkles className="h-3.5 w-3.5" />文案生成
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {PLATFORM_DEFINITIONS.map((platform) => (
          <button
            key={platform.key}
            type="button"
            onClick={() => setActive(platform.key)}
            aria-pressed={active === platform.key}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              active === platform.key ? "bg-[#181698] text-white" : "bg-white/80 text-slate-600 hover:bg-[#eef6ff]"
            }`}
          >
            {platform.label}
          </button>
        ))}
      </div>

      <div className="mt-3 space-y-2.5">
        {def.titleLimit > 0 && (
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>标题</span>
              <span className={issues.titleTooLong ? "text-rose-500" : "text-slate-400"}>
                {charCount(copy.title)}/{def.titleLimit}
              </span>
            </span>
            <input
              value={copy.title}
              onChange={(event) => patch({ title: event.target.value })}
              placeholder="输入标题或生成文案"
              className="w-full rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm text-[#181698] outline-none focus:border-[#578af4]"
            />
          </label>
        )}

        <label className="block">
          <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>正文</span>
            <span className={issues.bodyTooLong ? "text-rose-500" : "text-slate-400"}>
              {charCount(copy.body)}/{def.bodyLimit}
            </span>
          </span>
          <textarea
            value={copy.body}
            onChange={(event) => handleBodyChange(event.target.value)}
            rows={5}
            maxLength={def.bodyLimit}
            placeholder="输入文案或生成文案"
            className="w-full resize-y rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm leading-relaxed text-slate-700 outline-none focus:border-[#578af4]"
          />
        </label>

        {def.tagLimit > 0 && (
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Tag（空格或逗号分隔）</span>
              <span className={issues.tooManyTags ? "text-rose-500" : "text-slate-400"}>
                {copy.tags.length}/{def.tagLimit}
              </span>
            </span>
            <input
              value={copy.tags.join(" ")}
              onChange={(event) => patch({ tags: normalizeTags(event.target.value, def.tagLimit) })}
              placeholder="输入或生成话题"
              className="w-full rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#578af4]"
            />
          </label>
        )}

        <div className="rounded-xl bg-[#eef6ff]/70 px-3 py-2.5 text-[11px] text-slate-600">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={copy.aiDisclosure}
              onChange={(event) => patch({ aiDisclosure: event.target.checked })}
            />
            {AI_DISCLOSURE_TEXT}
          </label>
          {params.mode === "real_person" && (
            <label className="mt-1.5 flex items-center gap-2">
              <input
                type="checkbox"
                checked={copy.portraitAuthorized}
                onChange={(event) => patch({ portraitAuthorized: event.target.checked })}
              />
              我确认已获得出镜人像授权
            </label>
          )}
          {params.mode === "real_person" && !copy.portraitAuthorized && (
            <p className="mt-1.5 text-rose-500">{PORTRAIT_AUTHORIZATION_TEXT}</p>
          )}
        </div>

        {!issues.ok && (
          <p className={`text-[11px] ${issues.bodyEmpty ? "text-slate-400" : "text-rose-500"}`}>
            {issues.bodyEmpty
              ? "正文为空，输入文案或点击「文案生成」。"
              : issues.bodyTooLong
                ? `正文超出 ${def.label} 上限，请删减`
                : issues.titleTooLong
                  ? "标题超出上限"
                  : "Tag 数量超出上限"}
          </p>
        )}
        {notice && <p className="text-[11px] text-slate-500">{notice}</p>}

        <div className="flex flex-wrap gap-2">
          {active === "community" && (
            <button
              type="button"
              data-tour-step="publish-to-community"
              onClick={() => {
                if (!content.trim()) {
                  setNotice("请先输入文案或点击「文案生成」。");
                  return;
                }
                onHandoff({ title: copies.community.title, tags: copies.community.tags });
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2320b8]"
            >
              <Send className="h-3.5 w-3.5" />图文发布到社区
            </button>
          )}
          {active === "xiaohongshu" && onOpenXhsPublish && (
            <button
              type="button"
              onClick={() => onOpenXhsPublish(copy)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#578af4] bg-white px-3.5 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
            >
              <ExternalLink className="h-3.5 w-3.5" />笔记预览与发布
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2320b8]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "已复制" : "复制文案"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white px-3.5 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            <Download className="h-3.5 w-3.5" />导出 txt
          </button>
          <span className="self-center text-[11px] text-slate-400">{def.hint}</span>
        </div>
      </div>
    </section>
  );
}
