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

/**
 * Calcula el tamaño real en píxeles de pantalla por celda del lienzo (soporta valores `< 1` en zoom out, ej. `1024×1024` al `25%`).
 * @param {number} rectSizePx
 * @param {number} gridDim
 * @param {number} [tiles=1]
 * @returns {number}
 */
export function computeResizeCellPx(rectSizePx, gridDim, tiles = 1) {
  const denom = Math.max(1, (Number(gridDim) || 1) * Math.max(1, Number(tiles) || 1));
  const size = Number(rectSizePx) || 0;
  return size > 0 ? Math.max(1e-4, size / denom) : 1;
}

/**
 * Calcula el área de recorte (`clipRect`) y las coordenadas relativas del recuadro SVG y el badge de dimensiones
 * para que la vista previa de redimensionado nunca desborde el visor del lienzo ni invada los paneles laterales.
 * @param {{
 *   originX: number,
 *   originY: number,
 *   pxW: number,
 *   pxH: number,
 *   clipRect?: { left: number, top: number, right: number, bottom: number } | null,
 *   viewportW: number,
 *   viewportH: number,
 * }} params
 * @returns {{
 *   clipLeft: number,
 *   clipTop: number,
 *   clipW: number,
 *   clipH: number,
 *   svgLeft: number,
 *   svgTop: number,
 *   svgW: number,
 *   svgH: number,
 *   badgeX: number,
 *   badgeY: number,
 * }}
 */
export function computeResizeOverlayBox({
  originX,
  originY,
  pxW,
  pxH,
  clipRect = null,
  viewportW,
  viewportH,
}) {
  const vw = Math.max(1, Number(viewportW) || 1);
  const vh = Math.max(1, Number(viewportH) || 1);
  const clipLeft = clipRect ? Math.max(0, Math.min(vw, clipRect.left)) : 0;
  const clipTop = clipRect ? Math.max(0, Math.min(vh, clipRect.top)) : 0;
  const clipRight = clipRect ? Math.max(clipLeft, Math.min(vw, clipRect.right)) : vw;
  const clipBottom = clipRect ? Math.max(clipTop, Math.min(vh, clipRect.bottom)) : vh;
  const clipW = Math.max(0, clipRight - clipLeft);
  const clipH = Math.max(0, clipBottom - clipTop);

  const svgW = Math.max(2, Number(pxW) || 0);
  const svgH = Math.max(2, Number(pxH) || 0);
  const svgLeft = originX - clipLeft;
  const svgTop = originY - clipTop;

  const badgeMinX = Math.min(clipRight - 8, clipLeft + 70);
  const badgeMaxX = Math.max(badgeMinX, clipRight - 8);
  const badgeMinY = Math.min(clipBottom - 28, clipTop + 8);
  const badgeMaxY = Math.max(badgeMinY, clipBottom - 28);
  const badgeX = Math.max(badgeMinX, Math.min(badgeMaxX, originX + svgW));
  const badgeY = Math.max(badgeMinY, Math.min(badgeMaxY, originY + svgH + 8));

  return { clipLeft, clipTop, clipW, clipH, svgLeft, svgTop, svgW, svgH, badgeX, badgeY };
}
