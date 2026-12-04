/**
 * pixelFilters.js: Filtros de píxeles y ajustes de color/textura (Jumble, Blur, Noise y HSL).
 */

import { state, getGridDims } from "../core/state.js";
import { markActiveLayerDirtyRect } from "../canvas/canvas.js";
import { parseColorToRgb, rgbToOklab } from "../core/color.js";
import { getBrushShapeOffsets } from "./customBrushCore.js";
import { isInsideSelection, wrapCoordX, wrapCoordY } from "./selectionOps.js";
import { buildPaletteQuantizer, findNearestPaletteIndex } from "./paletteQuantizeCore.js";

let cachedFilterPaletteSig = "";
let cachedFilterResources = null;

/**
 * Invalida manualmente la caché del cuantizador OKLab y LUT RGB de filtros de píxeles.
 */
export function invalidateFilterPaletteCache() {
  cachedFilterPaletteSig = "";
  cachedFilterResources = null;
}

function getCachedFilterResources() {
  const map = state.paletteMap || {};
  const keys = Object.keys(map);
  let sig = String(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = map[k];
    if (v) sig += `|${k}:${v}`;
  }
  if (cachedFilterResources && sig === cachedFilterPaletteSig) {
    return cachedFilterResources;
  }

  const quantizer = buildPaletteQuantizer(map, parseColorToRgb, rgbToOklab, { withOklab: true });
  let maxIdx = 0;
  for (let i = 0; i < keys.length; i++) {
    const idx = Number(keys[i]);
    if (idx > maxIdx && Number.isFinite(idx)) maxIdx = idx;
  }
  const rgbFlat = new Uint8Array((maxIdx + 1) * 3);
  const validIdx = new Uint8Array(maxIdx + 1);
  for (let i = 0; i < keys.length; i++) {
    const idx = Number(keys[i]);
    const hex = map[keys[i]];
    if (idx > 0 && idx <= maxIdx && hex) {
      const rgb = parseColorToRgb(hex);
      if (rgb) {
        const off = idx * 3;
        rgbFlat[off] = rgb[0];
        rgbFlat[off + 1] = rgb[1];
        rgbFlat[off + 2] = rgb[2];
        validIdx[idx] = 1;
      }
    }
  }

  cachedFilterPaletteSig = sig;
  cachedFilterResources = { quantizer, rgbFlat, validIdx, maxIdx };
  return cachedFilterResources;
}

let blurScratchCap = 1024;
let blurScratchX = new Int32Array(blurScratchCap);
let blurScratchY = new Int32Array(blurScratchCap);
let blurScratchC = new Int32Array(blurScratchCap);

function ensureBlurScratch(needed) {
  if (needed <= blurScratchCap) return;
  while (blurScratchCap < needed) blurScratchCap *= 2;
  blurScratchX = new Int32Array(blurScratchCap);
  blurScratchY = new Int32Array(blurScratchCap);
  blurScratchC = new Int32Array(blurScratchCap);
}

function createMulberry32(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Jumble Tool: mezcla aleatoriamente (permutación Fisher-Yates) los píxeles dentro del pincel.
 * @param {number} cx
 * @param {number} cy
 * @param {number} [brushSize=state.brushSize]
 * @param {"square" | "circle" | "line" | string} [brushShape=state.brushShape]
 */
export function applyJumbleAt(cx, cy, brushSize = state.brushSize, brushShape = state.brushShape || "square") {
  const { w: gw, h: gh } = getGridDims();
  const size = Math.max(2, Math.min(256, Math.round(Number(brushSize) || 3)));
  const offsets = getBrushShapeOffsets(size, brushShape);
  ensureBlurScratch(offsets.length);
  const grid = state.grid;
  const hasSel = Boolean(state.selection);

  let count = 0;
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0; i < offsets.length; i++) {
    const x = wrapCoordX(cx + offsets[i][0], gw);
    const y = wrapCoordY(cy + offsets[i][1], gh);
    if (x < 0 || x >= gw || y < 0 || y >= gh) continue;
    if (hasSel && !isInsideSelection(x, y)) continue;
    blurScratchX[count] = x;
    blurScratchY[count] = y;
    blurScratchC[count] = grid[y][x];
    count++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  if (count < 2) return;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = blurScratchC[i];
    blurScratchC[i] = blurScratchC[j];
    blurScratchC[j] = tmp;
  }
  for (let i = 0; i < count; i++) {
    grid[blurScratchY[i]][blurScratchX[i]] = blurScratchC[i];
  }
  markActiveLayerDirtyRect(minX, minY, maxX, maxY);
  state.isDirtySinceImport = true;
}

/**
 * Blur Tool: suaviza píxeles dentro del pincel promediando vecindad 3×3
 * y proyectando al índice más cercano de la paleta activa.
 * @param {number} cx
 * @param {number} cy
 * @param {number} [brushSize=state.brushSize]
 * @param {"square" | "circle" | "line" | string} [brushShape=state.brushShape]
 */
export function applyBlurAt(cx, cy, brushSize = state.brushSize, brushShape = state.brushShape || "square") {
  const { w: gw, h: gh } = getGridDims();
  const size = Math.max(1, Math.min(256, Math.round(Number(brushSize) || 1)));
  const offsets = getBrushShapeOffsets(size, brushShape);

  const { quantizer, rgbFlat, validIdx, maxIdx } = getCachedFilterResources();
  if (quantizer.count === 0) return;

  ensureBlurScratch(offsets.length);
  const grid = state.grid;
  const hasSel = Boolean(state.selection);
  let count = 0;
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0; i < offsets.length; i++) {
    const x = wrapCoordX(cx + offsets[i][0], gw);
    const y = wrapCoordY(cy + offsets[i][1], gh);
    if (x < 0 || x >= gw || y < 0 || y >= gh) continue;
    if (hasSel && !isInsideSelection(x, y)) continue;
    if (grid[y][x] === 0) continue;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let weightSum = 0;
    const ny0 = y > 0 ? y - 1 : 0;
    const ny1 = y + 1 < gh ? y + 1 : gh - 1;
    const nx0 = x > 0 ? x - 1 : 0;
    const nx1 = x + 1 < gw ? x + 1 : gw - 1;

    for (let sy = ny0; sy <= ny1; sy++) {
      const sRow = grid[sy];
      for (let sx = nx0; sx <= nx1; sx++) {
        const sIdx = sRow[sx];
        if (sIdx <= 0 || sIdx > maxIdx || !validIdx[sIdx]) continue;
        const off = sIdx * 3;
        const w = sx === x && sy === y ? 2 : 1;
        sumR += rgbFlat[off] * w;
        sumG += rgbFlat[off + 1] * w;
        sumB += rgbFlat[off + 2] * w;
        weightSum += w;
      }
    }

    if (weightSum === 0) continue;
    const bestIdx = findNearestPaletteIndex(quantizer, sumR / weightSum, sumG / weightSum, sumB / weightSum, { useOklab: false });
    blurScratchX[count] = x;
    blurScratchY[count] = y;
    blurScratchC[count] = bestIdx;
    count++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  for (let i = 0; i < count; i++) {
    grid[blurScratchY[i]][blurScratchX[i]] = blurScratchC[i];
  }
  if (count > 0) {
    markActiveLayerDirtyRect(minX, minY, maxX, maxY);
    state.isDirtySinceImport = true;
  }
}

/**
 * Noise Brush: aplica textura de ruido cuantizada en OKLab a la paleta activa dentro del pincel.
 * Soporta modo `"monochrome"` (escalar), `"rgb"` (color por canal) y `"grayscale"` (luminiscencia B&N).
 * @param {number} cx
 * @param {number} cy
 * @param {number} [brushSize=state.brushSize]
 * @param {"monochrome"|"rgb"|"grayscale"} [mode=state.noiseBrushMode]
 * @param {"square" | "circle" | "line" | string} [brushShape=state.brushShape]
 */
export function applyNoiseAt(
  cx,
  cy,
  brushSize = state.brushSize,
  mode = state.noiseBrushMode || "monochrome",
  brushShape = state.brushShape || "square",
) {
  const { w: gw, h: gh } = getGridDims();
  const size = Math.max(1, Math.min(256, Math.round(Number(brushSize) || 1)));
  const offsets = getBrushShapeOffsets(size, brushShape);
  const { quantizer, rgbFlat, validIdx, maxIdx } = getCachedFilterResources();
  if (quantizer.count === 0) return;

  const grid = state.grid;
  const hasSel = Boolean(state.selection);
  const isGrayscale = mode === "grayscale";
  const isRgb = mode === "rgb";
  let changed = false;
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0; i < offsets.length; i++) {
    const x = wrapCoordX(cx + offsets[i][0], gw);
    const y = wrapCoordY(cy + offsets[i][1], gh);
    if (x < 0 || x >= gw || y < 0 || y >= gh) continue;
    if (hasSel && !isInsideSelection(x, y)) continue;
    const row = grid[y];
    const curIdx = row[x];
    if (curIdx <= 0 || curIdx > maxIdx || !validIdx[curIdx]) continue;
    if (Math.random() > 0.55) continue;

    const off = curIdx * 3;
    const r0 = rgbFlat[off];
    const g0 = rgbFlat[off + 1];
    const b0 = rgbFlat[off + 2];

    let nr;
    let ng;
    let nb;
    if (isGrayscale) {
      const luma = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
      const d = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 64);
      const gray = luma + d;
      nr = gray < 0 ? 0 : gray > 255 ? 255 : gray;
      ng = nr;
      nb = nr;
    } else if (isRgb) {
      const dR = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 64);
      const dG = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 64);
      const dB = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 64);
      nr = r0 + dR;
      ng = g0 + dG;
      nb = b0 + dB;
      nr = nr < 0 ? 0 : nr > 255 ? 255 : nr;
      ng = ng < 0 ? 0 : ng > 255 ? 255 : ng;
      nb = nb < 0 ? 0 : nb > 255 ? 255 : nb;
    } else {
      const delta = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 64);
      nr = r0 + delta;
      ng = g0 + delta;
      nb = b0 + delta;
      nr = nr < 0 ? 0 : nr > 255 ? 255 : nr;
      ng = ng < 0 ? 0 : ng > 255 ? 255 : ng;
      nb = nb < 0 ? 0 : nb > 255 ? 255 : nb;
    }

    row[x] = findNearestPaletteIndex(quantizer, nr, ng, nb, { useOklab: true });
    changed = true;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  if (changed) {
    markActiveLayerDirtyRect(minX, minY, maxX, maxY);
    state.isDirtySinceImport = true;
  }
}

/**
 * Filtro de Ruido Pixel-Art Safe para la capa o selección activa, cuantizando en OKLab
 * a los colores de la paleta activa para no introducir colores sucios.
 * @param {{intensity?: number, paintedOnly?: boolean, monochrome?: boolean, grayscale?: boolean, seed?: number}} [options]
 * @returns {boolean} True si se modificó al menos un píxel.
 */
export function applyNoiseToRegion({ intensity = 25, paintedOnly = true, monochrome = true, grayscale = false, seed = 1 } = {}) {
  const { w: gw, h: gh } = getGridDims();
  const { quantizer, rgbFlat, validIdx, maxIdx } = getCachedFilterResources();
  if (quantizer.count === 0) return false;
  const sel = state.selection;
  const hasSel = Boolean(sel);
  const yStart = hasSel ? Math.max(0, sel.y) : 0;
  const yEnd = hasSel ? Math.min(gh - 1, sel.y + sel.h - 1) : gh - 1;
  const xStart = hasSel ? Math.max(0, sel.x) : 0;
  const xEnd = hasSel ? Math.min(gw - 1, sel.x + sel.w - 1) : gw - 1;

  const rand = createMulberry32(seed);
  const strength = Math.max(0.05, Math.min(1, (Number(intensity) || 25) / 100)) * 96;
  const curCol = state.currentColorIndex;
  const fbR = curCol > 0 && curCol <= maxIdx && validIdx[curCol] ? rgbFlat[curCol * 3] : 128;
  const fbG = curCol > 0 && curCol <= maxIdx && validIdx[curCol] ? rgbFlat[curCol * 3 + 1] : 128;
  const fbB = curCol > 0 && curCol <= maxIdx && validIdx[curCol] ? rgbFlat[curCol * 3 + 2] : 128;

  let changed = false;
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  for (let y = yStart; y <= yEnd; y++) {
    const row = state.grid[y];
    for (let x = xStart; x <= xEnd; x++) {
      if (hasSel && !isInsideSelection(x, y)) continue;
      const curIdx = row[x];
      if (paintedOnly && !curIdx) continue;
      let r0 = fbR;
      let g0 = fbG;
      let b0 = fbB;
      if (curIdx > 0 && curIdx <= maxIdx && validIdx[curIdx]) {
        const off = curIdx * 3;
        r0 = rgbFlat[off];
        g0 = rgbFlat[off + 1];
        b0 = rgbFlat[off + 2];
      }
      const dR = (rand() * 2 - 1) * strength;
      let nr;
      let ng;
      let nb;
      if (grayscale) {
        const luma = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        const gray = luma + dR;
        nr = gray < 0 ? 0 : gray > 255 ? 255 : gray;
        ng = nr;
        nb = nr;
      } else {
        const dG = monochrome ? dR : (rand() * 2 - 1) * strength;
        const dB = monochrome ? dR : (rand() * 2 - 1) * strength;
        nr = Math.max(0, Math.min(255, r0 + dR));
        ng = Math.max(0, Math.min(255, g0 + dG));
        nb = Math.max(0, Math.min(255, b0 + dB));
      }
      const nextIdx = findNearestPaletteIndex(quantizer, nr, ng, nb, { useOklab: true });
      if (nextIdx !== curIdx) {
        row[x] = nextIdx;
        changed = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (changed) {
    markActiveLayerDirtyRect(minX, minY, maxX, maxY);
    state.isDirtySinceImport = true;
  }
  return changed;
}

function rgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  if (s <= 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Ajusta Tono (H), Saturación (S) y Brillo (L) sobre la capa o selección activa.
 * @param {{ hueShift?: number, satShift?: number, lightShift?: number, snapToPalette?: boolean }} [opts]
 * @returns {boolean}
 */
export function applyHslToRegion({ hueShift = 0, satShift = 0, lightShift = 0, snapToPalette = true } = {}) {
  if (hueShift === 0 && satShift === 0 && lightShift === 0) return false;
  const { w: gw, h: gh } = getGridDims();
  const cachedRes = snapToPalette ? getCachedFilterResources() : null;
  const quantizer = cachedRes ? cachedRes.quantizer : null;
  if (snapToPalette && (!quantizer || quantizer.count === 0)) return false;

  const existingByHex = new Map();
  let maxIdx = 39;
  if (!snapToPalette) {
    for (const [k, hex] of Object.entries(state.paletteMap || {})) {
      const n = Number(k);
      if (n !== 0 && n < 9000 && hex) {
        existingByHex.set(hex.toLowerCase(), n);
        if (n > maxIdx) maxIdx = n;
      }
    }
  }

  const sel = state.selection;
  const hasSel = Boolean(sel);
  const yStart = hasSel ? Math.max(0, sel.y) : 0;
  const yEnd = hasSel ? Math.min(gh - 1, sel.y + sel.h - 1) : gh - 1;
  const xStart = hasSel ? Math.max(0, sel.x) : 0;
  const xEnd = hasSel ? Math.min(gw - 1, sel.x + sel.w - 1) : gw - 1;

  const remap = new Map();
  let changed = false;
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;
  const toHex = (r, g, b) =>
    `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toLowerCase()}`;

  for (let y = yStart; y <= yEnd; y++) {
    const row = state.grid[y];
    for (let x = xStart; x <= xEnd; x++) {
      if (hasSel && !isInsideSelection(x, y)) continue;
      const curIdx = row[x];
      if (!curIdx) continue;

      let nextIdx = remap.get(curIdx);
      if (nextIdx === undefined) {
        const rgb = parseColorToRgb(state.paletteMap[curIdx]);
        if (!rgb) {
          nextIdx = curIdx;
        } else {
          const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
          const nh = (((h + hueShift / 360) % 1) + 1) % 1;
          const ns = Math.max(0, Math.min(1, s + satShift / 100));
          const nl = Math.max(0, Math.min(1, l + lightShift / 100));
          const [nr, ng, nb] = hslToRgb(nh, ns, nl);

          if (snapToPalette) {
            nextIdx = findNearestPaletteIndex(quantizer, nr, ng, nb, { useOklab: true });
          } else {
            const hex = toHex(nr, ng, nb);
            nextIdx = existingByHex.get(hex);
            if (nextIdx === undefined) {
              maxIdx += 1;
              state.paletteMap[maxIdx] = hex;
              existingByHex.set(hex, maxIdx);
              if (!state.customColorIndices.includes(maxIdx)) state.customColorIndices.push(maxIdx);
              nextIdx = maxIdx;
            }
          }
        }
        remap.set(curIdx, nextIdx);
      }

      if (nextIdx !== curIdx) {
        row[x] = nextIdx;
        changed = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (changed) {
    markActiveLayerDirtyRect(minX, minY, maxX, maxY);
    state.isDirtySinceImport = true;
  }
  return changed;
}
