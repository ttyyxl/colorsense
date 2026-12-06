import type { WardrobeItem } from "./wardrobe-types";
import type { OutfitHistoryRecord } from "./outfit-types";
import { findVirtualScheme, type VirtualScheme } from "./create-workbench";
import type { DraftMaterial } from "./creation-draft-schema";

/**
 * 创作工作台当前选中的素材。类型从 ManualComposer 下沉到这里，
 * 让草稿序列化（纯函数）与组件共享同一份定义，避免循环依赖。
 */
export type CreateMaterial =
  | { kind: "none" }
  | { kind: "wardrobe"; item: WardrobeItem }
  | { kind: "upload"; url: string; name: string }
  | { kind: "virtual"; scheme: VirtualScheme }
  | { kind: "outfit"; record: OutfitHistoryRecord; lookIndex: number };

/**
 * 把工作台素材序列化为可持久化的 DraftMaterial。
 *
 * - 衣橱 / 虚拟 / 穿搭方案只保存引用（id），载入时再解析还原。
 * - 手动上传的原图（File / object URL）无法跨会话恢复，只保留文件名，
 *   载入草稿时提示用户重新上传。
 */
export function materialToDraft(material: CreateMaterial): DraftMaterial {
  switch (material.kind) {
    case "wardrobe":
      return {
        kind: "wardrobe",
        itemId: material.item.id,
        name: material.item.name,
        imageUrl: material.item.imageUrl,
      };
    case "upload":
      return { kind: "upload", name: material.name };
    case "virtual":
      return { kind: "virtual", schemeId: material.scheme.id };
    case "outfit":
      return { kind: "outfit", outfitId: material.record.id, lookIndex: material.lookIndex };
    default:
      return { kind: "none" };
  }
}

/**
 * 把草稿中的素材还原为工作台可用的 CreateMaterial。
 *
 * 衣橱 / 穿搭方案只保存了引用，还原出的是「占位对象」：
 * - 衣橱单品：预览用 id/name/imageUrl 足够，选中态按 id 匹配衣橱列表。
 * - 穿搭方案：looks 为空，预览会回退到默认文案，提示用户重新选择。
 * - 虚拟方案：若 schemeId 已失效，回退为 none。
 * - 上传素材：url 为空字符串，UI 需提示重新上传（见 ManualComposer 预览）。
 */
export function draftToMaterial(draft: DraftMaterial): CreateMaterial {
  switch (draft.kind) {
    case "wardrobe": {
      const item = { id: draft.itemId, name: draft.name, imageUrl: draft.imageUrl } as unknown as WardrobeItem;
      return { kind: "wardrobe", item };
    }
    case "upload":
      return { kind: "upload", url: "", name: draft.name };
    case "virtual": {
      const scheme = findVirtualScheme(draft.schemeId);
      return scheme ? { kind: "virtual", scheme } : { kind: "none" };
    }
    case "outfit": {
      const record = {
        id: draft.outfitId,
        imageUrl: null,
        result: { looks: [] },
      } as unknown as OutfitHistoryRecord;
      return { kind: "outfit", record, lookIndex: draft.lookIndex };
    }
    default:
      return { kind: "none" };
  }
}
