import { CategorySchema, type OutfitComposition, type WardrobeAssetMock } from "../shared/compositions";

export type Category = (typeof CategorySchema.options)[number];
export type SourceFilter = "all" | "owned" | "wishlist";
export type Selection = Partial<Record<Category, WardrobeAssetMock>>;
export const CATEGORY_LABELS: Record<Category, string> = {
  top: "上装", bottom: "下装", outerwear: "外套", dress: "连衣裙",
  shoes: "鞋履", bag: "包袋", accessories: "配饰",
};
export const CANVAS = { width: 1080, height: 1350, background: "#F4F8FE", canvasVersion: 1 } as const;

export interface StudioState {
  ownerUserId: string;
  category: Category;
  filter: SourceFilter;
  activeCanvasId: string;
  /** 本轮只有一张；每张画布独立选择，为后续双画布/Moodboard保留边界。 */
  canvases: Record<string, Selection>;
  pending: WardrobeAssetMock | null;
}
export type StudioAction =
  | { type: "category"; category: Category }
  | { type: "filter"; filter: SourceFilter }
  | { type: "select"; asset: WardrobeAssetMock }
  | { type: "confirm" }
  | { type: "cancel" };

export function createStudioState(ownerUserId: string): StudioState {
  return {
    ownerUserId, category: "top", filter: "all", activeCanvasId: "canvas-1",
    canvases: { "canvas-1": {} }, pending: null,
  };
}

export function filterAssets(assets: readonly WardrobeAssetMock[], category: Category, filter: SourceFilter) {
  return assets.filter((asset) => asset.category === category && (filter === "all" || asset.ownership === filter));
}

function applyAsset(state: StudioState, asset: WardrobeAssetMock): StudioState {
  const selection = { ...state.canvases[state.activeCanvasId] };
  if (asset.category === "dress") {
    delete selection.top;
    delete selection.bottom;
  } else if (asset.category === "top" || asset.category === "bottom") {
    delete selection.dress;
  }
  selection[asset.category] = asset;
  return { ...state, pending: null, canvases: { ...state.canvases, [state.activeCanvasId]: selection } };
}

export function studioReducer(state: StudioState, action: StudioAction): StudioState {
  if (action.type === "category") return { ...state, category: action.category, pending: null };
  if (action.type === "filter") return { ...state, filter: action.filter };
  if (action.type === "cancel") return { ...state, pending: null };
  if (action.type === "confirm") return state.pending ? applyAsset(state, state.pending) : state;
  const asset = action.asset;
  if (asset.ownerUserId !== state.ownerUserId || asset.status !== "active") return state;
  const selection = state.canvases[state.activeCanvasId] ?? {};
  const conflict = asset.category === "dress"
    ? Boolean(selection.top || selection.bottom)
    : (asset.category === "top" || asset.category === "bottom") && Boolean(selection.dress);
  return conflict ? { ...state, pending: asset } : applyAsset(state, asset);
}

const PLACEMENT: Record<Category, { x: number; y: number; width: number; height: number; rotation: number; zIndex: number }> = {
  top: { x: 400, y: 330, width: 570, height: 590, rotation: -5, zIndex: 2 },
  bottom: { x: 420, y: 920, width: 440, height: 730, rotation: 3, zIndex: 1 },
  outerwear: { x: 760, y: 365, width: 480, height: 620, rotation: 7, zIndex: 3 },
  dress: { x: 450, y: 650, width: 650, height: 1140, rotation: -3, zIndex: 2 },
  shoes: { x: 830, y: 1130, width: 390, height: 240, rotation: -8, zIndex: 4 },
  bag: { x: 840, y: 780, width: 290, height: 340, rotation: 8, zIndex: 5 },
  accessories: { x: 170, y: 1130, width: 210, height: 230, rotation: -8, zIndex: 6 },
};

/** 固定展示布局，D02没有拖动/旋转控件；输出兼容D01元素，未创建持久方案ID。 */
export function canvasItems(selection: Selection): OutfitComposition["items"] {
  return CategorySchema.options.flatMap((category) => {
    const asset = selection[category];
    return asset ? [{
      itemId: asset.itemId, category, resourceId: asset.resourceId, ownership: asset.ownership,
      ...PLACEMENT[category], scale: 1, visible: true, locked: false,
    }] : [];
  });
}
