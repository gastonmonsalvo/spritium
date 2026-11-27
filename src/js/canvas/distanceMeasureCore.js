// @ts-check
/**
 * distanceMeasureCore.js: Cálculo puro de bounding box y distancias X/Y al borde del lienzo
 * sin dependencias del DOM ni de estado global.
 */

export const MEASURE_TOOLS = new Set([
  "move",
  "select",
  "ellipseSelect",
  "triangleSelect",
  "lasso",
  "magicSelect",
]);

/**
 * Indica si la herramienta dada habilita la medición de distancias con `Ctrl`.
 * @param {string} toolName
 * @returns {boolean}
 */
export function isMeasureToolSupported(toolName) {
  return MEASURE_TOOLS.has(toolName);
}

/**
 * Calcula el bounding box de la selección o de los píxeles pintados de una capa dada.
 * @param {{
 *   w: number,
 *   h: number,
 *   selection?: Set<string> | null,
 *   activeLayer?: { type?: string, grid?: any[][] } | null,
 * }} params
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number, w: number, h: number, left: number, right: number, top: number, bottom: number } | null}
 */
export function computeMeasureBoundsFromData({ w, h, selection, activeLayer }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  if (selection && selection.size > 0) {
    for (const key of selection) {
      const [sx, sy] = String(key).split(",").map(Number);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      if (sx < minX) minX = sx;
      if (sy < minY) minY = sy;
      if (sx + 1 > maxX) maxX = sx + 1;
      if (sy + 1 > maxY) maxY = sy + 1;
    }
  } else {
    const grid = activeLayer?.type !== "folder" ? activeLayer?.grid : null;
    if (!Array.isArray(grid)) return null;
    for (let y = 0; y < Math.min(h, grid.length); y++) {
      const row = grid[y];
      if (!Array.isArray(row)) continue;
      for (let x = 0; x < Math.min(w, row.length); x++) {
        if (row[x] && row[x] !== 0) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x + 1 > maxX) maxX = x + 1;
          if (y + 1 > maxY) maxY = y + 1;
        }
      }
    }
  }

  if (!Number.isFinite(minX)) return null;
  minX = Math.max(0, Math.min(w, minX));
  minY = Math.max(0, Math.min(h, minY));
  maxX = Math.max(0, Math.min(w, maxX));
  maxY = Math.max(0, Math.min(h, maxY));

  return {
    minX,
    minY,
    maxX,
    maxY,
    w,
    h,
    left: minX,
    right: Math.max(0, w - maxX),
    top: minY,
    bottom: Math.max(0, h - maxY),
  };
}
