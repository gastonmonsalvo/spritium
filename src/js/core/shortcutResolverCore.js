// @ts-check
/**
 * shortcutResolverCore.js: Resolución declarativa pura de atajos de teclado,
 * tablas de mapeo de herramientas/zoom y secuencia Win98 sin dependencias del DOM.
 */

export const CLOSE_MODAL_IDS = [
  "helpModal",
  "preferencesModal",
  "languageModal",
  "aboutModal",
  "tilemapModal",
  "tilemapImportModal",
  "newDocModal",
  "importOptionsModal",
  "recoveryModal",
  "tagModal",
  "newPaletteModal",
  "folderBrowserModal",
  "exportScaleModal",
  "customResModal",
  "noiseFilterModal",
  "normalMapModal",
];

export const SINGLE_KEY_TOOL_MAP = {
  s: "select",
  q: "lasso",
  w: "magicSelect",
  b: "pencil",
  l: "line",
  r: "rect",
  c: "circle",
  u: "triangle",
  n: "polygon",
  o: "contour",
  m: "move",
  h: "pan",
  z: "zoom",
  k: "shading",
  i: "eyedropper",
  f: "bucket",
  t: "bucket",
  e: "eraser",
  d: "backgroundEraser",
};

export const ZOOM_KEY_PRESETS = {
  "1": 1,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 8,
  "8": 16,
};

export const WIN98_CODE_SEQUENCE = ["w", "i", "n", "9", "8"];

/**
 * Avanza la máquina de estados del easter egg `win98`.
 * @param {{ index: number, lastKeyAt: number }} seqState
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, now: number }} input
 * @returns {{ matched: boolean, index: number, lastKeyAt: number }}
 */
export function advanceWin98Sequence(seqState, { key, ctrlKey, metaKey, altKey, now }) {
  if (ctrlKey || metaKey || altKey) {
    return { matched: false, index: 0, lastKeyAt: seqState.lastKeyAt };
  }
  let idx = now - seqState.lastKeyAt > 2500 ? 0 : seqState.index;
  const lower = String(key || "").toLowerCase();
  if (lower === WIN98_CODE_SEQUENCE[idx]) {
    idx += 1;
    if (idx === WIN98_CODE_SEQUENCE.length) {
      return { matched: true, index: 0, lastKeyAt: now };
    }
    return { matched: false, index: idx, lastKeyAt: now };
  }
  return {
    matched: false,
    index: lower === WIN98_CODE_SEQUENCE[0] ? 1 : 0,
    lastKeyAt: now,
  };
}

/**
 * Resuelve de forma declarativa la acción asociada a un evento de teclado.
 * @param {{
 *   key: string,
 *   code?: string,
 *   ctrlKey?: boolean,
 *   metaKey?: boolean,
 *   shiftKey?: boolean,
 *   altKey?: boolean,
 *   focusZone?: "canvas" | "layers" | "frames",
 *   rgbaPopoverOpen?: boolean,
 *   openModalId?: string | null,
 *   isLineBending?: boolean,
 *   hasPendingPolygon?: boolean,
 *   hasFreeTransform?: boolean,
 *   hasSelection?: boolean,
 * }} ctx
 * @returns {{ action: string, arg?: any, preventDefault?: boolean, stopPropagation?: boolean } | null}
 */
export function resolveShortcutAction(ctx) {
  const rawKey = String(ctx.key || "");
  const key = rawKey.toLowerCase();
  const ctrl = Boolean(ctx.ctrlKey);
  const meta = Boolean(ctx.metaKey);
  const shift = Boolean(ctx.shiftKey);
  const alt = Boolean(ctx.altKey);
  const isMod = ctrl || meta;
  const zone = ctx.focusZone || "canvas";

  if (rawKey === "F2") return { action: "renameInline", preventDefault: true };
  if (rawKey === "F1" || (rawKey === "?" && !ctrl && !meta)) {
    return { action: "openHelpModal", preventDefault: true };
  }
  if (rawKey === "Escape") {
    if (ctx.rgbaPopoverOpen) return { action: "noop", preventDefault: false };
    if (ctx.openModalId) return { action: "closeModal", arg: ctx.openModalId, preventDefault: true };
  }
  if (rawKey === "Enter" && ctx.isLineBending) {
    return { action: "commitLineBend", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Escape" && ctx.isLineBending) {
    return { action: "cancelLineBend", preventDefault: true, stopPropagation: true };
  }
  if ((rawKey === "Backspace" || rawKey === "Delete") && ctx.isLineBending) {
    return { action: "deleteVectorCurveNode", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Enter" && ctx.hasPendingPolygon) {
    return { action: "commitPolygon", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Escape" && ctx.hasPendingPolygon) {
    return { action: "cancelPolygon", preventDefault: true, stopPropagation: true };
  }
  if ((rawKey === "Backspace" || rawKey === "Delete") && ctx.hasPendingPolygon) {
    return { action: "undoPolygonVertex", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Enter" && ctx.hasFreeTransform) {
    return { action: "commitFreeTransform", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Escape" && ctx.hasFreeTransform) {
    return { action: "cancelFreeTransform", preventDefault: true, stopPropagation: true };
  }
  if (rawKey === "Escape" || (ctrl && key === "d")) {
    return ctx.hasSelection
      ? { action: "cancelSelection", preventDefault: true }
      : { action: "noop", preventDefault: false };
  }

  if (rawKey === "Delete" || rawKey === "Backspace") {
    return { action: "deleteContext", preventDefault: true };
  }

  if (alt && shift && !isMod && key === "s") return { action: "saveProjectAs", preventDefault: true, stopPropagation: true };
  if (alt && !shift && !isMod && key === "s") return { action: "saveProject", preventDefault: true, stopPropagation: true };
  if (alt && !isMod && key === "t") return { action: "toggleTilesetPanel", preventDefault: true, stopPropagation: true };
  if ((isMod && key === "t") || (shift && key === "t" && !isMod)) {
    return { action: "startFreeTransform", preventDefault: true, stopPropagation: true };
  }
  if (isMod && key === "o") return { action: "openProject", preventDefault: true, stopPropagation: true };
  if (isMod && key === "z") return { action: "undo", preventDefault: true };
  if (isMod && key === "y") return { action: "redo", preventDefault: true };
  if (alt && !isMod && key === "n") {
    return { action: "altNew", preventDefault: true, stopPropagation: zone === "canvas" };
  }
  if (isMod && key === "j" && zone === "layers") return { action: "duplicateLayer", preventDefault: true };
  if (ctrl && key === "j" && zone === "frames") return { action: "duplicateFrame", preventDefault: true };
  if (ctrl && key === "a" && zone === "canvas") return { action: "selectAll", preventDefault: true };
  if (ctrl && key === "c") return { action: "copy", preventDefault: true };
  if (ctrl && key === "x") return { action: "cut", preventDefault: true };
  if (isMod && key === "v") {
    return zone === "canvas"
      ? { action: "noop", preventDefault: false }
      : { action: "paste", preventDefault: true };
  }

  if (ctx.code === "Space" && zone === "frames") return { action: "togglePlayAnimation", preventDefault: true };
  if (!ctrl && !meta && !alt && !shift) {
    if (ZOOM_KEY_PRESETS[rawKey]) return { action: "zoomPreset", arg: ZOOM_KEY_PRESETS[rawKey], preventDefault: true };
    if (rawKey === "0") return { action: "fitZoom", preventDefault: true };
  }
  if (rawKey === "ArrowLeft" || rawKey === "ArrowRight") {
    return { action: "arrowHorizontal", arg: rawKey === "ArrowLeft" ? -1 : 1, preventDefault: true };
  }
  if (rawKey === "ArrowUp") return { action: "nudge", arg: [0, -1], preventDefault: true };
  if (rawKey === "ArrowDown") return { action: "nudge", arg: [0, 1], preventDefault: true };
  if (!ctrl && !meta && !alt && SINGLE_KEY_TOOL_MAP[key]) {
    return { action: "setTool", arg: SINGLE_KEY_TOOL_MAP[key], preventDefault: false };
  }
  if (key === "x") return { action: "toggleMirrorH", preventDefault: true };
  if (key === "y" && !ctrl) return { action: "toggleMirrorV", preventDefault: true };
  if (key === "g") return { action: "toggleGrid", preventDefault: true };
  if (key === "v" && !isMod && !alt) return { action: "togglePixelCursor", preventDefault: true };
  if (key === "p" && !isMod && !alt) return { action: "toggleTilesetPanel", preventDefault: true };
  if (rawKey === "[" && !isMod) return { action: "brushSizeDelta", arg: -1, preventDefault: true };
  if (rawKey === "]" && !isMod) return { action: "brushSizeDelta", arg: 1, preventDefault: true };

  return null;
}
