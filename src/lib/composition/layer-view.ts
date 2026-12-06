import type { WardrobeAssetMock } from "../shared/compositions";
import type { CanvasItem } from "./editor";

/** 只投影现有文档；不持有第二份图层状态。列表由前至后排列。 */
export function layerEntries(items: readonly CanvasItem[], assets: readonly WardrobeAssetMock[]) {
  const byId = new Map(assets.map((asset) => [asset.itemId, asset]));
  return [...items].sort((a, b) => b.zIndex - a.zIndex).flatMap((item) => {
    const asset = byId.get(item.itemId);
    return asset ? [{ item, asset }] : [];
  });
}
