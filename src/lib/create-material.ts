import type { WardrobeItem } from "./wardrobe-types";
import type { OutfitHistoryRecord } from "./outfit-types";
import { findVirtualScheme, type VirtualScheme } from "./create-workbench";
import type { DraftMaterial } from "./creation-draft-schema";

/**
 * 创作工作台当前选中的素材（支持多选，最多 MAX_MATERIAL_COUNT 个）。
 * 类型从 ManualComposer 下沉到这里，让草稿序列化（纯函数）与组件共享同一份定义。
 */
export const MAX_MATERIAL_COUNT = 9;

export interface MaterialUpload {
  /** 本地预览地址（object URL）；草稿恢复后为空字符串，需重新上传。 */
  url: string;
  name: string;
}

export type CreateMaterial =
  | { kind: "none" }
  | { kind: "wardrobe"; items: WardrobeItem[] }
  | { kind: "upload"; files: MaterialUpload[] }
  | { kind: "virtual"; schemes: VirtualScheme[] }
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
      if (material.items.length === 0) return { kind: "none" };
      return {
        kind: "wardrobe",
        items: material.items.map((item) => ({
          itemId: item.id,
          name: item.name,
          imageUrl: item.imageUrl,
        })),
      };
    case "upload":
      if (material.files.length === 0) return { kind: "none" };
      return { kind: "upload", files: material.files.map((file) => ({ name: file.name })) };
    case "virtual":
      if (material.schemes.length === 0) return { kind: "none" };
      return { kind: "virtual", schemeIds: material.schemes.map((scheme) => scheme.id) };
    case "outfit":
      return { kind: "outfit", outfitId: material.record.id, lookIndex: material.lookIndex };
    default:
      return { kind: "none" };
  }
}

/**
 * 把草稿中的素材还原为工作台可用的 CreateMaterial。
 *
 * 兼容早期单选草稿（itemId / name / schemeId 单字段）与当前多选草稿。
 * - 衣橱单品：预览用 id/name/imageUrl 足够，选中态按 id 匹配衣橱列表。
 * - 穿搭方案：looks 为空，预览会回退到默认文案，提示用户重新选择。
 * - 虚拟方案：若 schemeId 全部失效，回退为 none。
 * - 上传素材：url 为空字符串，UI 需提示重新上传。
 */
export function draftToMaterial(draft: DraftMaterial): CreateMaterial {
  switch (draft.kind) {
    case "wardrobe": {
      const refs = draft.items?.length
        ? draft.items
        : draft.itemId
          ? [{ itemId: draft.itemId, name: draft.name ?? "", imageUrl: draft.imageUrl ?? "" }]
          : [];
      const items = refs
        .filter((ref) => ref.itemId)
        .map((ref) => ({ id: ref.itemId, name: ref.name, imageUrl: ref.imageUrl }) as unknown as WardrobeItem);
      return items.length > 0 ? { kind: "wardrobe", items } : { kind: "none" };
    }
    case "upload": {
      const names = draft.files?.length ? draft.files.map((file) => file.name) : draft.name ? [draft.name] : [];
      return names.length > 0 ? { kind: "upload", files: names.map((name) => ({ url: "", name })) } : { kind: "none" };
    }
    case "virtual": {
      const ids = draft.schemeIds?.length ? draft.schemeIds : draft.schemeId ? [draft.schemeId] : [];
      const schemes = ids
        .map((id) => findVirtualScheme(id))
        .filter((scheme): scheme is VirtualScheme => Boolean(scheme));
      return schemes.length > 0 ? { kind: "virtual", schemes } : { kind: "none" };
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
