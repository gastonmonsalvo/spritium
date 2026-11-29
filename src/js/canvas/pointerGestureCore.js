// @ts-check
/**
 * pointerGestureCore.js: Matemática pura de gestos multi-touch (pinch/pan),
 * hit-testing de guías de regla, snap/lock a sub-grilla custom y predicados de input.
 */

import { ALT_CENTER_SHAPE_TOOLS } from "./symmetryDragCore.js";

export const REGION_TOOLS = new Set(["bucket", "fill", "backgroundEraser", "magicSelect"]);
export const READ_ONLY_TOOLS = new Set([
  "select",
  "ellipseSelect",
  "triangleSelect",
  "lasso",
  "magicSelect",
  "eyedropper",
  "zoom",
  "pan",
]);
export const SELECTION_CTX_TOOLS = new Set([
  "select",
  "ellipseSelect",
  "triangleSelect",
  "lasso",
  "magicSelect",
  "move",
]);
export const ALT_SELECTION_TOOLS = new Set([
  "select",
  "ellipseSelect",
  "triangleSelect",
  "lasso",
  "magicSelect",
  "move",
]);
export const SNAP_GRID_TOOLS = new Set([
  "select",
  "ellipseSelect",
  "triangleSelect",
  "rect",
  "circle",
  "triangle",
  "line",
  "move",
]);
export const PAINT_LOCK_TOOLS = new Set([
  "pencil",
  "eraser",
  "bucket",
  "spray",
  "blur",
  "jumble",
  "noise",
]);

/**
 * Aplica restricciones de celda bloqueada (`lockCell`) y snap a sub-grilla custom.
 * @param {{
 *   x: number,
 *   y: number,
 *   customGrid?: { enabled?: boolean, w?: number, h?: number, lockCell?: boolean, snap?: boolean } | null,
 *   currentTool: string,
 *   gridW: number,
 *   gridH: number,
 *   lockedCell?: { minX: number, minY: number, maxX: number, maxY: number } | null,
 *   phase: "down" | "move" | "up",
 * }} params
 */
export function applyCustomGridConstraintsToPoint({
  x,
  y,
  customGrid,
  currentTool,
  gridW,
  gridH,
  lockedCell = null,
  phase,
}) {
  if (!customGrid?.enabled) return { x, y, lockedCell };
  const cw = Math.max(2, Math.round(Number(customGrid.w) || 32));
  const ch = Math.max(2, Math.round(Number(customGrid.h) || 32));
  let nextLocked = lockedCell;

  if (customGrid.lockCell && PAINT_LOCK_TOOLS.has(currentTool)) {
    if (phase === "down") {
      const cx = Math.floor(x / cw) * cw;
      const cy = Math.floor(y / ch) * ch;
      nextLocked = {
        minX: cx,
        minY: cy,
        maxX: Math.min(gridW - 1, cx + cw - 1),
        maxY: Math.min(gridH - 1, cy + ch - 1),
      };
    }
    if (nextLocked && (phase === "down" || phase === "move" || phase === "up")) {
      return {
        x: Math.max(nextLocked.minX, Math.min(nextLocked.maxX, x)),
        y: Math.max(nextLocked.minY, Math.min(nextLocked.maxY, y)),
        lockedCell: nextLocked,
      };
    }
  }

  if (customGrid.snap && SNAP_GRID_TOOLS.has(currentTool)) {
    return {
      x: Math.max(0, Math.min(gridW, Math.round(x / cw) * cw)),
      y: Math.max(0, Math.min(gridH, Math.round(y / ch) * ch)),
      lockedCell: nextLocked,
    };
  }
  return { x, y, lockedCell: nextLocked };
}

/**
 * Determina si el evento de puntero debe arrastrar el eje de simetría sin colisionar con Free Transform,
 * formas desde el centro (`Alt`) ni resta de selección (`Alt`).
 */
export function shouldDragSymmetryAxis({
  symmetryActive,
  freeTransformActive = false,
  isMovingSymmetryAxis,
  isEdgeHandleHit = false,
  hasAxisOrPivotHit = false,
  altKey,
  ctrlKey,
  shiftKey,
  currentTool,
}) {
  if (!symmetryActive || freeTransformActive) return false;
  if (isEdgeHandleHit) return true;
  if (isMovingSymmetryAxis) return true;
  if (!altKey || ctrlKey || shiftKey) return false;
  if (hasAxisOrPivotHit) return true;
  return !ALT_SELECTION_TOOLS.has(currentTool) && !ALT_CENTER_SHAPE_TOOLS.has(currentTool);
}

/**
 * Busca la guía de regla más cercana dentro de la tolerancia en píxeles de pantalla.
 * @param {{
 *   rulerGuides?: Array<{ axis: string, pos: number }> | null,
 *   rawX: number,
 *   rawY: number,
 *   gridW: number,
 *   canvasClientWidth: number,
 * }} params
 */
export function findNearestRulerGuide({ rulerGuides, rawX, rawY, gridW, canvasClientWidth }) {
  if (!Array.isArray(rulerGuides) || !rulerGuides.length) return null;
  const cellPx = Math.max(1, (canvasClientWidth || gridW) / Math.max(1, gridW));
  const tol = Math.max(0.35, 8 / cellPx);

  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < rulerGuides.length; i++) {
    const g = rulerGuides[i];
    const dist = g.axis === "v" ? Math.abs(rawX - g.pos) : Math.abs(rawY - g.pos);
    if (dist <= tol && dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }
  return bestIndex !== -1 ? { index: bestIndex, guide: rulerGuides[bestIndex] } : null;
}

/**
 * Calcula distancia (mínimo 10px) y punto medio entre dos punteros táctiles.
 * @param {{ clientX: number, clientY: number }} p0
 * @param {{ clientX: number, clientY: number }} p1
 */
export function computePinchMetrics(p0, p1) {
  return {
    dist: Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY)),
    midX: (p0.clientX + p1.clientX) / 2,
    midY: (p0.clientY + p1.clientY) / 2,
  };
}

/**
 * Calcula el nuevo zoom y scroll del contenedor durante un gesto pinch-to-zoom de 2 dedos.
 * @param {{
 *   pinchState: { startDist: number, startZoom: number, midX: number, midY: number, scrollLeft: number, scrollTop: number },
 *   p0: { clientX: number, clientY: number },
 *   p1: { clientX: number, clientY: number },
 * }} params
 */
export function computePinchZoomAndScroll({ pinchState, p0, p1 }) {
  const { dist, midX, midY } = computePinchMetrics(p0, p1);
  return {
    zoom: pinchState.startZoom * (dist / pinchState.startDist),
    scrollLeft: pinchState.scrollLeft - (midX - pinchState.midX),
    scrollTop: pinchState.scrollTop - (midY - pinchState.midY),
  };
}

/**
 * Calcula la nueva posición (`pos`) y validez (`valid`) al arrastrar una guía de regla.
 * @param {{ rawX: number, rawY: number, axis: "h" | "v", gridW: number, gridH: number, altKey?: boolean }} params
 */
export function computeGuideDragUpdate({ rawX, rawY, axis, gridW, gridH, altKey }) {
  const raw = axis === "h" ? rawY : rawX;
  const limit = axis === "h" ? gridH : gridW;
  const snapped = altKey ? Math.round(raw * 2) / 2 : Math.round(raw);
  return {
    pos: Math.max(0, Math.min(limit, snapped)),
    valid: raw >= 0 && raw <= limit,
  };
}
