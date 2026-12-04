import { randomUUID } from "node:crypto";
import { ApiError } from "./api-types";
import { assertResourceOwner } from "./ownership";
import {
  assertResourceAccess, ResourceMetadataSchema, ResourceReferenceSchema,
  type ResourceMetadata, type ResourceReference, type ResourceAccessContext, type ResourceUser,
  type StorageAdapter, type StorageWriteInput, type StorageWriteResult, type StorageReadResult,
} from "./resources";

/** 显式实例化的内存联调工具，不上传/落盘、不生成URL，不允许生产环境使用。 */
export class MockStorageAdapter implements StorageAdapter {
  readonly mode = "mock" as const;
  private readonly records = new Map<string, { resource: ResourceMetadata; bytes: Uint8Array }>();

  private assertMockEnvironment(): void {
    if (process.env.NODE_ENV === "production") throw new ApiError("RESOURCE_UNAVAILABLE");
  }

  async put(input: StorageWriteInput, context: ResourceAccessContext): Promise<StorageWriteResult> {
    this.assertMockEnvironment();
    if (!context.user?.uid) throw new ApiError("AUTH_REQUIRED");
    const resource = ResourceMetadataSchema.safeParse({
      resourceId: "mock-resource-" + randomUUID(),
      ownerUserId: context.user.uid,
      kind: input.kind, mediaType: input.mediaType, access: input.access ?? "private",
      version: 1, status: "active", createdAt: new Date().toISOString(),
    });
    if (!resource.success || !(input.bytes instanceof Uint8Array) || input.bytes.length === 0) {
      throw new ApiError("VALIDATION_ERROR");
    }
    if (resource.data.access !== "private") {
      // Mock也不能自行决定公开；授权资源创建仍由本域/C策略许可。
      if (!context.policy || await context.policy(structuredClone(resource.data), context.user, "community_publish") !== true) {
        throw new ApiError("FORBIDDEN");
      }
    }
    this.records.set(resource.data.resourceId, { resource: resource.data, bytes: input.bytes.slice() });
    return { mode: "mock", persisted: false, resource: structuredClone(resource.data) };
  }

  private get(reference: ResourceReference) {
    if (!ResourceReferenceSchema.safeParse({
      resourceId: reference?.resourceId, version: reference?.version,
    }).success) throw new ApiError("VALIDATION_ERROR");
    const record = this.records.get(reference.resourceId);
    if (!record) throw new ApiError("NOT_FOUND");
    return record;
  }

  async read(reference: ResourceReference, context: ResourceAccessContext): Promise<StorageReadResult> {
    this.assertMockEnvironment();
    const record = this.get(reference);
    await assertResourceAccess(structuredClone(record.resource), context);
    // 策略异步查询期间可能发生删除，授权完成后重新检查当前状态。
    if (record.resource.status !== "active") throw new ApiError("RESOURCE_UNAVAILABLE");
    if (reference.version !== record.resource.version) throw new ApiError("CONFLICT");
    return { mode: "mock", resource: structuredClone(record.resource), bytes: record.bytes.slice() };
  }

  async remove(reference: ResourceReference, user: ResourceUser): Promise<void> {
    this.assertMockEnvironment();
    const record = this.get(reference);
    assertResourceOwner(user, record.resource.ownerUserId);
    // 删除重放无副作用；资源保留tombstone，旧引用仍可显示“缺失”。
    if (record.resource.status === "deleted") return;
    if (record.resource.version !== reference.version) throw new ApiError("CONFLICT");
    record.resource = { ...record.resource, status: "deleted", version: record.resource.version + 1 };
    record.bytes = new Uint8Array();
  }
}
