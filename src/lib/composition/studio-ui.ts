import { CANVAS } from "./selection";
import { createEditorState, currentCanvas, editorReducer, type CanvasDocument, type EditorAction, type EditorState } from "./editor";

/** Session-only background intent, outside EditorDocument and all saved snapshots. */
export interface StudioUIState extends EditorState {
  backgroundChoices: ReadonlyMap<CanvasDocument, boolean>;
}
export type StudioUIAction = EditorAction | { type: "background-default" };
export function showCanvasGuide(canvas: CanvasDocument, backgroundChosen = false): boolean {
  return !canvas.items.length && !backgroundChosen && canvas.backgroundColor === CANVAS.background
    && !canvas.backgroundImagePreview && !canvas.backgroundResourceId;
}
export function createStudioUIState(...args: Parameters<typeof createEditorState>): StudioUIState {
  return { ...createEditorState(...args), backgroundChoices: new Map() };
}
export function studioUIReducer(state: StudioUIState, action: StudioUIAction): StudioUIState {
  const before = currentCanvas(state);
  const next = editorReducer(state, action.type === "background-default" ? { type: "color", color: CANVAS.background } : action);
  const canvas = currentCanvas(next);
  const choices = action.type === "load" ? new Map<CanvasDocument, boolean>() : new Map(state.backgroundChoices);
  if (action.type === "background-default" || action.type === "reset") choices.set(canvas, false);
  else if (action.type === "color" && /^#[0-9a-fA-F]{6}$/.test(action.color)) choices.set(canvas, true);
  else if (action.type === "background") choices.set(canvas, Boolean(action.file) || canvas.backgroundColor !== CANVAS.background);
  else if (canvas !== before && !["undo", "redo", "load"].includes(action.type)) choices.set(canvas, choices.get(before) ?? false);
  // Keep only reachable history documents; never retain an unbounded File history.
  const reachable = new Set([next.document, next.initial, next.saved, ...next.past, ...next.future].flatMap(doc => doc ? Object.values(doc.canvases) : []));
  for (const key of choices.keys()) if (!reachable.has(key)) choices.delete(key);
  return { ...next, backgroundChoices: choices };
}
