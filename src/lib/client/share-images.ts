/** 辅助发布共用的图片读取与下载工具。 */

export const SHARE_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const SHARE_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** 读取图片地址为 File；格式或大小不符合社区/平台要求时抛出可读错误。 */
export async function fetchImageFile(url: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("图片读取失败，请重新选择素材后再试。");
  const blob = await response.blob();
  const mime = (blob.type || response.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!SHARE_IMAGE_MIME.has(mime)) throw new Error("图片格式不支持，仅支持 JPG、PNG、WebP 或 GIF。");
  if (blob.size > SHARE_IMAGE_MAX_BYTES) throw new Error("图片超过 8 MB，请压缩后再试。");
  const ext = mime.split("/")[1] || "jpg";
  return new File([blob], `colorsense-share.${ext}`, { type: mime });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** 批量下载为 zip，避免浏览器拦截连续多次下载。 */
export async function downloadImagesAsZip(files: File[], zipName = "colorsense-images.zip"): Promise<void> {
  if (files.length === 0) return;
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const usedNames = new Set<string>();
  files.forEach((file, index) => {
    const ext = file.name.split(".").pop() || "jpg";
    let name = `image-${index + 1}.${ext}`;
    while (usedNames.has(name)) name = `image-${index + 1}-${usedNames.size + 1}.${ext}`;
    usedNames.add(name);
    zip.file(name, file);
  });
  const blob = await zip.generateAsync({ type: "blob" });
  triggerBlobDownload(blob, zipName);
}
