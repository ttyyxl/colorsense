"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  Monitor,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import {
  AI_DISCLOSURE_TEXT,
  PORTRAIT_AUTHORIZATION_TEXT,
  formatCopyAsText,
  normalizeTags,
  type PlatformCopy,
} from "@/lib/platform-copy";
import {
  getXhsShareAdapter,
  type XhsActionResult,
  type XhsBindingStatus,
  type XhsShareCapabilities,
} from "@/lib/xhs-share";
import { downloadImagesAsZip, fetchImageFile, triggerBlobDownload } from "@/lib/client/share-images";

interface XhsPublishDialogProps {
  open: boolean;
  onClose: () => void;
  copy: PlatformCopy | null;
  imageUrls: string[];
}

type NoticeTone = "info" | "success" | "error";

const TITLE_LIMIT = 20;
const BODY_LIMIT = 1000;
const TAG_LIMIT = 10;

/**
 * 小红书辅助发布面板（P0）。
 *
 * 只做真实可用的辅助能力：预览/编辑、复制、下载图片、打开官方创作入口、用户自述发布标记。
 * 账号绑定和官方分享 SDK 为占位，未实现能力会明确提示，不伪造成功。
 */
export function XhsPublishDialog({ open, onClose, copy, imageUrls }: XhsPublishDialogProps) {
  const adapter = useMemo(() => getXhsShareAdapter(), []);
  const capabilities: XhsShareCapabilities = adapter.getCapabilities();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<NoticeTone>("info");
  const [busy, setBusy] = useState<"idle" | "downloading" | "opening" | "authorizing" | "preparing">("idle");
  const [binding, setBinding] = useState<XhsBindingStatus | null>(null);
  const [publishedByUser, setPublishedByUser] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const tags = useMemo(() => normalizeTags(tagsText, TAG_LIMIT), [tagsText]);

  useEffect(() => {
    if (!open || !copy) return;
    setTitle(copy.title);
    setBody(copy.body);
    setTagsText(copy.tags.join(" "));
    setPublishedByUser(false);
    setNotice("");
    setNoticeTone("info");
  }, [open, copy]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    adapter
      .getBindingStatus()
      .then((status) => {
        if (!cancelled) setBinding(status);
      })
      .catch(() => {
        if (!cancelled) {
          setBinding({
            state: "unavailable",
            label: "绑定状态未知",
            detail: "当前无法获取小红书绑定状态。",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, adapter]);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setIsMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !copy) return null;

  const editedCopy: PlatformCopy = {
    ...copy,
    platform: "xiaohongshu",
    title: title.trim(),
    body,
    tags,
  };

  function flash(message: string, tone: NoticeTone = "info") {
    setNotice(message);
    setNoticeTone(tone);
  }

  async function copyText(text: string): Promise<boolean> {
    if (!text.trim()) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function writeClipboard(text: string, successMessage: string) {
    if (!text.trim()) {
      flash("当前没有可复制的内容。", "error");
      return;
    }
    const copied = await copyText(text);
    flash(copied ? successMessage : "复制失败，请手动选择文本复制。", copied ? "success" : "error");
  }

  async function handleDownloadOne(index: number) {
    const url = imageUrls[index];
    if (!url) return;
    try {
      const file = await fetchImageFile(url);
      const ext = file.name.split(".").pop() || "jpg";
      triggerBlobDownload(file, `xiaohongshu-${index + 1}.${ext}`);
      flash(`第 ${index + 1} 张图片已下载。`, "success");
    } catch (error) {
      flash(error instanceof Error ? error.message : "图片下载失败，请稍后重试。", "error");
    }
  }

  /** 读取全部图片并打包为 zip；返回成功数量和失败数量。 */
  async function packageImages(): Promise<{ count: number; failed: number }> {
    if (imageUrls.length === 0) return { count: 0, failed: 0 };
    const results = await Promise.allSettled(imageUrls.map((url) => fetchImageFile(url)));
    const files = results
      .filter((result): result is PromiseFulfilledResult<File> => result.status === "fulfilled")
      .map((result) => result.value);
    if (files.length === 0) throw new Error("图片读取失败，请稍后重试。");
    await downloadImagesAsZip(files, "colorsense-xiaohongshu-images.zip");
    return { count: files.length, failed: results.length - files.length };
  }

  async function handleDownloadAll() {
    if (imageUrls.length === 0) {
      flash("当前没有可下载的图片。", "error");
      return;
    }
    setBusy("downloading");
    try {
      const { count, failed } = await packageImages();
      flash(
        failed > 0 ? `已打包 ${count} 张图片，${failed} 张读取失败。` : `已打包下载 ${count} 张图片。`,
        failed > 0 ? "info" : "success",
      );
    } catch (error) {
      flash(error instanceof Error ? error.message : "批量下载失败，请稍后重试。", "error");
    } finally {
      setBusy("idle");
    }
  }

  async function handleOpenEditor() {
    setBusy("opening");
    try {
      const result = await adapter.openPublishEditor();
      if (!result.ok) {
        flash(result.reason ?? "无法打开小红书官方创作入口。", "error");
        return;
      }
      flash("已打开小红书官方创作入口，请上传图片并粘贴文案后手动发布，并确认当前登录账号。", "success");
    } finally {
      setBusy("idle");
    }
  }

  /**
   * 一键准备发布：复制完整文案 + 打包图片 + 打开官方创作入口。
   * 不自动提交发布，最终确认仍由用户完成。
   */
  async function handlePreparePublish() {
    if (busy !== "idle") return;
    setBusy("preparing");
    try {
      // 剪贴板和 window.open 都尽量在用户点击的同步调用栈中发起，避免被浏览器拦截。
      const copyPromise = copyText(formatCopyAsText(editedCopy));
      const editorPromise = adapter.openPublishEditor().catch(
        (): XhsActionResult => ({ ok: false, supported: false, reason: "官方创作入口打开失败。" }),
      );
      const imagesPromise = packageImages().catch(() => ({ count: 0, failed: imageUrls.length }));

      const [editor, copied, images] = await Promise.all([editorPromise, copyPromise, imagesPromise]);
      const parts: string[] = [];
      parts.push(copied ? "已复制完整文案" : "文案复制失败，请点「复制完整文案」");
      parts.push(
        images.count > 0
          ? `已打包 ${images.count} 张图片`
          : imageUrls.length > 0
            ? "图片打包失败，请点「下载全部图片」"
            : "没有图片可下载",
      );
      if (images.count > 0 && images.failed > 0) parts.push(`${images.failed} 张图片读取失败`);
      parts.push(editor.ok ? "已打开官方创作入口" : (editor.reason ?? "官方入口打开失败"));
      flash(`${parts.join("；")}。请上传图片、粘贴文案并确认发布。`, copied && editor.ok ? "success" : "info");
    } finally {
      setBusy("idle");
    }
  }

  async function handleAuthorize() {
    setBusy("authorizing");
    try {
      const result = await adapter.authorize();
      flash(result.reason ?? "当前版本未开放账号授权。", result.ok ? "success" : "error");
      if (result.ok) {
        setBinding({
          state: "bound",
          label: "已绑定",
          detail: "账号授权成功，最终发布账号仍以小红书 App 当前登录会话为准。",
        });
      }
    } finally {
      setBusy("idle");
    }
  }

  const imageCount = imageUrls.length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/45 p-4 sm:p-8" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="小红书笔记预览与辅助发布"
        className="w-full max-w-4xl rounded-3xl bg-white p-5 shadow-2xl sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#181698]">小红书笔记预览</h2>
            <p className="mt-1 text-xs text-slate-400">
              可编辑后复制文案、下载图片，再前往官方创作入口手动发布。ColorSense 不会自动发布。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {notice && (
          <p
            className={`mt-3 rounded-xl px-3 py-2 text-xs ${
              noticeTone === "error"
                ? "bg-rose-50 text-rose-600"
                : noticeTone === "success"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-[#eef6ff] text-[#181698]"
            }`}
          >
            {notice}
          </p>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div>
            <label className="block text-xs font-semibold text-[#181698]">标题</label>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={TITLE_LIMIT}
              placeholder="小红书标题"
              className="mt-1 w-full rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#578af4]"
            />
            <p className="mt-1 text-right text-[11px] text-slate-400">
              {Array.from(title).length}/{TITLE_LIMIT}
            </p>

            <label className="mt-3 block text-xs font-semibold text-[#181698]">正文</label>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={BODY_LIMIT}
              rows={8}
              placeholder="小红书正文"
              className="mt-1 w-full resize-y rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm leading-relaxed text-slate-700 outline-none focus:border-[#578af4]"
            />
            <p className={`mt-1 text-right text-[11px] ${Array.from(body).length > BODY_LIMIT ? "text-rose-500" : "text-slate-400"}`}>
              {Array.from(body).length}/{BODY_LIMIT}
            </p>

            <label className="mt-3 block text-xs font-semibold text-[#181698]">话题</label>
            <input
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              placeholder="用空格或逗号分隔，最多 10 个"
              className="mt-1 w-full rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#578af4]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span key={tag} className="rounded-full bg-[#eef6ff] px-2 py-0.5 text-[11px] text-[#181698]">
                  #{tag}
                </span>
              ))}
              {tags.length === 0 && <span className="text-[11px] text-slate-400">暂无话题</span>}
            </div>

            {editedCopy.aiDisclosure && (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">{AI_DISCLOSURE_TEXT}</p>
            )}
            {!editedCopy.portraitAuthorized && (
              <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-700">{PORTRAIT_AUTHORIZATION_TEXT}</p>
            )}
          </div>

          <aside>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#181698]">待发布图片</span>
              <span className="text-[11px] text-slate-400">{imageCount} 张</span>
            </div>
            {imageCount === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-6 text-center text-xs text-slate-400">
                当前没有可用图片，可只复制文案，或回到工作台重新选择素材。
              </p>
            ) : (
              <ul className="mt-2 grid max-h-80 grid-cols-3 gap-2 overflow-y-auto">
                {imageUrls.map((url, index) => (
                  <li key={`${url}-${index}`} className="relative overflow-hidden rounded-xl border border-[#81bfe9]/25 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`待发布图片 ${index + 1}`} className="h-20 w-full object-cover" />
                    <span className="absolute left-1 top-1 rounded bg-slate-900/60 px-1.5 py-0.5 text-[10px] text-white">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadOne(index)}
                      className="absolute right-1 top-1 rounded-full bg-[#181698]/85 p-1 text-white hover:bg-[#181698]"
                      aria-label={`下载第 ${index + 1} 张图片`}
                    >
                      <Download className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Lock className="h-3.5 w-3.5" />
                账号绑定
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-normal text-slate-500">
                  {binding?.label ?? "未开放"}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                {binding?.detail ?? "当前版本不接入真实小红书账号授权。"}
              </p>
              <button
                type="button"
                onClick={handleAuthorize}
                disabled={busy !== "idle" || !capabilities.canAuthorize}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-500 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {!capabilities.canAuthorize ? "绑定小红书账号（暂未开放）" : "绑定小红书账号"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const result = await adapter.shareImages({ imageUrls });
                  flash(result.reason ?? "官方图片分享暂不可用。", result.ok ? "success" : "error");
                }}
                disabled={!capabilities.canShareImages}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-400 disabled:cursor-not-allowed"
              >
                官方分享导入图片（未接入）
              </button>
            </div>
          </aside>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePreparePublish}
            disabled={busy !== "idle"}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2320b8] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === "preparing" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy === "preparing" ? "正在准备..." : "一键准备发布"}
          </button>
          <button
            type="button"
            onClick={() => writeClipboard(formatCopyAsText(editedCopy), "已复制完整文案（含标题、正文、话题和标注）。")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            <Copy className="h-3.5 w-3.5" />复制完整文案
          </button>
          <button
            type="button"
            onClick={() => writeClipboard(title.trim(), "已复制标题。")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            <FileText className="h-3.5 w-3.5" />复制标题
          </button>
          <button
            type="button"
            onClick={() => writeClipboard(body, "已复制正文。")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            <FileText className="h-3.5 w-3.5" />复制正文
          </button>
          <button
            type="button"
            onClick={() => writeClipboard(tags.map((tag) => `#${tag}`).join(" "), "已复制话题。")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
          >
            <Copy className="h-3.5 w-3.5" />复制话题
          </button>
          <button
            type="button"
            onClick={handleDownloadAll}
            disabled={busy !== "idle" || imageCount === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === "downloading" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {busy === "downloading" ? "打包中..." : "下载全部图片"}
          </button>
          <button
            type="button"
            onClick={handleOpenEditor}
            disabled={busy !== "idle"}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#578af4] bg-white px-3 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === "opening" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
            前往小红书发布
          </button>
          <button
            type="button"
            onClick={() => {
              setPublishedByUser((prev) => !prev);
              flash(
                publishedByUser
                  ? "已取消「用户自述已发布」标记。"
                  : "已记录为「用户自述已发布」，ColorSense 未校验小红书后台。",
                "info",
              );
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              publishedByUser
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-500 hover:border-[#578af4]"
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            {publishedByUser ? "已标记：用户自述已发布" : "我已发布（用户自述）"}
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-[#eef6ff]/55 p-3 text-[11px] leading-relaxed text-slate-600">
          <p className="flex items-center gap-1.5 font-semibold text-[#181698]">
            {isMobile ? <Smartphone className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
            {isMobile ? "手机端操作建议" : "电脑端操作建议"}
          </p>
          {isMobile ? (
            <p className="mt-1">
              先复制文案并下载图片，再打开小红书 App 发布。请确认 App 当前登录账号；标题、正文和话题需手动粘贴。
            </p>
          ) : (
            <p className="mt-1">
              打开小红书官方创作入口，上传下载好的图片，粘贴标题、正文和话题后手动发布。网页端不支持 ColorSense 自动填充内容。
            </p>
          )}
          <p className="mt-1 text-slate-400">
            「一键准备发布」会自动复制完整文案、打包图片并打开官方创作入口，最终发布仍需你确认。
          </p>
          <p className="mt-1 text-slate-400">
            官方尚未开放写笔记权限，也没有可验证的发布回执；「我已发布」仅为用户自述，不代表平台已验证。
          </p>
        </div>
      </div>
    </div>
  );
}
