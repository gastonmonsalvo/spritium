// @ts-check
/**
 * rotSpriteCore.js: Núcleo matemático puro de RotSprite (bounds opacos, Scale2x/EPX,
 * rectángulo destino, cuantización OKLab y rotación Scale2x sobre buffers planos)
 * sin dependencias del DOM ni de estado global.
 */

import { rgbToOklab } from "../core/color.js";

/** Calcula el bounding box de píxeles no transparentes dentro de `region` (o todo el grid). */
export function getOpaqueBounds(grid, region = null, outOfBounds = []) {
  const gh = grid.length;
  const gw = grid[0]?.length || gh;
  const x0 = region ? Math.max(0, region.x) : 0;
  const y0 = region ? Math.max(0, region.y) : 0;
  const x1 = region ? Math.min(gw, region.x + region.w) : gw;
  const y1 = region ? Math.min(gh, region.y + region.h) : gh;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (grid[y]?.[x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  for (const [ox, oy, val] of outOfBounds || []) {
    if (val === 0) continue;
    if (region && (ox < region.x || ox >= region.x + region.w || oy < region.y || oy >= region.y + region.h)) continue;
    if (ox < minX) minX = ox;
    if (ox > maxX) maxX = ox;
    if (oy < minY) minY = oy;
    if (oy > maxY) maxY = oy;
  }
  if (maxX < minX) return null;
  return { minX, minY, maxX, maxY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Escala un buffer plano `w × h` al doble (`2w × 2h`) mediante el filtro Scale2x / EPX. */
export function scale2xFlat(src, w, h) {
  const nw = w * 2;
  const nh = h * 2;
  const out = new Int32Array(nw * nh);
  for (let y = 0; y < h; y++) {
    const yOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = src[yOff + x];
      const a = y > 0 ? src[(y - 1) * w + x] : 0;
      const b = x < w - 1 ? src[yOff + x + 1] : 0;
      const c = x > 0 ? src[yOff + x - 1] : 0;
      const d = y < h - 1 ? src[(y + 1) * w + x] : 0;
      let p1 = p;
      let p2 = p;
      let p3 = p;
      let p4 = p;
      if (c === a && c !== d && a !== b) p1 = a;
      if (a === b && a !== c && b !== d) p2 = b;
      if (d === c && d !== b && c !== a) p3 = c;
      if (b === d && b !== a && d !== c) p4 = d;
      const r0 = y * 2 * nw + x * 2;
      const r1 = r0 + nw;
      out[r0] = p1;
      out[r0 + 1] = p2;
      out[r1] = p3;
      out[r1 + 1] = p4;
    }
  }
  return { data: out, w: nw, h: nh };
}

/**
 * Calcula el rectángulo de salida en el lienzo destino para una rotación RotSprite.
 */
export function computeTargetRect(srcSelection, bounds, gw, gh) {
  const { minX, minY, maxX, maxY, w: bw, h: bh } = bounds;
  const centerX = (minX + maxX + 1) / 2;
  const centerY = (minY + maxY + 1) / 2;
  if (srcSelection) {
    const dstX0 = srcSelection.x;
    const dstY0 = srcSelection.y;
    const dstX1 = Math.min(gw - 1, srcSelection.x + srcSelection.w - 1);
    const dstY1 = Math.min(gh - 1, srcSelection.y + srcSelection.h - 1);
    return {
      centerX,
      centerY,
      dstX0,
      dstY0,
      dstX1,
      dstY1,
      outW: Math.max(1, dstX1 - dstX0 + 1),
      outH: Math.max(1, dstY1 - dstY0 + 1),
    };
  }
  const diag = Math.ceil(Math.hypot(bw, bh)) + 2;
  const dstX0 = Math.floor(centerX - diag / 2);
  const dstY0 = Math.floor(centerY - diag / 2);
  return {
    centerX,
    centerY,
    dstX0,
    dstY0,
    dstX1: Math.min(gw - 1, dstX0 + diag - 1),
    dstY1: Math.min(gh - 1, dstY0 + diag - 1),
    outW: diag,
    outH: diag,
  };
}

/**
 * Encuentra el índice de paleta más cercano en espacio perceptual OKLab con memoización.
 */
export function findNearestOklabIndex(r, g, b, usedEntries, oklabCache) {
  const key = (r << 16) | (g << 8) | b;
  const cached = oklabCache.get(key);
  if (cached !== undefined) return cached;
  const [pL, pA, pB] = rgbToOklab(r, g, b);
  let bestDist = Infinity;
  let bestIdx = usedEntries[0].idx;
  for (let i = 0; i < usedEntries.length; i++) {
    const [tL, tA, tB] = usedEntries[i].lab;
    const d = (pL - tL) ** 2 + (pA - tA) ** 2 + (pB - tB) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = usedEntries[i].idx;
    }
  }
  oklabCache.set(key, bestIdx);
  return bestIdx;
}

/**
 * Ejecuta rotación RotSprite pura (Scale2x ×4/×8 + rotación inversa) escribiendo sobre `targetGrid`.
 */
export function rotateScale2xIntoGrid(srcGrid, targetGrid, bounds, rect, totalDeg) {
  const { minX, minY, maxX, maxY, w: bw, h: bh } = bounds;
  let buf = new Int32Array(bw * bh);
  for (let r = 0; r < bh; r++) {
    for (let c = 0; c < bw; c++) {
      buf[r * bw + c] = srcGrid[minY + r][minX + c];
    }
  }
  const passes = Math.max(bw, bh) > 96 ? 2 : 3;
  const scale = 1 << passes;
  let upW = bw;
  let upH = bh;
  for (let i = 0; i < passes; i++) {
    const res = scale2xFlat(buf, upW, upH);
    buf = res.data;
    upW = res.w;
    upH = res.h;
  }

  const objCx = (minX + maxX) / 2;
  const objCy = (minY + maxY) / 2;
  const upCx = (upW - 1) / 2;
  const upCy = (upH - 1) / 2;
  const rad = (-totalDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  for (let y = Math.max(0, rect.dstY0); y <= rect.dstY1; y++) {
    const dy = y - objCy;
    for (let x = Math.max(0, rect.dstX0); x <= rect.dstX1; x++) {
      const dx = x - objCx;
      const sx = Math.round((dx * cosA - dy * sinA) * scale + upCx);
      const sy = Math.round((dx * sinA + dy * cosA) * scale + upCy);
      if (sx >= 0 && sx < upW && sy >= 0 && sy < upH && buf[sy * upW + sx] !== 0) {
        targetGrid[y][x] = buf[sy * upW + sx];
      }
    }
  }
}
