import { z } from "zod";
import type { AuthenticatedUser } from "../auth-server";
import { ApiError } from "./api-types";

const id = z.string().trim().min(1);
export const ResourceKindSchema = z.enum([
  "wardrobe_original", "garment_crop", "garment_mask", "garment_cutout",
  "outfit_cover", "outfit_canvas", "ai_generated_image", "community_image",
]);
export const ResourceAccessSchema = z.enum(["private", "authorized", "public"]);
export const ResourceStatusSchema = z.enum(["active", "expired", "revoked", "deleted"]);
export const ResourceReferenceSchema = z.strictObject({
  resourceId: id,
  version: z.number().int().positive(),
});
export const ResourceMetadataSchema = ResourceReferenceSchema.extend({
  ownerUserId: id,
  kind: ResourceKindSchema,
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  access: ResourceAccessSchema,
  status: ResourceStatusSchema,
  createdAt: z.iso.datetime(),
});
export type ResourceReference = z.infer<typeof ResourceReferenceSchema>;
export type ResourceMetadata = z.infer<typeof ResourceMetadataSchema>;
export type ResourceKind = z.infer<typeof ResourceKindSchema>;
export type ResourceAccess = z.infer<typeof ResourceAccessSchema>;
export type ResourcePurpose = "view" | "canvas" | "ai_reference" | "community_publish" | "external_publish";
export type ResourceUser = Pick<AuthenticatedUser, "uid">;

/** 仅由服务端调用C规则/资源维护域后给出决定；不允许采用前端传来的授权布尔值。 */
export type ResourcePolicy = (
  resource: Readonly<ResourceMetadata>,
  user: ResourceUser,
  purpose: ResourcePurpose,
) => boolean | Promise<boolean>;
export interface ResourceAccessContext {
  user: ResourceUser | null;
  purpose: ResourcePurpose;
  policy?: ResourcePolicy;
}

export async function canAccessResource(
  resource: ResourceMetadata,
  context: ResourceAccessContext,
): Promise<boolean> {
  if (resource.status !== "active") return false;
  if (resource.access === "public" && context.purpose === "view") return true;
  if (!context.user?.uid) return false;
  const owner = context.user.uid === resource.ownerUserId;
  if (resource.access === "private" && !owner) return false;
  if (owner && ["view", "canvas"].includes(context.purpose)) return true;
  // 看图、AI参考和公开/外发是不同权利；所有发布用途均须域策略明确授权。
  return context.policy ? await context.policy(resource, context.user, context.purpose) === true : false;
}

export async function assertResourceAccess(
  resource: ResourceMetadata,
  context: ResourceAccessContext,
): Promise<void> {
  if (resource.status !== "active") throw new ApiError("RESOURCE_UNAVAILABLE");
  if (!await canAccessResource(resource, context)) throw new ApiError("FORBIDDEN");
}

export interface StorageWriteInput {
  kind: ResourceKind;
  mediaType: ResourceMetadata["mediaType"];
  /** 默认私有；公开/授权资源需policy批准，由C/本域决定。 */
  access?: ResourceAccess;
  bytes: Uint8Array;
}
export interface StorageWriteResult {
  mode: "mock" | "real";
  persisted: boolean;
  resource: ResourceMetadata;
}
export interface StorageReadResult {
  mode: "mock" | "real";
  resource: ResourceMetadata;
  bytes: Uint8Array;
}

/** 不规定供应商、桶名或业务表；实现必须先验证身份/归属/权限再读写。 */
export interface StorageAdapter {
  readonly mode: "mock" | "real";
  put(input: StorageWriteInput, context: ResourceAccessContext): Promise<StorageWriteResult>;
  read(reference: ResourceReference, context: ResourceAccessContext): Promise<StorageReadResult>;
  remove(reference: ResourceReference, user: ResourceUser): Promise<void>;
}
