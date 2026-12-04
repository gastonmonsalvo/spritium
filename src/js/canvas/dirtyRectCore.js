// @ts-check
/**
 * dirtyRectCore.js: Lógica pura de seguimiento de rectángulos sucios (Dirty-Rect)
 * para rasterización incremental de capas sin dependencias del DOM.
 */

import { computeRectsUnionArea } from "./layerCompositorCore.js";

const MAX_DIRTY_RECTS = 8;
const MERGE_PAD_PX = 0;

/**
 * Crea un tracker de región sucia vacío con soporte multi-rect (hasta 8 regiones disjuntas para simetría).
 * @returns {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }}
 */
export function createDirtyTracker() {
  return {
    dirty: false,
    full: false,
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    rects: [],
  };
}

function addSubRect(tracker, lx, ty, rx, by) {
  const rects = tracker.rects;
  if (!Array.isArray(rects)) return;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (
      lx <= r.maxX + MERGE_PAD_PX &&
      rx >= r.minX - MERGE_PAD_PX &&
      ty <= r.maxY + MERGE_PAD_PX &&
      by >= r.minY - MERGE_PAD_PX
    ) {
      if (lx < r.minX) r.minX = lx;
      if (rx > r.maxX) r.maxX = rx;
      if (ty < r.minY) r.minY = ty;
      if (by > r.maxY) r.maxY = by;
      return;
    }
  }
  if (rects.length < MAX_DIRTY_RECTS) {
    rects.push({ minX: lx, minY: ty, maxX: rx, maxY: by });
    return;
  }
  // Elegir el rect existente cuyo merge agregue menor área desperdiciada
  let bestIdx = 0;
  let bestWaste = Infinity;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const ux0 = lx < r.minX ? lx : r.minX;
    const ux1 = rx > r.maxX ? rx : r.maxX;
    const uy0 = ty < r.minY ? ty : r.minY;
    const uy1 = by > r.maxY ? by : r.maxY;
    const uArea = (ux1 - ux0 + 1) * (uy1 - uy0 + 1);
    const rArea = (r.maxX - r.minX + 1) * (r.maxY - r.minY + 1);
    const waste = uArea - rArea;
    if (waste < bestWaste) {
      bestWaste = waste;
      bestIdx = i;
    }
  }
  const target = rects[bestIdx];
  if (lx < target.minX) target.minX = lx;
  if (rx > target.maxX) target.maxX = rx;
  if (ty < target.minY) target.minY = ty;
  if (by > target.maxY) target.maxY = by;
}

/**
 * Marca un píxel `(x, y)` como modificado dentro del tracker.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects?: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }} tracker
 * @param {number} x
 * @param {number} y
 */
export function markDirtyPixel(tracker, x, y) {
  tracker.dirty = true;
  if (tracker.full) return;
  if (x < tracker.minX) tracker.minX = x;
  if (x > tracker.maxX) tracker.maxX = x;
  if (y < tracker.minY) tracker.minY = y;
  if (y > tracker.maxY) tracker.maxY = y;
  addSubRect(tracker, x, y, x, y);
}

/**
 * Marca un rectángulo `[x0..x1] × [y0..y1]` (inclusive) como modificado dentro del tracker.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects?: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }} tracker
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 */
export function markDirtyRect(tracker, x0, y0, x1, y1) {
  tracker.dirty = true;
  if (tracker.full) return;
  const lx = x0 <= x1 ? x0 : x1;
  const rx = x0 <= x1 ? x1 : x0;
  const ty = y0 <= y1 ? y0 : y1;
  const by = y0 <= y1 ? y1 : y0;
  if (lx < tracker.minX) tracker.minX = lx;
  if (rx > tracker.maxX) tracker.maxX = rx;
  if (ty < tracker.minY) tracker.minY = ty;
  if (by > tracker.maxY) tracker.maxY = by;
  addSubRect(tracker, lx, ty, rx, by);
}

/**
 * Marca la totalidad de la capa como modificada (invalidación completa).
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects?: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }} tracker
 */
export function markDirtyFull(tracker) {
  tracker.dirty = true;
  tracker.full = true;
}

function resetTracker(tracker) {
  tracker.dirty = false;
  tracker.full = false;
  tracker.minX = Infinity;
  tracker.minY = Infinity;
  tracker.maxX = -Infinity;
  tracker.maxY = -Infinity;
  if (Array.isArray(tracker.rects)) tracker.rects.length = 0;
}

function getClampedSubRects(rawRects, w, h) {
  /** @type {Array<{ x: number, y: number, w: number, h: number }>} */
  const clamped = [];
  for (let i = 0; i < rawRects.length; i++) {
    const r = rawRects[i];
    const x0 = Math.max(0, Math.floor(r.minX));
    const y0 = Math.max(0, Math.floor(r.minY));
    const x1 = Math.min(w - 1, Math.ceil(r.maxX));
    const y1 = Math.min(h - 1, Math.ceil(r.maxY));
    if (x1 < x0 || y1 < y0) continue;
    clamped.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  const totalArea = computeRectsUnionArea(clamped);
  return { clamped, totalArea };
}

/**
 * Consume y resetea el rectángulo sucio único clampeado a `[0..w-1] × [0..h-1]`.
 * Promueve automáticamente a `{ full: true }` si el área supera el 50% del lienzo.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects?: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }} tracker
 * @param {number} w
 * @param {number} h
 * @returns {null | { full: true } | { full: false, x: number, y: number, w: number, h: number }}
 */
export function consumeDirtyRect(tracker, w, h) {
  if (!tracker.dirty || w <= 0 || h <= 0) {
    resetTracker(tracker);
    return null;
  }

  const isFull = tracker.full;
  const rawRects = Array.isArray(tracker.rects) && tracker.rects.length > 0
    ? tracker.rects.slice()
    : [{ minX: tracker.minX, minY: tracker.minY, maxX: tracker.maxX, maxY: tracker.maxY }];
  resetTracker(tracker);

  if (isFull) return { full: true };

  const { clamped } = getClampedSubRects(rawRects, w, h);
  if (clamped.length === 0) return null;

  let minX = clamped[0].x;
  let minY = clamped[0].y;
  let maxX = clamped[0].x + clamped[0].w - 1;
  let maxY = clamped[0].y + clamped[0].h - 1;
  for (let i = 1; i < clamped.length; i++) {
    const r = clamped[i];
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w - 1 > maxX) maxX = r.x + r.w - 1;
    if (r.y + r.h - 1 > maxY) maxY = r.y + r.h - 1;
  }

  const dw = maxX - minX + 1;
  const dh = maxY - minY + 1;
  if (dw * dh * 2 > w * h) {
    return { full: true };
  }
  return { full: false, x: minX, y: minY, w: dw, h: dh };
}

/**
 * Consume y resetea la lista de hasta 8 rectángulos sucios disjuntos clampeados a `[0..w-1] × [0..h-1]`.
 * Si se superan 8 regiones, fusiona por menor desperdicio de área y promueve a `{ full: true }` si el área total supera el 50%.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number, rects?: Array<{ minX: number, minY: number, maxX: number, maxY: number }> }} tracker
 * @param {number} w
 * @param {number} h
 * @returns {null | { full: true } | { full: false, rects: Array<{ x: number, y: number, w: number, h: number }> }}
 */
export function consumeDirtyRects(tracker, w, h) {
  if (!tracker.dirty || w <= 0 || h <= 0) {
    resetTracker(tracker);
    return null;
  }

  const isFull = tracker.full;
  const rawRects = Array.isArray(tracker.rects) && tracker.rects.length > 0
    ? tracker.rects.slice()
    : [{ minX: tracker.minX, minY: tracker.minY, maxX: tracker.maxX, maxY: tracker.maxY }];
  resetTracker(tracker);

  if (isFull) return { full: true };

  const { clamped, totalArea } = getClampedSubRects(rawRects, w, h);
  if (clamped.length === 0) return null;
  if (totalArea * 2 > w * h) {
    return { full: true };
  }
  return { full: false, rects: clamped };
}
