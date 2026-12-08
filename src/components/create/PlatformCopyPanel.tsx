"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Check, Copy, Download, RefreshCw } from "lucide-react";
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
  /** 把站内社区文案回填到手写文案输入框。 */
  onImportContent?: (text: string) => void;
}

/**
 * B06 平台文案：多平台版本、Tag、字数校验、AI 标注、授权说明与导出。
 * 生成是模板化的，用户可逐平台编辑；「重新生成」会覆盖当前编辑。
 */
export function PlatformCopyPanel({ content, params, onImportContent }: PlatformCopyPanelProps) {
  const [copies, setCopies] = useState<Record<PlatformKey, PlatformCopy>>(() =>
    buildAllPlatformCopies({ content, params }),
  );
  const [active, setActive] = useState<PlatformKey>("community");
  const [edited, setEdited] = useState<Partial<Record<PlatformKey, boolean>>>({});
  const [variant, setVariant] = useState(0);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  // 正文、参数或重新生成版本变化时同步模板；已手动编辑过的平台保持原样。
  useEffect(() => {
    const next = buildAllPlatformCopies({ content, params, variant });
    setCopies((prev) => {
      const merged = { ...next };
      for (const def of PLATFORM_DEFINITIONS) {
        if (edited[def.key]) merged[def.key] = prev[def.key];
      }
      return merged;
    });
  }, [content, params, variant, edited]);

  useEffect(() => {
    setCopied(false);
    setNotice("");
  }, [active]);

  const copy = copies[active];
  const def = getPlatformDefinition(active);
  const issues = useMemo(() => validatePlatformCopy(copy), [copy]);

  function patch(partial: Partial<PlatformCopy>) {
    setEdited((prev) => ({ ...prev, [active]: true }));
    setCopies((prev) => ({ ...prev, [active]: { ...prev[active], ...partial } }));
  }

  function regenerate() {
    // 模板是确定性的，单纯重算会得到完全相同的文本；轮换版本号生成新一版。
    setVariant((prev) => prev + 1);
    setEdited({});
    setNotice("已按当前文案与参数重新生成一版新文案，之前的编辑已覆盖。");
  }

  function importToContent() {
    if (!onImportContent) return;
    onImportContent(copy.body);
    setNotice("已将站内社区文案导入到手写文案，可继续编辑。");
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
    <section className="rounded-2xl border border-[#81bfe9]/25 bg-white/55 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#181698]">平台文案</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">按平台字数与 Tag 规范生成，可逐平台编辑后复制或导出。</p>
        </div>
        <button
          type="button"
          onClick={regenerate}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
        >
          <RefreshCw className="h-3.5 w-3.5" />重新生成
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
            onChange={(event) => patch({ body: event.target.value })}
            rows={5}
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
          <p className="text-[11px] text-rose-500">
            {issues.bodyEmpty
              ? "正文不能为空"
              : issues.bodyTooLong
                ? `正文超出 ${def.label} 上限，请删减`
                : issues.titleTooLong
                  ? "标题超出上限"
                  : "Tag 数量超出上限"}
          </p>
        )}
        {notice && <p className="text-[11px] text-slate-500">{notice}</p>}

        <div className="flex flex-wrap gap-2">
          {active === "community" && onImportContent && (
            <button
              type="button"
              onClick={importToContent}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-[#eef6ff] px-3.5 py-2 text-xs font-semibold text-[#181698] hover:bg-white"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />一键导入文案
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
