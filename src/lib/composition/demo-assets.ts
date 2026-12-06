import { z } from "zod";
import original from "../../../mocks/d01/wardrobe-assets.json";
import additional from "../../../mocks/d02/wardrobe-assets.json";
import images from "../../../mocks/d02/images.json";
import { WardrobeAssetMockSchema, type WardrobeAssetMock } from "../shared/compositions";

export interface GarmentVisual {
  src: string;
  transparent: boolean;
}
export interface WardrobeSnapshot {
  mode: "demo" | "live";
  ownerUserId: string;
  assets: readonly WardrobeAssetMock[];
  visuals: Readonly<Record<string, GarmentVisual>>;
}
/** 创作器只依赖此接口。A正式契约就绪后替换Provider，不改组件选择/画布逻辑。 */
export interface WardrobeProvider {
  load(signal: AbortSignal): Promise<WardrobeSnapshot>;
}

export const demoWardrobeProvider: WardrobeProvider = {
  async load(signal) {
    signal.throwIfAborted();
    const assets = z.array(WardrobeAssetMockSchema).parse([...original.data, ...additional.data]);
    const visuals = z.record(z.string(), z.strictObject({
      src: z.string().startsWith("/mock/d02/"),
      transparent: z.boolean(),
    })).parse(images.data);
    const ownerUserId = original.data[0].ownerUserId;
    if (assets.some((asset) => asset.ownerUserId !== ownerUserId)) throw new Error("Invalid demo asset ownership");
    return { mode: "demo", ownerUserId, assets, visuals };
  },
};
