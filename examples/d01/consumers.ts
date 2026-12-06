import { ApiError } from "../../src/lib/shared/api-types";
import { assertResourceOwner } from "../../src/lib/shared/ownership";
import {
  OutfitCompositionSchema, CompositionPublicationSnapshotSchema, ChannelResultEventSchema,
  type CompositionPublicationSnapshot,
} from "../../src/lib/shared/compositions";
import type { ResourceUser } from "../../src/lib/shared/resources";

/** B可直接用Mock JSON.data预演；这里只验证交接，不调用B的生图服务。 */
export function consumeCompositionForB(input: unknown, user: ResourceUser, expectedVersion: number) {
  const composition = OutfitCompositionSchema.parse(input);
  assertResourceOwner(user, composition.ownerUserId);
  if (composition.status !== "active") throw new ApiError("RESOURCE_UNAVAILABLE");
  if (composition.version !== expectedVersion) throw new ApiError("CONFLICT");
  return {
    composition,
    missingItemIds: composition.items.filter((item) => item.resourceId === null).map((item) => item.itemId),
    // 这些引用仍须A/资源Adapter实时重验；不是已授权/已上传的证明。
    resourceIds: composition.items.flatMap((item) => item.resourceId ? [item.resourceId] : []),
  };
}

/** D构建最小作品快照；不创建C帖子、不决定审核状态或公开权限。 */
export function buildPublicationSnapshot(
  input: unknown, user: ResourceUser, createdAt: string,
): CompositionPublicationSnapshot {
  const composition = OutfitCompositionSchema.parse(input);
  assertResourceOwner(user, composition.ownerUserId);
  if (composition.status !== "active") throw new ApiError("RESOURCE_UNAVAILABLE");
  return CompositionPublicationSnapshotSchema.parse({
    compositionId: composition.compositionId, ownerUserId: composition.ownerUserId,
    title: composition.name, coverResourceId: composition.coverResourceId,
    previewResourceId: composition.previewResourceId,
    itemsSummary: composition.items.map(({ itemId, category, ownership }) => ({ itemId, category, ownership })),
    compositionVersion: composition.version, source: "D_COMPOSITION", createdAt,
  });
}

/** C在其服务端验证本人后接收，接着仍由C校验素材/审核/创建帖子。 */
export function consumeSnapshotForC(input: unknown, user: ResourceUser) {
  const snapshot = CompositionPublicationSnapshotSchema.parse(input);
  assertResourceOwner(user, snapshot.ownerUserId);
  return snapshot;
}

/** C10只消费授权外部指标；publicationId是D外部分发ID，不是C帖子ID。 */
export function consumeChannelResultForC(input: unknown, user: ResourceUser) {
  const event = ChannelResultEventSchema.parse(input);
  assertResourceOwner(user, event.userId);
  return event;
}
