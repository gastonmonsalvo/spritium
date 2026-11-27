// @ts-check
/**
 * actionAvailabilityCore.js: Lógica pura de guardas contextuales para habilitar/deshabilitar
 * acciones del editor sin dependencias del DOM.
 */

import { state } from "../core/state.js";
import { hasPaintedPixels } from "../core/color.js";

/**
 * Construye el snapshot liviano de capacidades del editor a partir de un objeto de estado.
 * @param {any} [appState=state]
 * @returns {{
 *   hasPixels: boolean,
 *   hasActiveLayerPixels: boolean,
 *   hasSelection: boolean,
 *   isLocked: boolean,
 *   isFolder: boolean,
 *   frameCount: number,
 *   layerCount: number,
 *   canUndo: boolean,
 *   canRedo: boolean,
 * }}
 */
export function buildActionContextFromState(appState = state) {
  const activeLayer = appState?.layers?.[appState?.activeLayerIndex];
  const isFolder = activeLayer?.type === "folder";
  const hasActiveLayerPixels =
    (!isFolder && hasPaintedPixels(activeLayer?.grid)) ||
    hasPaintedPixels(appState?.grid);
  const hasPixels =
    hasActiveLayerPixels ||
    (Array.isArray(appState?.layers) && appState.layers.some((l) => l?.type !== "folder" && hasPaintedPixels(l?.grid))) ||
    (Array.isArray(appState?.frames) && appState.frames.some((f) => Array.isArray(f?.layers) && f.layers.some((l) => l?.type !== "folder" && hasPaintedPixels(l?.grid))));
  return {
    hasPixels,
    hasActiveLayerPixels,
    hasSelection: Boolean(appState?.selection),
    isLocked: Boolean(activeLayer?.locked),
    isFolder,
    frameCount: appState?.frames?.length || 1,
    layerCount: appState?.layers?.length || 1,
    canUndo: (appState?.undoStack?.length || 0) > 0,
    canRedo: (appState?.redoStack?.length || 0) > 0,
  };
}

/**
 * Construye el snapshot liviano de capacidades del editor en el frame actual.
 */
export function buildActionContext() {
  return buildActionContextFromState(state);
}

const requireEditableLayer = (c) =>
  (!c.isLocked && !c.isFolder) || (c.isFolder ? "guard.folder_active" : "guard.layer_locked");

const requireActiveLayerPixelsAndEditable = (c) => {
  const layerErr = requireEditableLayer(c);
  if (layerErr !== true) return layerErr;
  return c.hasActiveLayerPixels || "guard.empty_layer";
};

/** Tabla declarativa de guardas: retorna `true` o la clave i18n del motivo de bloqueo. */
export const ACTION_GUARDS = {
  undo: (c) => c.canUndo || "guard.no_undo",
  redo: (c) => c.canRedo || "guard.no_redo",
  downloadCurrent: (c) => c.hasPixels || "guard.empty_canvas",
  openExportModal: (c) => c.hasPixels || "guard.empty_canvas",
  exportPureSpritesheetPng: (c) => c.hasPixels || "guard.empty_canvas",
  exportPackedAtlas: (c) => c.hasPixels || "guard.empty_canvas",
  openNormalMapModal: (c) => c.hasPixels || "guard.empty_canvas",
  openDropShadowModal: (c) => c.hasPixels || "guard.empty_canvas",
  openNoiseModal: requireEditableLayer,
  openHslModal: requireActiveLayerPixelsAndEditable,
  outlineAction: requireActiveLayerPixelsAndEditable,
  invertColorsAction: requireActiveLayerPixelsAndEditable,
  startFreeTransform: requireActiveLayerPixelsAndEditable,
  rotSpriteAction: requireActiveLayerPixelsAndEditable,
  deleteActiveFrame: (c) => c.frameCount > 1 || "guard.single_frame",
  deleteActiveLayer: (c) => c.layerCount > 1 || "guard.single_layer",
  deselectAction: (c) => c.hasSelection || "guard.no_selection",
};

/**
 * Evalúa si una acción está habilitada bajo el contexto dado.
 * @param {string} action
 * @param {ReturnType<typeof buildActionContextFromState>} ctx
 * @returns {{ enabled: boolean, reasonKey: string|null }}
 */
export function evaluateAction(action, ctx) {
  const guard = ACTION_GUARDS[action];
  if (!guard) return { enabled: true, reasonKey: null };
  const res = guard(ctx);
  return res === true ? { enabled: true, reasonKey: null } : { enabled: false, reasonKey: String(res) };
}
