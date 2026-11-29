// @ts-check
/**
 * paletteSortCore.js: Núcleo puro de ordenamiento y filtrado perceptual (OKLab/OKLCH)
 * de la vista de paleta, sin mutar índices ni dependencias de DOM.
 */

import { parseColorToRgb, rgbToOklab } from "../core/color.js";

export const PALETTE_SWATCH_SIZES = Object.freeze({
  s: 16,
  m: 22,
  l: 30,
  xl: 38,
});

export const VALID_PALETTE_SORT_MODES = Object.freeze([
  "default",
  "hue",
  "luminance",
  "saturation",
  "usage",
]);

export const MIN_PALETTE_BOX_HEIGHT = 72;
export const MAX_PALETTE_BOX_HEIGHT = 480;

/**
 * Normaliza la altura personalizada de la caja de paleta (`null` = automática).
 * @param {number | null | undefined} val
 * @returns {number | null}
 */
export function normalizePaletteBoxHeight(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(MIN_PALETTE_BOX_HEIGHT, Math.min(MAX_PALETTE_BOX_HEIGHT, Math.round(num)));
}

/**
 * Normaliza un tamaño de swatch (`s`, `m`, `l`, `xl`).
 * @param {string | undefined | null} size
 * @returns {"s" | "m" | "l" | "xl"}
 */
export function normalizeSwatchSizeKey(size) {
  if (size === "s" || size === "m" || size === "l" || size === "xl") return size;
  return "m";
}

/**
 * Calcula las coordenadas perceptuales OKLab/OKLCH de un color CSS/hex.
 * @param {string} hexColor
 * @returns {{ L: number, C: number, H: number, isNeutral: boolean }}
 */
export function getColorOklchMetrics(hexColor) {
  const rgb = parseColorToRgb(hexColor);
  if (!rgb) return { L: 0, C: 0, H: 0, isNeutral: true };
  const [L, a, b] = rgbToOklab(rgb[0], rgb[1], rgb[2]);
  const C = Math.hypot(a, b);
  const isNeutral = C < 0.025;
  const H = isNeutral ? -1 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { L, C, H, isNeutral };
}

/**
 * Cuenta la frecuencia de uso de cada índice de color en las grillas activas.
 * @param {{
 *   layers?: Array<any>,
 *   grid?: number[][],
 *   frames?: Array<any>,
 *   includeAllFrames?: boolean,
 * }} params
 * @returns {Map<number, number>}
 */
export function computePaletteUsageCounts({
  layers = null,
  grid = null,
  frames = null,
  includeAllFrames = false,
} = {}) {
  /** @type {Map<number, number>} */
  const counts = new Map();
  const visitedGrids = new Set();

  const tallyGrid = (g) => {
    if (!Array.isArray(g) || visitedGrids.has(g)) return;
    visitedGrids.add(g);
    for (let y = 0; y < g.length; y++) {
      const row = g[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x++) {
        const idx = row[x];
        if (idx > 0) {
          counts.set(idx, (counts.get(idx) || 0) + 1);
        }
      }
    }
  };

  if (includeAllFrames && Array.isArray(frames) && frames.length) {
    for (const frame of frames) {
      for (const layer of frame?.layers || []) {
        if (layer?.grid) tallyGrid(layer.grid);
      }
    }
  } else if (Array.isArray(layers) && layers.length) {
    for (const layer of layers) {
      if (layer?.grid) tallyGrid(layer.grid);
    }
  }

  if (grid) tallyGrid(grid);
  return counts;
}

/**
 * Ordena y filtra visualmente las entradas de paleta sin alterar sus índices originales.
 * @param {Array<{ idx: number, hex: string }>} entries
 * @param {{
 *   mode?: "default" | "hue" | "luminance" | "saturation" | "usage",
 *   dir?: "asc" | "desc",
 *   onlyUsed?: boolean,
 *   usageCounts?: Map<number, number> | Record<number, number> | null,
 * }} [options]
 * @returns {Array<{ idx: number, hex: string, usage: number }>}
 */
export function sortPaletteEntries(
  entries,
  { mode = "default", dir = "asc", onlyUsed = false, usageCounts = null } = {},
) {
  const safeMode = VALID_PALETTE_SORT_MODES.includes(mode) ? mode : "default";
  const sign = dir === "desc" ? -1 : 1;

  const getCount = (idx) => {
    if (!usageCounts) return 0;
    if (usageCounts instanceof Map) return usageCounts.get(idx) || 0;
    return Number(usageCounts[idx] || 0);
  };

  const enriched = (entries || []).map((entry, order) => ({
    idx: entry.idx,
    hex: entry.hex,
    order,
    usage: getCount(entry.idx),
    metrics: safeMode === "default" || safeMode === "usage" ? null : getColorOklchMetrics(entry.hex),
  }));

  const filtered = onlyUsed ? enriched.filter((e) => e.usage > 0) : enriched;

  if (safeMode === "default") {
    return (dir === "desc" ? [...filtered].reverse() : filtered).map(({ idx, hex, usage }) => ({
      idx,
      hex,
      usage,
    }));
  }

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    if (safeMode === "usage") {
      cmp = a.usage - b.usage;
      if (cmp === 0) cmp = a.order - b.order;
      return cmp * sign;
    }

    const ma = a.metrics;
    const mb = b.metrics;

    if (safeMode === "hue") {
      // Neutros agrupados antes que cromáticos (en asc) para que no ensucien el arco de matiz.
      if (ma.isNeutral !== mb.isNeutral) {
        cmp = ma.isNeutral ? -1 : 1;
      } else if (ma.isNeutral && mb.isNeutral) {
        cmp = ma.L - mb.L;
      } else {
        const bucketA = Math.floor(ma.H / 12);
        const bucketB = Math.floor(mb.H / 12);
        cmp = bucketA !== bucketB ? bucketA - bucketB : ma.L - mb.L || ma.H - mb.H;
      }
    } else if (safeMode === "luminance") {
      cmp = ma.L - mb.L || ma.C - mb.C;
    } else if (safeMode === "saturation") {
      cmp = ma.C - mb.C || ma.L - mb.L;
    }

    if (cmp === 0) cmp = a.order - b.order;
    return cmp * sign;
  });

  return sorted.map(({ idx, hex, usage }) => ({ idx, hex, usage }));
}
