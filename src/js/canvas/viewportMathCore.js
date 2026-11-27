// @ts-check
/**
 * viewportMathCore.js: Matemática pura de coordenadas de grilla, dimensiones base,
 * modo tileado, fit-to-viewport y pivote de zoom al cursor sin dependencias del DOM.
 */

/**
 * Calcula dimensiones base en píxeles de pantalla y tamaño de celda.
 * @param {number} w
 * @param {number} h
 * @param {number} canvasPx
 * @returns {{ w: number, h: number, cellSize: number, baseW: number, baseH: number }}
 */
export function computeCanvasBasePx(w, h, canvasPx) {
  const maxDim = Math.max(w, h);
  const cellSize = Math.max(1, Math.round(canvasPx / maxDim));
  return {
    w,
    h,
    cellSize,
    baseW: w * cellSize,
    baseH: h * cellSize,
  };
}

/**
 * Devuelve la cantidad de tiles visibles y el índice del tile central según `tiledMode`.
 * @param {string} [tiledMode="none"]
 * @returns {{ tilesX: number, tilesY: number, centerTx: number, centerTy: number }}
 */
export function computeTiledDimensions(tiledMode = "none") {
  const mode = tiledMode || "none";
  const tilesX = mode === "x" || mode === "both" ? 3 : 1;
  const tilesY = mode === "y" || mode === "both" ? 3 : 1;
  return {
    tilesX,
    tilesY,
    centerTx: tilesX === 3 ? 1 : 0,
    centerTy: tilesY === 3 ? 1 : 0,
  };
}

/**
 * Convierte coordenadas de puntero a coordenadas continuas (float) de grilla.
 * @param {{
 *   clientX: number,
 *   clientY: number,
 *   rect: { left: number, top: number, width: number, height: number },
 *   w: number,
 *   h: number,
 *   canvasPx: number,
 *   tiledMode?: string,
 * }} params
 * @returns {{ rawX: number, rawY: number }}
 */
export function computeFloatGridCoords({ clientX, clientY, rect, w, h, canvasPx, tiledMode = "none" }) {
  const { cellSize, baseW, baseH } = computeCanvasBasePx(w, h, canvasPx);
  const { tilesX, tilesY, centerTx, centerTy } = computeTiledDimensions(tiledMode);
  const scaleX = (baseW * tilesX) / rect.width;
  const scaleY = (baseH * tilesY) / rect.height;
  const rawX = (clientX - rect.left) * scaleX - centerTx * baseW;
  const rawY = (clientY - rect.top) * scaleY - centerTy * baseH;
  return { rawX: rawX / cellSize, rawY: rawY / cellSize };
}

/**
 * Convierte coordenadas de puntero a coordenadas discretas (x, y) de la grilla de píxeles.
 * @param {{
 *   clientX: number,
 *   clientY: number,
 *   rect: { left: number, top: number, width: number, height: number },
 *   w: number,
 *   h: number,
 *   canvasPx: number,
 *   tiledMode?: string,
 *   brushSize?: number,
 *   currentTool?: string,
 *   activeCustomBrushId?: string | null,
 *   unclampedTiled?: boolean,
 *   unclamped?: boolean,
 * }} params
 * @returns {{ x: number, y: number }}
 */
export function computeGridCoords({
  clientX,
  clientY,
  rect,
  w,
  h,
  canvasPx,
  tiledMode = "none",
  brushSize = 1,
  currentTool = "pencil",
  activeCustomBrushId = null,
  unclampedTiled = false,
  unclamped = false,
}) {
  const { cellSize, baseW, baseH } = computeCanvasBasePx(w, h, canvasPx);
  const { tilesX, tilesY } = computeTiledDimensions(tiledMode);
  const scaleX = (baseW * tilesX) / rect.width;
  const scaleY = (baseH * tilesY) / rect.height;

  const rawX = (clientX - rect.left) * scaleX;
  const rawY = (clientY - rect.top) * scaleY;

  const bSize = Math.max(1, Math.round(Number(brushSize) || 1));
  const useEvenCenter =
    (currentTool === "pencil" || currentTool === "eraser") && !activeCustomBrushId && bSize % 2 === 0;
  const x = useEvenCenter ? Math.round(rawX / cellSize) - 1 : Math.floor(rawX / cellSize);
  const y = useEvenCenter ? Math.round(rawY / cellSize) - 1 : Math.floor(rawY / cellSize);

  const tiledX = tiledMode === "x" || tiledMode === "both";
  const tiledY = tiledMode === "y" || tiledMode === "both";
  const maxX = w * tilesX - 1;
  const maxY = h * tilesY - 1;

  return {
    x: unclamped || (tiledX && unclampedTiled) ? x : Math.max(0, Math.min(maxX, x)),
    y: unclamped || (tiledY && unclampedTiled) ? y : Math.max(0, Math.min(maxY, y)),
  };
}

/**
 * Calcula el factor de zoom ideal para ajustar el lienzo completo dentro del viewport.
 * @param {{ viewportW: number, viewportH: number, baseW: number, baseH: number }} params
 * @returns {number}
 */
export function computeFitZoom({ viewportW, viewportH, baseW, baseH }) {
  const availW = Math.max(96, viewportW - 40);
  const availH = Math.max(96, viewportH - 40);
  const targetZoom = Math.min(availW / baseW, availH / baseH);
  return Math.max(0.25, Math.min(4, targetZoom));
}

/**
 * Clampea y redondea un factor de zoom al rango `[0.25, 16]`.
 * @param {number} newZoom
 * @returns {number}
 */
export function clampZoomFactor(newZoom) {
  return Math.max(0.25, Math.min(16, Number(Number(newZoom).toFixed(2))));
}

/**
 * Calcula las fracciones relativas del puntero sobre el lienzo antes del zoom.
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} rectBefore
 * @returns {{ relX: number, relY: number }}
 */
export function computeRelativePointer(clientX, clientY, rectBefore) {
  return {
    relX: rectBefore.width > 0 ? (clientX - rectBefore.left) / rectBefore.width : 0.5,
    relY: rectBefore.height > 0 ? (clientY - rectBefore.top) / rectBefore.height : 0.5,
  };
}

/**
 * Calcula los deltas de scroll para mantener fijo el píxel bajo `(clientX, clientY)` tras hacer zoom.
 * @param {{
 *   clientX: number,
 *   clientY: number,
 *   relX: number,
 *   relY: number,
 *   rectAfter: { left: number, top: number, width: number, height: number },
 *   containerRect: { width: number, height: number },
 * }} params
 */
export function computeZoomScrollAdjustment({
  clientX,
  clientY,
  relX,
  relY,
  rectAfter,
  containerRect,
}) {
  const targetScreenX = rectAfter.left + relX * rectAfter.width;
  const targetScreenY = rectAfter.top + relY * rectAfter.height;
  return {
    deltaX: targetScreenX - clientX,
    deltaY: targetScreenY - clientY,
    resetX: rectAfter.width <= containerRect.width,
    resetY: rectAfter.height <= containerRect.height,
  };
}
