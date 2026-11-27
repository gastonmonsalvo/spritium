// @ts-check
/**
 * canvasResizeCore.js: Lógica pura de hit-testing de bordes y cálculo de dimensiones
 * para el redimensionado interactivo 1:1 del lienzo sin dependencias del DOM.
 */

export const EDGE_TOLERANCE_PX = 12;

/**
 * Devuelve los factores de multiplicación del modo tileado (`1` o `3` por eje).
 * @param {string} [tiledMode="none"]
 * @returns {{ tilesX: number, tilesY: number }}
 */
export function getTiledFactors(tiledMode = "none") {
  return {
    tilesX: tiledMode === "x" || tiledMode === "both" ? 3 : 1,
    tilesY: tiledMode === "y" || tiledMode === "both" ? 3 : 1,
  };
}

/**
 * Detecta si una coordenada de puntero cae sobre el borde derecho, inferior o esquina inferior-derecha.
 * @param {{
 *   clientX: number,
 *   clientY: number,
 *   altKey?: boolean,
 *   ctrlKey?: boolean,
 *   shiftKey?: boolean,
 *   hasFreeTransform?: boolean,
 *   rect: { left: number, top: number, right: number, bottom: number, width: number, height: number } | null | undefined,
 * }} params
 * @returns {"ew" | "ns" | "nwse" | null}
 */
export function hitTestResizeEdgeRect({
  clientX,
  clientY,
  altKey,
  ctrlKey,
  shiftKey,
  hasFreeTransform,
  rect,
}) {
  if (!rect || !altKey || ctrlKey || shiftKey || hasFreeTransform) return null;
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (clientX < rect.left + 8 || clientY < rect.top + 8) return null;
  if (clientX > rect.right + EDGE_TOLERANCE_PX || clientY > rect.bottom + EDGE_TOLERANCE_PX) return null;

  const nearRight = Math.abs(clientX - rect.right) <= EDGE_TOLERANCE_PX;
  const nearBottom = Math.abs(clientY - rect.bottom) <= EDGE_TOLERANCE_PX;
  if (nearRight && nearBottom) return "nwse";
  if (nearRight) return "ew";
  if (nearBottom) return "ns";
  return null;
}

/**
 * Redondea y clampea una dimensión de canvas con soporte opcional de snap `×8`.
 * @param {number} val
 * @param {boolean} snap8
 * @param {number} maxGridDim
 * @returns {number}
 */
export function snapResizeDim(val, snap8, maxGridDim) {
  const rounded = snap8 ? Math.round(val / 8) * 8 : Math.round(val);
  const min = snap8 ? 8 : 4;
  return Math.max(min, Math.min(maxGridDim, rounded));
}

/**
 * Calcula el par `{ targetW, targetH }` actualizado durante el drag según el eje activo.
 * @param {{
 *   mode: "ew" | "ns" | "nwse",
 *   startX: number,
 *   startY: number,
 *   startW: number,
 *   startH: number,
 *   targetW: number,
 *   targetH: number,
 *   clientX: number,
 *   clientY: number,
 *   cellPxX: number,
 *   cellPxY: number,
 *   snap8: boolean,
 *   maxGridDim: number,
 * }} params
 * @returns {{ targetW: number, targetH: number }}
 */
export function computeResizeTargets({
  mode,
  startX,
  startY,
  startW,
  startH,
  targetW,
  targetH,
  clientX,
  clientY,
  cellPxX,
  cellPxY,
  snap8,
  maxGridDim,
}) {
  const dx = clientX - startX;
  const dy = clientY - startY;
  return {
    targetW: mode === "ew" || mode === "nwse" ? snapResizeDim(startW + dx / cellPxX, snap8, maxGridDim) : targetW,
    targetH: mode === "ns" || mode === "nwse" ? snapResizeDim(startH + dy / cellPxY, snap8, maxGridDim) : targetH,
  };
}
