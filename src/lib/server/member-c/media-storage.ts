import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Metadata as SharpMetadata } from "sharp";
import { MemberCError } from "@/lib/server/member-c/errors";

export const MAX_COMMUNITY_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_COMMUNITY_IMAGE_DIMENSION = 8000;

export const ALLOWED_COMMUNITY_IMAGE_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export type AllowedCommunityImageMime = (typeof ALLOWED_COMMUNITY_IMAGE_MIMES)[number];
export type AllowedImageFormat = "jpeg" | "png" | "webp" | "gif";
export type CommunityMediaStorageMode = "local_dev_only" | "external";

export interface CommunityMediaAssetMeta {
  id: string;
  ownerUid: string;
  mimeType: AllowedCommunityImageMime;
  extension: ".jpg" | ".png" | ".webp" | ".gif";
  sizeBytes: number;
  width: number;
  height: number;
  storageMode: CommunityMediaStorageMode;
  createdAt: string;
}

export interface SanitizedImagePayload {
  buffer: Buffer;
  mimeType: AllowedCommunityImageMime;
  extension: ".jpg" | ".png" | ".webp" | ".gif";
  width: number;
  height: number;
  sizeBytes: number;
}

export interface CommunityMediaStorageAdapter {
  readonly storageMode: CommunityMediaStorageMode;
  putObject(params: {
    assetId: string;
    ownerUid: string;
    payload: SanitizedImagePayload;
  }): Promise<CommunityMediaAssetMeta>;
  getObject(assetId: string): Promise<{ meta: CommunityMediaAssetMeta; buffer: Buffer } | null>;
  deleteObject(assetId: string): Promise<boolean>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidCommunityMediaId(id: string): boolean {
  return UUID_REGEX.test(id.trim());
}

export function extractCommunityMediaIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.startsWith("/api/community/media/")) {
    return null;
  }
  const rest = trimmed.slice("/api/community/media/".length).split("?")[0]?.split("#")[0] ?? "";
  return isValidCommunityMediaId(rest) ? rest.toLowerCase() : null;
}

const FORMAT_META: Record<
  AllowedImageFormat,
  { mimeType: AllowedCommunityImageMime; extension: ".jpg" | ".png" | ".webp" | ".gif" }
> = {
  jpeg: { mimeType: "image/jpeg", extension: ".jpg" },
  png: { mimeType: "image/png", extension: ".png" },
  webp: { mimeType: "image/webp", extension: ".webp" },
  gif: { mimeType: "image/gif", extension: ".gif" },
};

function detectImageSignature(buffer: Buffer): AllowedImageFormat | null {
  if (buffer.length < 12) {
    return null;
  }

  // Reject SVG / XML / HTML payloads masquerading as image uploads.
  const headText = buffer.subarray(0, Math.min(buffer.length, 256)).toString("utf8").trimStart().toLowerCase();
  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype") ||
    headText.startsWith("<html") ||
    headText.startsWith("<script")
  ) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // GIF: GIF87a / GIF89a
  const gifSig = buffer.subarray(0, 6).toString("ascii");
  if (gifSig === "GIF87a" || gifSig === "GIF89a") {
    return "gif";
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

export async function validateAndSanitizeImageBuffer(
  inputBuffer: Buffer,
  declaredMime?: string | null,
): Promise<SanitizedImagePayload> {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new MemberCError(400, "EMPTY_MEDIA_FILE", "请选择有效的图片文件后再上传。");
  }
  if (inputBuffer.length > MAX_COMMUNITY_IMAGE_BYTES) {
    throw new MemberCError(413, "MEDIA_TOO_LARGE", "单张图片大小不能超过 8 MB。");
  }

  if (declaredMime && declaredMime.trim().toLowerCase() === "image/svg+xml") {
    throw new MemberCError(400, "UNSUPPORTED_MEDIA_TYPE", "出于安全限制，暂不支持 SVG 矢量图，请上传 JPG、PNG、WebP 或 GIF。");
  }

  const detected = detectImageSignature(inputBuffer);
  if (!detected) {
    throw new MemberCError(400, "UNSUPPORTED_MEDIA_TYPE", "文件格式不受支持或已损坏，仅支持 JPG、PNG、WebP 或 GIF 图片。");
  }

  let metadata: SharpMetadata;
  try {
    metadata = await sharp(inputBuffer, {
      animated: detected === "gif",
      limitInputPixels: 40_000_000,
    }).metadata();
  } catch {
    throw new MemberCError(400, "INVALID_IMAGE_FILE", "图片解析失败，请确认文件未损坏后重试。");
  }

  if (
    metadata.format !== detected ||
    !metadata.width ||
    !metadata.height ||
    metadata.width <= 0 ||
    metadata.height <= 0
  ) {
    throw new MemberCError(400, "INVALID_IMAGE_FILE", "图片尺寸或内容异常，仅支持真实 JPG、PNG、WebP 或 GIF 图片。");
  }

  if (
    metadata.width > MAX_COMMUNITY_IMAGE_DIMENSION ||
    metadata.height > MAX_COMMUNITY_IMAGE_DIMENSION
  ) {
    throw new MemberCError(
      400,
      "IMAGE_DIMENSION_TOO_LARGE",
      `图片分辨率过高（最大支持 ${MAX_COMMUNITY_IMAGE_DIMENSION}x${MAX_COMMUNITY_IMAGE_DIMENSION}）。`,
    );
  }

  // Re-encode without `.withMetadata()` so EXIF GPS/device tags and embedded comments are stripped.
  let sanitizedBuffer: Buffer;
  try {
    if (detected === "jpeg") {
      sanitizedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
    } else if (detected === "png") {
      sanitizedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .png({ compressionLevel: 9 })
        .toBuffer();
    } else if (detected === "webp") {
      sanitizedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .webp({ quality: 88 })
        .toBuffer();
    } else {
      sanitizedBuffer = await sharp(inputBuffer, { animated: true, limitInputPixels: 40_000_000 })
        .gif()
        .toBuffer();
    }
  } catch {
    throw new MemberCError(400, "IMAGE_PROCESSING_FAILED", "图片转码失败，请换一张图片重试。");
  }

  if (sanitizedBuffer.length > MAX_COMMUNITY_IMAGE_BYTES) {
    throw new MemberCError(413, "MEDIA_TOO_LARGE", "处理后的图片仍超过 8 MB，请适当压缩后再上传。");
  }

  const outMeta = await sharp(sanitizedBuffer, { animated: detected === "gif" }).metadata();
  const formatMeta = FORMAT_META[detected];

  return {
    buffer: sanitizedBuffer,
    mimeType: formatMeta.mimeType,
    extension: formatMeta.extension,
    width: outMeta.width ?? metadata.width,
    height: outMeta.height ?? metadata.height,
    sizeBytes: sanitizedBuffer.length,
  };
}

/**
 * Local development-only disk adapter storing community media OUTSIDE `public/`
 * (`<cwd>/uploads/community-media`) so unapproved/pending media cannot be bypassed
 * via static file routes.
 *
 * NOTE: Not suitable for multi-instance production persistence; designed as a thin
 * adapter to be replaced cleanly once Member D's K02/K03 public asset service lands.
 */
export class LocalDevCommunityMediaStorageAdapter implements CommunityMediaStorageAdapter {
  readonly storageMode = "local_dev_only" as const;
  private readonly resolvedRoot: string;

  constructor(rootDir?: string) {
    this.resolvedRoot = path.resolve(rootDir ?? path.join(process.cwd(), "uploads", "community-media"));
  }

  private resolveSafePaths(assetId: string): { dataPath: string; metaPath: string } {
    if (!isValidCommunityMediaId(assetId)) {
      throw new MemberCError(400, "INVALID_MEDIA_ID", "无效的媒体资源标识。");
    }
    const normalizedId = assetId.trim().toLowerCase();
    const dataPath = path.resolve(this.resolvedRoot, `${normalizedId}.bin`);
    const metaPath = path.resolve(this.resolvedRoot, `${normalizedId}.meta.json`);
    if (
      !dataPath.startsWith(`${this.resolvedRoot}${path.sep}`) ||
      !metaPath.startsWith(`${this.resolvedRoot}${path.sep}`)
    ) {
      throw new MemberCError(400, "INVALID_MEDIA_ID", "非法的媒体存储路径。");
    }
    return { dataPath, metaPath };
  }

  async putObject(params: {
    assetId: string;
    ownerUid: string;
    payload: SanitizedImagePayload;
  }): Promise<CommunityMediaAssetMeta> {
    const normalizedId = (params.assetId || randomUUID()).trim().toLowerCase();
    const { dataPath, metaPath } = this.resolveSafePaths(normalizedId);
    await mkdir(this.resolvedRoot, { recursive: true });

    const meta: CommunityMediaAssetMeta = {
      id: normalizedId,
      ownerUid: params.ownerUid,
      mimeType: params.payload.mimeType,
      extension: params.payload.extension,
      sizeBytes: params.payload.sizeBytes,
      width: params.payload.width,
      height: params.payload.height,
      storageMode: this.storageMode,
      createdAt: new Date().toISOString(),
    };

    await writeFile(dataPath, params.payload.buffer);
    await writeFile(metaPath, JSON.stringify(meta, null, 2), "utf8");
    return meta;
  }

  async getObject(assetId: string): Promise<{ meta: CommunityMediaAssetMeta; buffer: Buffer } | null> {
    if (!isValidCommunityMediaId(assetId)) {
      return null;
    }
    const { dataPath, metaPath } = this.resolveSafePaths(assetId);
    try {
      await stat(dataPath);
      await stat(metaPath);
      const [buffer, metaRaw] = await Promise.all([readFile(dataPath), readFile(metaPath, "utf8")]);
      const meta = JSON.parse(metaRaw) as CommunityMediaAssetMeta;
      return { meta, buffer };
    } catch {
      return null;
    }
  }

  async deleteObject(assetId: string): Promise<boolean> {
    if (!isValidCommunityMediaId(assetId)) {
      return false;
    }
    const { dataPath, metaPath } = this.resolveSafePaths(assetId);
    let deleted = false;
    for (const target of [dataPath, metaPath]) {
      try {
        await unlink(target);
        deleted = true;
      } catch {
        // Ignore missing files.
      }
    }
    return deleted;
  }
}

const globalMediaKey = "__colorSenseMemberCMediaStorageAdapter__" as const;

type GlobalWithMediaStorage = typeof globalThis & {
  [globalMediaKey]?: CommunityMediaStorageAdapter | null;
};

const defaultAdapter = new LocalDevCommunityMediaStorageAdapter();

export function getCommunityMediaStorage(): CommunityMediaStorageAdapter {
  const override = (globalThis as GlobalWithMediaStorage)[globalMediaKey];
  return override ?? defaultAdapter;
}

export function setTestCommunityMediaStorage(adapter: CommunityMediaStorageAdapter | null): void {
  (globalThis as GlobalWithMediaStorage)[globalMediaKey] = adapter;
}
