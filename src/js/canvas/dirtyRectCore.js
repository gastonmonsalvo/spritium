// @ts-check
/**
 * dirtyRectCore.js: Lógica pura de seguimiento de rectángulos sucios (Dirty-Rect)
 * para rasterización incremental de capas sin dependencias del DOM.
 */

/**
 * Crea un tracker de región sucia vacío.
 * @returns {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number }}
 */
export function createDirtyTracker() {
  return {
    dirty: false,
    full: false,
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
}

/**
 * Marca un píxel `(x, y)` como modificado dentro del tracker.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number }} tracker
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
}

/**
 * Marca un rectángulo `[x0..x1] × [y0..y1]` (inclusive) como modificado dentro del tracker.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number }} tracker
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
}

/**
 * Marca la totalidad de la capa como modificada (invalidación completa).
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number }} tracker
 */
export function markDirtyFull(tracker) {
  tracker.dirty = true;
  tracker.full = true;
}

/**
 * Consume y resetea el rectángulo sucio clampeado a `[0..w-1] × [0..h-1]`.
 * Promueve automáticamente a `{ full: true }` si el área supera el 50% del lienzo.
 * @param {{ dirty: boolean, full: boolean, minX: number, minY: number, maxX: number, maxY: number }} tracker
 * @param {number} w
 * @param {number} h
 * @returns {null | { full: true } | { full: false, x: number, y: number, w: number, h: number }}
 */
export function consumeDirtyRect(tracker, w, h) {
  if (!tracker.dirty || w <= 0 || h <= 0) {
    tracker.dirty = false;
    tracker.full = false;
    tracker.minX = Infinity;
    tracker.minY = Infinity;
    tracker.maxX = -Infinity;
    tracker.maxY = -Infinity;
    return null;
  }

  const isFull = tracker.full;
  const rawMinX = tracker.minX;
  const rawMinY = tracker.minY;
  const rawMaxX = tracker.maxX;
  const rawMaxY = tracker.maxY;

  tracker.dirty = false;
  tracker.full = false;
  tracker.minX = Infinity;
  tracker.minY = Infinity;
  tracker.maxX = -Infinity;
  tracker.maxY = -Infinity;

  if (isFull) return { full: true };

  const x0 = Math.max(0, Math.floor(rawMinX));
  const y0 = Math.max(0, Math.floor(rawMinY));
  const x1 = Math.min(w - 1, Math.ceil(rawMaxX));
  const y1 = Math.min(h - 1, Math.ceil(rawMaxY));
  if (x1 < x0 || y1 < y0) return null;

  const dw = x1 - x0 + 1;
  const dh = y1 - y0 + 1;
  if (dw * dh * 2 >= w * h) {
    return { full: true };
  }
  return { full: false, x: x0, y: y0, w: dw, h: dh };
}
