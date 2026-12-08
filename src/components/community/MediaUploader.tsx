"use client";

import { useEffect, useRef, useState } from "react";
import { getAuthToken } from "@/lib/client/api";
import { CommunityMediaImage } from "@/components/community/CommunityMediaImage";

export interface UploadMediaItem {
  localId: string;
  file?: File;
  previewUrl?: string;
  uploadedUrl?: string;
  status: "uploading" | "uploaded" | "error";
  progress: number;
  errorMessage?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  alt: string;
}

interface MediaUploaderProps {
  items: UploadMediaItem[];
  onChange: (updater: (prev: UploadMediaItem[]) => UploadMediaItem[]) => void;
  maxCount?: number;
  disabled?: boolean;
  /** 外部带入的图片（如从创作工作台图文接力），挂载后自动走正常上传流程。 */
  initialFiles?: File[];
}

const ACCEPTED_MIME_SET = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_CLIENT_FILE_BYTES = 8 * 1024 * 1024;

function isAllowedImageFile(file: File): boolean {
  if (file.type && ACCEPTED_MIME_SET.has(file.type.toLowerCase())) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".webp") ||
    lower.endsWith(".gif")
  );
}

function createLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `media-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

export function MediaUploader({
  items,
  onChange,
  maxCount = 9,
  disabled = false,
  initialFiles,
}: MediaUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const initialFilesConsumedRef = useRef(false);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    const trackedUrls = objectUrlsRef.current;
    return () => {
      trackedUrls.forEach((url) => URL.revokeObjectURL(url));
      trackedUrls.clear();
    };
  }, []);

  async function uploadSingleItem(localId: string, file: File) {
    onChange((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, status: "uploading", progress: 5, errorMessage: undefined }
          : item,
      ),
    );

    try {
      const token = await getAuthToken();
      if (!token) {
        throw new Error("请先使用普通用户账号登录后再上传图片。");
      }

      const formData = new FormData();
      formData.append("file", file);

      const responseData = await new Promise<{
        id: string;
        url: string;
        mimeType: string;
        sizeBytes: number;
        width: number;
        height: number;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/community/media/upload", true);
        xhr.timeout = 150_000;
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);

        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return;
          const pct = Math.min(95, Math.max(8, Math.round((event.loaded / event.total) * 95)));
          onChange((prev) =>
            prev.map((item) =>
              item.localId === localId && item.status === "uploading"
                ? { ...item, progress: pct }
                : item,
            ),
          );
        };

        xhr.ontimeout = () => {
          reject(new Error("图片上传超时（超过 150 秒），已保留当前表单内容，请确认网络稳定后手动重试。"));
        };

        xhr.onerror = () => {
          reject(new Error("网络异常，图片上传失败，请重试。"));
        };

        xhr.onload = () => {
          let parsed: Record<string, unknown> | null = null;
          try {
            parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
          } catch {
            parsed = null;
          }

          if (xhr.status >= 200 && xhr.status < 300 && parsed?.asset) {
            resolve(
              parsed.asset as {
                id: string;
                url: string;
                mimeType: string;
                sizeBytes: number;
                width: number;
                height: number;
              },
            );
          } else {
            const msg =
              typeof parsed?.message === "string"
                ? parsed.message
                : `上传失败（${xhr.status}），请重试。`;
            reject(new Error(msg));
          }
        };

        xhr.send(formData);
      });

      onChange((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                status: "uploaded",
                progress: 100,
                uploadedUrl: responseData.url,
                mimeType: responseData.mimeType,
                width: responseData.width,
                height: responseData.height,
                sizeBytes: responseData.sizeBytes,
                errorMessage: undefined,
              }
            : item,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "图片上传失败，请重试。";
      onChange((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: "error", progress: 0, errorMessage: message }
            : item,
        ),
      );
    }
  }

  function handleFiles(fileList: FileList | File[]) {
    if (disabled) return;
    setNotice(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = maxCount - items.length;
    if (remainingSlots <= 0) {
      setNotice(`最多上传 ${maxCount} 张图片，如需替换请先删除已有图片。`);
      return;
    }

    const accepted: Array<{ item: UploadMediaItem; file: File }> = [];
    const warnings: string[] = [];

    for (const file of incoming) {
      if (accepted.length >= remainingSlots) {
        warnings.push(`最多上传 ${maxCount} 张，超出部分已忽略。`);
        break;
      }
      if (!isAllowedImageFile(file)) {
        warnings.push(`“${file.name}”格式不支持，仅支持 JPG、PNG、WebP 或 GIF。`);
        continue;
      }
      if (file.size > MAX_CLIENT_FILE_BYTES) {
        warnings.push(`“${file.name}”超过 8 MB 限制，请压缩后选择。`);
        continue;
      }

      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.add(previewUrl);
      const localId = createLocalId();
      accepted.push({
        file,
        item: {
          localId,
          file,
          previewUrl,
          status: "uploading",
          progress: 5,
          alt: file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "穿搭图片",
        },
      });
    }

    if (warnings.length > 0) {
      setNotice(warnings.join(" "));
    }
    if (accepted.length === 0) return;

    onChange((prev) => [...prev, ...accepted.map((entry) => entry.item)]);
    for (const entry of accepted) {
      void uploadSingleItem(entry.item.localId, entry.file);
    }
  }

  // 只消费一次外部带入的图片，避免重渲染或 StrictMode 造成重复上传。
  useEffect(() => {
    if (initialFilesConsumedRef.current || !initialFiles || initialFiles.length === 0) return;
    initialFilesConsumedRef.current = true;
    handleFiles(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);

  function removeItem(localId: string) {
    onChange((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target?.previewUrl && objectUrlsRef.current.has(target.previewUrl)) {
        URL.revokeObjectURL(target.previewUrl);
        objectUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  }

  function moveItem(index: number, targetIndex: number) {
    onChange((prev) => {
      if (targetIndex < 0 || targetIndex >= prev.length || index === targetIndex) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      if (!moved) return prev;
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  function retryItem(item: UploadMediaItem) {
    if (!item.file) {
      setNotice("该未完成上传的图片需要重新从本地选择。");
      return;
    }
    void uploadSingleItem(item.localId, item.file);
  }

  const lightboxItem = lightboxIndex !== null ? items[lightboxIndex] ?? null : null;

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        disabled={disabled}
        onChange={(event) => {
          if (event.target.files) {
            handleFiles(event.target.files);
          }
          event.target.value = "";
        }}
        className="sr-only"
        aria-label="从本机或相册选择穿搭图片"
      />

      {/* Preview grid + add tile */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer?.files) {
            handleFiles(event.dataTransfer.files);
          }
        }}
        className={`rounded-[20px] border-2 border-dashed p-3 transition sm:p-4 ${
          dragging
            ? "border-[#578af4] bg-[#eef6ff]/85"
            : "border-[#81bfe9]/45 bg-[#eef6ff]/45"
        }`}
      >
        {items.length === 0 ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="flex min-h-[156px] w-full flex-col items-center justify-center gap-2 rounded-[16px] bg-white/75 px-4 py-6 text-center transition hover:bg-white disabled:opacity-60"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#578af4] text-xl font-light text-white shadow-[0_10px_24px_rgba(87,138,244,0.28)]">
              +
            </div>
            <div className="text-sm font-semibold text-[#181698]">
              添加穿搭图片（支持多选 / 拖拽 / 手机相册）
            </div>
            <div className="text-xs text-[#667694]">
              默认第 1 张作为封面 · 支持 JPG / PNG / WebP / GIF · 单张不超过 8 MB，最多 {maxCount} 张
            </div>
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {items.map((item, idx) => (
              <div
                key={item.localId}
                className="group relative overflow-hidden rounded-[18px] border border-[#81bfe9]/28 bg-white/88 shadow-[0_14px_30px_-20px_rgba(24,22,152,0.16)]"
              >
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#eef6ff]/65">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.alt || `穿搭图片 ${idx + 1}`}
                      onClick={() => setLightboxIndex(idx)}
                      className="h-full w-full cursor-zoom-in object-cover"
                    />
                  ) : (
                    <CommunityMediaImage
                      src={item.uploadedUrl}
                      alt={item.alt || `穿搭图片 ${idx + 1}`}
                      onClick={() => setLightboxIndex(idx)}
                      className="h-full w-full cursor-zoom-in object-cover"
                    />
                  )}

                  {idx === 0 && (
                    <span className="absolute left-2 top-2 rounded-full bg-[#181698]/90 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                      封面
                    </span>
                  )}

                  {item.status === "uploading" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#181698]/45 px-3 text-white backdrop-blur-[2px]">
                      <span className="text-xs font-medium">上传中 {item.progress}%</span>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/30">
                        <div
                          className="h-full bg-[#578af4] transition-all"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {item.status === "error" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-rose-950/75 px-3 text-center text-white">
                      <span className="text-xs leading-snug">
                        {item.errorMessage || "上传失败"}
                      </span>
                      <button
                        type="button"
                        onClick={() => retryItem(item)}
                        className="min-h-[40px] rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
                      >
                        重试上传
                      </button>
                    </div>
                  )}
                </div>

                {/* Accessible touch-friendly card controls */}
                <div className="flex flex-wrap items-center justify-between gap-1 border-t border-[#81bfe9]/20 bg-white/90 px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => moveItem(idx, 0)}
                        className="min-h-[40px] rounded-xl px-2 text-xs font-semibold text-[#578af4] hover:bg-[#eef6ff] hover:text-[#181698]"
                        title="设为主封面"
                      >
                        设为封面
                      </button>
                    )}
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => moveItem(idx, idx - 1)}
                        className="min-h-[40px] min-w-[36px] rounded-xl px-1.5 text-xs text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                        aria-label={`前移第 ${idx + 1} 张`}
                        title="前移"
                      >
                        ←
                      </button>
                    )}
                    {idx < items.length - 1 && (
                      <button
                        type="button"
                        onClick={() => moveItem(idx, idx + 1)}
                        className="min-h-[40px] min-w-[36px] rounded-xl px-1.5 text-xs text-[#667694] hover:bg-[#eef6ff] hover:text-[#181698]"
                        aria-label={`后移第 ${idx + 1} 张`}
                        title="后移"
                      >
                        →
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.localId)}
                    className="min-h-[40px] min-w-[40px] rounded-xl px-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    aria-label={`删除第 ${idx + 1} 张图片`}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}

            {items.length < maxCount && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="flex aspect-[4/5] min-h-[140px] flex-col items-center justify-center gap-1.5 rounded-[18px] border border-dashed border-[#81bfe9]/45 bg-white/70 p-3 text-center text-xs text-[#667694] transition hover:border-[#578af4] hover:bg-white hover:text-[#181698]"
              >
                <span className="text-2xl font-light leading-none">+</span>
                <span>继续添加</span>
                <span className="text-[11px] text-[#8f9bb2]">
                  {items.length}/{maxCount}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {notice}
        </div>
      )}

      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181698]/75 p-4 backdrop-blur-sm"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-[20px] border border-[#81bfe9]/30 bg-white/95 shadow-[0_30px_70px_-20px_rgba(24,22,152,0.3)]"
            onClick={(event) => event.stopPropagation()}
          >
            {lightboxItem.previewUrl ? (
              <img
                src={lightboxItem.previewUrl}
                alt={lightboxItem.alt}
                className="max-h-[82vh] w-auto object-contain"
              />
            ) : (
              <CommunityMediaImage
                src={lightboxItem.uploadedUrl}
                alt={lightboxItem.alt}
                className="max-h-[82vh] w-auto object-contain"
              />
            )}
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="absolute right-3 top-3 min-h-[40px] rounded-full bg-[#181698]/85 px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#181698]"
            >
              关闭预览
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
