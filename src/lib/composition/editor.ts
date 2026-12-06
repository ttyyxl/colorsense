import type { OutfitComposition, WardrobeAssetMock } from "../shared/compositions";
import { CANVAS, canvasItems, studioReducer, type Selection, type StudioAction, type StudioState } from "./selection";

export type CanvasItem = OutfitComposition["items"][number];
export const HISTORY_LIMIT = 30;
export const MIN_SCALE = 0.35;
export const MAX_SCALE = 2.25;
export interface CanvasDocument {
  canvasVersion: number;
  backgroundColor: string;
  /** D04正式存储接入后引用D01资源ID；本地File预览不能填入此字段。 */
  backgroundResourceId?: string | null;
  /** 仅浏览器内的File引用；Object URL由预览Hook管理，不写入D01资源字段。 */
  backgroundImagePreview: File | null;
  items: CanvasItem[];
}
export interface EditorDocument {
  /** D04创建持久化方案前为空，不生成假方案ID。 */
  compositionId: OutfitComposition["compositionId"] | null;
  canvases: Record<string, CanvasDocument>;
}
export interface EditorState {
  ownerUserId: string;
  assets: readonly WardrobeAssetMock[];
  category: StudioState["category"];
  filter: StudioState["filter"];
  pending: WardrobeAssetMock | null;
  activeCanvasId: string;
  selectedItemId: string | null;
  document: EditorDocument;
  initial: EditorDocument;
  saved: EditorDocument | null;
  past: EditorDocument[];
  future: EditorDocument[];
  notice: string | null;
}
export type EditorAction = StudioAction
  | { type: "load"; document: EditorDocument; assets: readonly WardrobeAssetMock[] }
  | { type: "persisted"; baseline: EditorDocument }
  | { type: "focus"; itemId: string | null }
  | { type: "transform"; itemId: string; x?: number; y?: number; scale?: number; rotation?: number }
  | { type: "layer"; itemId: string; direction: "top" | "bottom" | "up" | "down" }
  | { type: "lock"; itemId: string }
  | { type: "remove"; itemId: string }
  | { type: "color"; color: string }
  | { type: "background"; file: File | null }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

export function createEditorState(ownerUserId: string, assets: readonly WardrobeAssetMock[]): EditorState {
  const document: EditorDocument = {
    compositionId: null,
    canvases: { "canvas-1": { canvasVersion: CANVAS.canvasVersion, backgroundColor: CANVAS.background, backgroundResourceId: null, backgroundImagePreview: null, items: [] } },
  };
  return {
    ownerUserId, assets, category: "top", filter: "all", pending: null, activeCanvasId: "canvas-1",
    selectedItemId: null, document, initial: document, saved: null, past: [], future: [], notice: null,
  };
}

export function currentCanvas(state: EditorState): CanvasDocument {
  return state.document.canvases[state.activeCanvasId];
}

export function selectionForCanvas(state: EditorState): Selection {
  return Object.fromEntries(currentCanvas(state).items.flatMap((item) => {
    const asset = state.assets.find((candidate) => candidate.itemId === item.itemId);
    return asset ? [[item.category, asset]] : [];
  }));
}

export function sameDocument(a: EditorDocument, b: EditorDocument): boolean {
  const keys = Object.keys(a.canvases);
  return a.compositionId === b.compositionId && keys.length === Object.keys(b.canvases).length
    && keys.every((key) => {
      const x = a.canvases[key], y = b.canvases[key];
      return y && x.canvasVersion === y.canvasVersion && x.backgroundColor === y.backgroundColor
        && x.backgroundResourceId === y.backgroundResourceId
        && x.backgroundImagePreview === y.backgroundImagePreview && JSON.stringify(x.items) === JSON.stringify(y.items);
    });
}

export function isEditorDirty(state: EditorState): boolean {
  return !sameDocument(state.document, state.saved ?? state.initial);
}

function restore(state: EditorState, document: EditorDocument): EditorState {
  const ids = document.canvases[state.activeCanvasId].items.map((item) => item.itemId);
  return { ...state, document, pending: null, notice: null, selectedItemId: ids.includes(state.selectedItemId ?? "") ? state.selectedItemId : null };
}

function commit(state: EditorState, document: EditorDocument): EditorState {
  if (sameDocument(state.document, document)) return state;
  return { ...restore(state, document), past: [...state.past, state.document].slice(-HISTORY_LIMIT), future: [] };
}

function updateCanvas(state: EditorState, canvas: CanvasDocument): EditorState {
  return commit(state, { ...state.document, canvases: { ...state.document.canvases, [state.activeCanvasId]: canvas } });
}

function normalizeLayers(items: CanvasItem[]): CanvasItem[] {
  return [...items].sort((a, b) => a.zIndex - b.zIndex).map((item, index) => ({ ...item, zIndex: index + 1 }));
}

/** CSS像素差转换为D01逻辑画布坐标；显示宽高改变不改变持久布局语义。 */
export function logicalDelta(dx: number, dy: number, bounds: { width: number; height: number }) {
  return { x: dx / Math.max(1, bounds.width) * CANVAS.width, y: dy / Math.max(1, bounds.height) * CANVAS.height };
}

/** 顺时针角度，规范为[-180, 180)，与CSS rotate和D01 rotation一致。 */
export function normalizeRotation(degrees: number): number {
  return ((degrees + 180) % 360 + 360) % 360 - 180;
}

export function pointerRotation(initial: number, center: { x: number; y: number }, start: { x: number; y: number }, end: { x: number; y: number }): number {
  if (Math.hypot(end.x - center.x, end.y - center.y) < 2) return initial;
  const angle = (point: { x: number; y: number }) => Math.atan2(point.y - center.y, point.x - center.x) * 180 / Math.PI;
  return normalizeRotation(initial + angle(end) - angle(start));
}

export function boundedTransform(item: CanvasItem, patch: { x?: number; y?: number; scale?: number; rotation?: number }): CanvasItem {
  if ([patch.x, patch.y, patch.scale, patch.rotation].some((value) => value !== undefined && !Number.isFinite(value))) return item;
  return {
    ...item,
    x: Math.max(0, Math.min(CANVAS.width, patch.x ?? item.x)),
    y: Math.max(0, Math.min(CANVAS.height, patch.y ?? item.y)),
    scale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, patch.scale ?? item.scale)),
    rotation: patch.rotation === undefined ? item.rotation : normalizeRotation(patch.rotation),
  };
}

function editSelection(state: EditorState, action: StudioAction): EditorState {
  const canvas = currentCanvas(state);
  const asset = action.type === "select" ? action.asset : action.type === "confirm" ? state.pending : null;
  if (asset && canvas.items.some((item) => item.locked && (
    item.category === asset.category || asset.category === "dress" && ["top", "bottom"].includes(item.category)
    || ["top", "bottom"].includes(asset.category) && item.category === "dress"
  ))) return { ...state, notice: "请先解锁相关服装，再替换这件单品。" };
  const oldSelection = selectionForCanvas(state);
  const studio: StudioState = {
    ownerUserId: state.ownerUserId, category: state.category, filter: state.filter, pending: state.pending,
    activeCanvasId: state.activeCanvasId, canvases: { [state.activeCanvasId]: oldSelection },
  };
  const next = studioReducer(studio, action);
  const ui = { ...state, category: next.category, filter: next.filter, pending: next.pending, notice: null };
  if (next.canvases[state.activeCanvasId] === oldSelection) return ui;
  const defaults = canvasItems(next.canvases[state.activeCanvasId]);
  const highest = Math.max(0, ...canvas.items.map((item) => item.zIndex));
  const items = defaults.map((item) => {
    const previous = canvas.items.find((entry) => entry.category === item.category);
    return previous ? { ...previous, itemId: item.itemId, resourceId: item.resourceId, ownership: item.ownership }
      : { ...item, zIndex: highest + 1 };
  });
  const updated = updateCanvas(ui, { ...canvas, items: normalizeLayers(items) });
  return { ...updated, selectedItemId: asset?.itemId ?? updated.selectedItemId };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  if (action.type === "load") return { ...state, document: action.document, initial: action.document, saved: action.document.compositionId ? action.document : null, assets: action.assets, activeCanvasId: "canvas-1", selectedItemId: null, pending: null, past: [], future: [], notice: null };
  if (action.type === "persisted") {
    const stamp = (document: EditorDocument) => ({ ...document, compositionId: action.baseline.compositionId });
    return { ...state, document: stamp(state.document), saved: action.baseline, initial: stamp(state.initial), past: state.past.map(stamp), future: state.future.map(stamp) };
  }
  if (action.type === "category" || action.type === "filter" || action.type === "select" || action.type === "confirm" || action.type === "cancel") {
    return editSelection(state, action);
  }
  if (action.type === "focus") return { ...state, selectedItemId: action.itemId, notice: null };
  if (action.type === "undo") {
    if (!state.past.length) return state;
    return { ...restore(state, state.past[state.past.length - 1]), past: state.past.slice(0, -1), future: [state.document, ...state.future].slice(0, HISTORY_LIMIT) };
  }
  if (action.type === "redo") {
    if (!state.future.length) return state;
    return { ...restore(state, state.future[0]), past: [...state.past, state.document].slice(-HISTORY_LIMIT), future: state.future.slice(1) };
  }
  if (action.type === "reset") return commit(state, state.initial);
  const canvas = currentCanvas(state);
  if (action.type === "color") {
    if (!/^#[0-9a-fA-F]{6}$/.test(action.color)) return state;
    return updateCanvas(state, { ...canvas, backgroundColor: action.color, backgroundResourceId: null, backgroundImagePreview: null });
  }
  if (action.type === "background") return updateCanvas(state, { ...canvas, backgroundResourceId: null, backgroundImagePreview: action.file });
  const item = canvas.items.find((entry) => entry.itemId === action.itemId);
  if (!item) return state;
  if (action.type === "lock") return updateCanvas(state, {
    ...canvas, items: canvas.items.map((entry) => entry === item ? { ...entry, locked: !entry.locked } : entry),
  });
  if (item.locked) return { ...state, notice: "这件服装已锁定，请先解锁。" };
  if (action.type === "transform") {
    return updateCanvas(state, { ...canvas, items: canvas.items.map((entry) => entry === item ? boundedTransform(item, action) : entry) });
  }
  if (action.type === "remove") return updateCanvas(state, {
    ...canvas, items: normalizeLayers(canvas.items.filter((entry) => entry !== item)),
  });
  if (action.type === "layer") {
    const ordered = normalizeLayers(canvas.items);
    const from = ordered.findIndex((entry) => entry.itemId === item.itemId);
    const to = action.direction === "top" ? ordered.length - 1 : action.direction === "bottom" ? 0
      : Math.max(0, Math.min(ordered.length - 1, from + (action.direction === "up" ? 1 : -1)));
    if (from === to) return state;
    const [moving] = ordered.splice(from, 1); ordered.splice(to, 0, moving);
    return updateCanvas(state, { ...canvas, items: ordered.map((entry, index) => ({ ...entry, zIndex: index + 1 })) });
  }
  return state;
}
