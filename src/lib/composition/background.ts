export const MAX_BACKGROUND_BYTES = 8 * 1024 * 1024;
export function validateBackgroundFile(file: Pick<File, "type" | "size">): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "请选择JPG、JPEG、PNG或WebP图片。";
  if (file.size <= 0 || file.size > MAX_BACKGROUND_BYTES) return "背景图片需大于0且不超过8MB。";
  return null;
}

/** 每次激活一个File创建一次预览；历史只保存File，不依赖已释放的URL。 */
export function createBackgroundPreview(file: File, api: Pick<typeof URL, "createObjectURL" | "revokeObjectURL"> = URL) {
  const url = api.createObjectURL(file);
  let disposed = false;
  return {
    url,
    dispose() {
      if (!disposed) api.revokeObjectURL(url);
      disposed = true;
    },
  };
}
