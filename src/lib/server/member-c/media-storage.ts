import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Metadata as SharpMetadata } from "sharp";
import { MemberCError } from "@/lib/server/member-c/errors";
import { createCommunityResourceService, type StoredResource } from "@/lib/server/resources";
import { EXTENSIONS } from "@/lib/server/resources/types";
import { ApiError } from "@/lib/shared/api-types";

export const MAX_COMMUNITY_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_COMMUNITY_IMAGE_DIMENSION = 8000;
export const MAX_COMMUNITY_IMAGE_LONG_EDGE = 2048;
export const TARGET_COMMUNITY_JPEG_MAX_BYTES = 1_536 * 1024;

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
  lifecycleState?: "uploading" | "ready" | "failed" | "deleting" | "deleted";
  resourceStatus?: "active" | "expired" | "revoked" | "deleted";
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
  getMetadata(
    assetId: string,
    options?: { includeInactive?: boolean },
  ): Promise<CommunityMediaAssetMeta | null>;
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
  // Static images are scaled down proportionally so the longest edge does not exceed 2048px (never upscaled).
  const resizeOptions = {
    width: MAX_COMMUNITY_IMAGE_LONG_EDGE,
    height: MAX_COMMUNITY_IMAGE_LONG_EDGE,
    fit: "inside" as const,
    withoutEnlargement: true,
  };

  let sanitizedBuffer: Buffer;
  try {
    if (detected === "jpeg") {
      const encodeJpeg = (quality: number) =>
        sharp(inputBuffer, { limitInputPixels: 40_000_000 })
          .rotate()
          .resize(resizeOptions)
          .jpeg({ quality, mozjpeg: true, progressive: true })
          .toBuffer();

      sanitizedBuffer = await encodeJpeg(84);
      if (sanitizedBuffer.length > TARGET_COMMUNITY_JPEG_MAX_BYTES) {
        sanitizedBuffer = await encodeJpeg(82);
      }
    } else if (detected === "png") {
      sanitizedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(resizeOptions)
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toBuffer();
    } else if (detected === "webp") {
      sanitizedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(resizeOptions)
        .webp({ quality: 84 })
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

  async getMetadata(
    assetId: string,
    _options?: { includeInactive?: boolean },
  ): Promise<CommunityMediaAssetMeta | null> {
    if (!isValidCommunityMediaId(assetId)) {
      return null;
    }
    const { metaPath } = this.resolveSafePaths(assetId);
    try {
      await stat(metaPath);
      const metaRaw = await readFile(metaPath, "utf8");
      return JSON.parse(metaRaw) as CommunityMediaAssetMeta;
    } catch {
      return null;
    }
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

export type CommunityResourceService = ReturnType<typeof createCommunityResourceService>;

function toCommunityMediaMeta(row: StoredResource): CommunityMediaAssetMeta {
  return {
    id: row.resourceId,
    ownerUid: row.ownerUserId,
    mimeType: row.mediaType,
    extension: EXTENSIONS[row.mediaType],
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    storageMode: "external",
    createdAt: row.createdAt,
    lifecycleState: row.state,
    resourceStatus: row.status,
  };
}

function mapK03Error(error: unknown, options: { allowForbiddenTo403: boolean }): MemberCError {
  if (error instanceof MemberCError) {
    return error;
  }
  if (error instanceof ApiError) {
    switch (error.code) {
      case "VALIDATION_ERROR":
        return new MemberCError(400, "INVALID_MEDIA_PAYLOAD", "媒体参数或图片格式不合法。");
      case "AUTH_REQUIRED":
        return new MemberCError(401, "UNAUTHORIZED", "请先登录后再操作媒体资源。");
      case "FORBIDDEN":
        if (options.allowForbiddenTo403) {
          return new MemberCError(403, "MEDIA_FORBIDDEN", "无权操作该社区媒体资源。");
        }
        return new MemberCError(404, "MEDIA_NOT_FOUND", "图片资源不存在或已被移除。");
      case "NOT_FOUND":
        return new MemberCError(404, "MEDIA_NOT_FOUND", "图片资源不存在或已被移除。");
      case "CONFLICT":
        return new MemberCError(409, "MEDIA_CONFLICT", "媒体资源版本或状态冲突，请稍后重试。");
      case "RESOURCE_UNAVAILABLE":
        return new MemberCError(
          503,
          "MEDIA_STORAGE_UNAVAILABLE",
          "社区媒体存储服务尚未就绪或暂时不可用，请稍后重试。",
        );
      case "UPSTREAM_TIMEOUT":
        return new MemberCError(504, "MEDIA_STORAGE_TIMEOUT", "社区媒体存储服务响应超时，请稍后重试。");
      case "UPSTREAM_ERROR":
      default:
        return new MemberCError(502, "MEDIA_STORAGE_ERROR", "社区媒体存储服务暂时异常，请稍后重试。");
    }
  }
  return new MemberCError(
    503,
    "MEDIA_STORAGE_UNAVAILABLE",
    "社区媒体存储服务尚未就绪或暂时不可用，请稍后重试。",
  );
}

function isLegacyLocalReadFallbackEnabled(): boolean {
  return process.env.COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK?.trim() === "true";
}

/**
 * Production-ready community media adapter backed by Member D's K02/K03
 * `createCommunityResourceService()` (`cs_resources` + private CloudBase bucket).
 *
 * Fails closed (503 MEDIA_STORAGE_UNAVAILABLE) if K02/K03 env/migration is not ready.
 */
export class K03CommunityMediaStorageAdapter implements CommunityMediaStorageAdapter {
  readonly storageMode = "external" as const;
  private readonly serviceOrFactory?: CommunityResourceService | (() => CommunityResourceService);
  private readonly legacyLocalAdapter: LocalDevCommunityMediaStorageAdapter;

  constructor(options?: {
    service?: CommunityResourceService | (() => CommunityResourceService);
    legacyLocalAdapter?: LocalDevCommunityMediaStorageAdapter;
  }) {
    this.serviceOrFactory = options?.service;
    this.legacyLocalAdapter = options?.legacyLocalAdapter ?? new LocalDevCommunityMediaStorageAdapter();
  }

  private resolveService(): CommunityResourceService {
    try {
      if (typeof this.serviceOrFactory === "function") {
        return this.serviceOrFactory();
      }
      if (this.serviceOrFactory) {
        return this.serviceOrFactory;
      }
      return createCommunityResourceService();
    } catch (error) {
      throw mapK03Error(error, { allowForbiddenTo403: true });
    }
  }

  async putObject(params: {
    assetId: string;
    ownerUid: string;
    payload: SanitizedImagePayload;
  }): Promise<CommunityMediaAssetMeta> {
    const service = this.resolveService();
    const normalizedId = (params.assetId || randomUUID()).trim().toLowerCase();
    if (!isValidCommunityMediaId(normalizedId)) {
      throw new MemberCError(400, "INVALID_MEDIA_ID", "无效的媒体资源标识。");
    }
    try {
      const row = await service.put({
        resourceId: normalizedId,
        ownerUid: params.ownerUid,
        bytes: new Uint8Array(params.payload.buffer),
        mimeType: params.payload.mimeType,
      });
      return toCommunityMediaMeta(row);
    } catch (error) {
      throw mapK03Error(error, { allowForbiddenTo403: true });
    }
  }

  async getMetadata(
    assetId: string,
    options?: { includeInactive?: boolean },
  ): Promise<CommunityMediaAssetMeta | null> {
    // Resolve K03 service outside the NOT_FOUND/FORBIDDEN null-mapping block so missing env fails closed with 503.
    const service = this.resolveService();
    if (!isValidCommunityMediaId(assetId)) {
      return null;
    }
    const normalizedId = assetId.trim().toLowerCase();
    try {
      const row = await service.getMetadata(normalizedId);
      if (!options?.includeInactive && (row.status !== "active" || row.state !== "ready")) {
        return null;
      }
      return toCommunityMediaMeta(row);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "FORBIDDEN") {
          return null;
        }
        if (error.code === "NOT_FOUND") {
          if (isLegacyLocalReadFallbackEnabled()) {
            return this.legacyLocalAdapter.getMetadata(normalizedId, options);
          }
          return null;
        }
      }
      throw mapK03Error(error, { allowForbiddenTo403: false });
    }
  }

  async getObject(assetId: string): Promise<{ meta: CommunityMediaAssetMeta; buffer: Buffer } | null> {
    const service = this.resolveService();
    if (!isValidCommunityMediaId(assetId)) {
      return null;
    }
    const normalizedId = assetId.trim().toLowerCase();

    let row: StoredResource;
    try {
      row = await service.getMetadata(normalizedId);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "FORBIDDEN") {
          return null;
        }
        if (error.code === "NOT_FOUND") {
          if (isLegacyLocalReadFallbackEnabled()) {
            return this.legacyLocalAdapter.getObject(normalizedId);
          }
          return null;
        }
      }
      throw mapK03Error(error, { allowForbiddenTo403: false });
    }

    if (row.status !== "active" || row.state !== "ready") {
      return null;
    }

    try {
      const loaded = await service.read(normalizedId);
      return {
        meta: toCommunityMediaMeta(loaded.resource),
        buffer: Buffer.from(loaded.bytes),
      };
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN") {
          return null;
        }
        if (error.code === "RESOURCE_UNAVAILABLE") {
          const current = await service.getMetadata(normalizedId).catch(() => null);
          if (current && (current.status !== "active" || current.state !== "ready")) {
            return null;
          }
          throw new MemberCError(
            503,
            "MEDIA_STORAGE_UNAVAILABLE",
            "社区媒体存储服务尚未就绪或暂时不可用，请稍后重试。",
          );
        }
      }
      throw mapK03Error(error, { allowForbiddenTo403: false });
    }
  }

  async deleteObject(assetId: string): Promise<boolean> {
    const service = this.resolveService();
    if (!isValidCommunityMediaId(assetId)) {
      return false;
    }
    const normalizedId = assetId.trim().toLowerCase();
    try {
      await service.remove(normalizedId);
      return true;
    } catch (error) {
      if (error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")) {
        return false;
      }
      throw mapK03Error(error, { allowForbiddenTo403: false });
    }
  }
}

const globalMediaKey = "__colorSenseMemberCMediaStorageAdapter__" as const;

type GlobalWithMediaStorage = typeof globalThis & {
  [globalMediaKey]?: CommunityMediaStorageAdapter | null;
};

const localDevAdapter = new LocalDevCommunityMediaStorageAdapter();
const k03Adapter = new K03CommunityMediaStorageAdapter({ legacyLocalAdapter: localDevAdapter });

export function getCommunityMediaStorage(): CommunityMediaStorageAdapter {
  const override = (globalThis as GlobalWithMediaStorage)[globalMediaKey];
  if (override) {
    return override;
  }
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.COMMUNITY_MEDIA_STORAGE_MODE?.trim() === "local_dev_only"
  ) {
    return localDevAdapter;
  }
  return k03Adapter;
}

export function setTestCommunityMediaStorage(adapter: CommunityMediaStorageAdapter | null): void {
  (globalThis as GlobalWithMediaStorage)[globalMediaKey] = adapter;
}
