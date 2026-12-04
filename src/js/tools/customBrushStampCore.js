// @ts-check
/**
 * customBrushStampCore.js: Núcleo puro de alto rendimiento para pinceles personalizados.
 * Compila sellos en TypedArrays (`Int16Array`/`Int32Array`), mantiene índice O(1) de paleta,
 * deltas direccionales de frente de avance para modo tint/monocromo y pase inverso
 * generacional para modo color multicolor (paridad 100% bit-a-bit, 0 allocations por punto).
 */

const geomCache = new Map();
const MAX_GEOM_CACHE = 32;

let palCacheRef = null;
let palCacheCount = -1;
let palCacheSig = "";
/** @type {Map<string, number>} */
let palHexToIdx = new Map();
let palMaxIdx = 0;

let pathVisited = new Uint32Array(0);
let pathVisitedGw = 0;
let pathVisitedGh = 0;
let pathGen = 0;

function computePaletteSig(paletteMap) {
  if (!paletteMap || typeof paletteMap !== "object") return { count: 0, sig: "" };
  const keys = Object.keys(paletteMap);
  let sig = `${keys.length}|`;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = paletteMap[k];
    if (v) sig += `${k}:${v};`;
  }
  return { count: keys.length, sig };
}

function ensurePaletteLookup(paletteMap) {
  const keys = paletteMap ? Object.keys(paletteMap) : [];
  if (paletteMap === palCacheRef && keys.length === palCacheCount) {
    const { sig } = computePaletteSig(paletteMap);
    if (sig === palCacheSig) return palCacheSig;
    palCacheSig = sig;
  } else {
    const { count, sig } = computePaletteSig(paletteMap);
    palCacheRef = paletteMap;
    palCacheCount = count;
    palCacheSig = sig;
  }

  palHexToIdx = new Map();
  palMaxIdx = 0;
  for (let i = 0; i < keys.length; i++) {
    const idx = Number(keys[i]);
    const v = paletteMap[keys[i]];
    if (idx > 0) {
      if (idx > palMaxIdx) palMaxIdx = idx;
      if (v) {
        const norm = String(v).toLowerCase();
        if (!palHexToIdx.has(norm)) palHexToIdx.set(norm, idx);
      }
    }
  }
  return palCacheSig;
}

/**
 * Resuelve un color hex al índice de `paletteMap` en O(1) usando caché interno,
 * agregando la entrada al mapa si aún no existía.
 * @param {string} hex
 * @param {Record<number, string|null>} paletteMap
 * @returns {number}
 */
export function resolvePaletteHexFast(hex, paletteMap) {
  ensurePaletteLookup(paletteMap);
  const norm = String(hex || "").toLowerCase();
  const existing = palHexToIdx.get(norm);
  if (existing !== undefined) return existing;
  const nextIdx = palMaxIdx > 0 ? palMaxIdx + 1 : 1;
  palMaxIdx = nextIdx;
  paletteMap[nextIdx] = norm;
  palHexToIdx.set(norm, nextIdx);
  palCacheCount += 1;
  palCacheSig += `${nextIdx}:${norm};`;
  return nextIdx;
}

/**
 * Limpia las cachés internas de geometría y paleta de sellos compilados.
 */
export function clearCustomBrushStampCache() {
  geomCache.clear();
  palCacheRef = null;
  palCacheCount = -1;
  palCacheSig = "";
  palHexToIdx = new Map();
  palMaxIdx = 0;
}

function buildDirectionalSteps(dxArr, dyArr) {
  const n = dxArr.length;
  const occupied = new Set();
  for (let i = 0; i < n; i++) {
    occupied.add(((dxArr[i] + 1024) << 12) | (dyArr[i] + 1024));
  }
  /** @type {Array<{ dx: Int16Array, dy: Int16Array }>} */
  const steps = new Array(9);
  for (let sy = -1; sy <= 1; sy++) {
    for (let sx = -1; sx <= 1; sx++) {
      const idx = (sx + 1) * 3 + (sy + 1);
      if (sx === 0 && sy === 0) {
        steps[idx] = { dx: new Int16Array(0), dy: new Int16Array(0) };
        continue;
      }
      const dxs = [];
      const dys = [];
      for (let i = 0; i < n; i++) {
        const ox = dxArr[i];
        const oy = dyArr[i];
        if (!occupied.has(((ox + sx + 1024) << 12) | (oy + sy + 1024))) {
          dxs.push(ox);
          dys.push(oy);
        }
      }
      steps[idx] = { dx: Int16Array.from(dxs), dy: Int16Array.from(dys) };
    }
  }
  return steps;
}

function getOrBuildBrushGeom(brush, targetSize) {
  const bw = Math.max(1, Number(brush.w) || 1);
  const bh = Math.max(1, Number(brush.h) || 1);
  const nativeSize = Math.max(bw, bh);
  const effTarget = Math.max(1, Math.round(Number(targetSize) || nativeSize));
  const key = `${brush.id || ""}:${bw}x${bh}:${brush.pixels.length}:${effTarget}`;
  const cached = geomCache.get(key);
  if (cached) return cached;

  let rawPixels;
  if (effTarget === nativeSize) {
    rawPixels = brush.pixels;
  } else {
    const halfSrcW = Math.floor(bw / 2);
    const halfSrcH = Math.floor(bh / 2);
    const srcGrid = new Array(bw * bh).fill(null);
    for (let i = 0; i < brush.pixels.length; i++) {
      const p = brush.pixels[i];
      const sx = p.dx + halfSrcW;
      const sy = p.dy + halfSrcH;
      if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) {
        srcGrid[sy * bw + sx] = p.hex;
      }
    }
    const scale = effTarget / nativeSize;
    const dstW = Math.max(1, Math.round(bw * scale));
    const dstH = Math.max(1, Math.round(bh * scale));
    const halfDstW = Math.floor(dstW / 2);
    const halfDstH = Math.floor(dstH / 2);
    rawPixels = [];
    for (let dy = 0; dy < dstH; dy++) {
      const sy = Math.min(bh - 1, Math.floor((dy / dstH) * bh));
      for (let dx = 0; dx < dstW; dx++) {
        const sx = Math.min(bw - 1, Math.floor((dx / dstW) * bw));
        const hex = srcGrid[sy * bw + sx];
        if (hex) rawPixels.push({ dx: dx - halfDstW, dy: dy - halfDstH, hex });
      }
    }
  }

  const count = rawPixels.length;
  const dx = new Int16Array(count);
  const dy = new Int16Array(count);
  const hexes = new Array(count);
  let minDx = count > 0 ? 32767 : 0;
  let maxDx = count > 0 ? -32768 : 0;
  let minDy = count > 0 ? 32767 : 0;
  let maxDy = count > 0 ? -32768 : 0;
  let firstHex = null;
  let isUniformHex = true;

  for (let i = 0; i < count; i++) {
    const p = rawPixels[i];
    const ox = p.dx | 0;
    const oy = p.dy | 0;
    dx[i] = ox;
    dy[i] = oy;
    const hNorm = String(p.hex || "").toLowerCase();
    hexes[i] = hNorm;
    if (firstHex === null) firstHex = hNorm;
    else if (hNorm !== firstHex) isUniformHex = false;
    if (ox < minDx) minDx = ox;
    if (ox > maxDx) maxDx = ox;
    if (oy < minDy) minDy = oy;
    if (oy > maxDy) maxDy = oy;
  }

  const geom = {
    dx,
    dy,
    hexes,
    count,
    minDx,
    maxDx,
    minDy,
    maxDy,
    isUniformHex,
    steps: null,
    colorSig: "",
    colorIndices: null,
    uniformColorIndex: 0,
  };
  if (geomCache.size >= MAX_GEOM_CACHE) geomCache.clear();
  geomCache.set(key, geom);
  return geom;
}

/**
 * Compila y cachea un sello de pincel personalizado en TypedArrays con índices de paleta resueltos.
 * @param {{ id?: string, w?: number, h?: number, pixels: Array<{ dx: number, dy: number, hex?: string }> }} brush
 * @param {number} targetSize
 * @param {Record<number, string|null>} paletteMap
 * @param {boolean} useOrigColor
 */
export function getCompiledCustomBrush(brush, targetSize, paletteMap, useOrigColor) {
  const geom = getOrBuildBrushGeom(brush, targetSize);
  if (useOrigColor) {
    const sig = ensurePaletteLookup(paletteMap);
    if (!geom.colorIndices || geom.colorSig !== sig) {
      const indices = new Int32Array(geom.count);
      for (let i = 0; i < geom.count; i++) {
        indices[i] = resolvePaletteHexFast(geom.hexes[i], paletteMap);
      }
      geom.colorIndices = indices;
      geom.uniformColorIndex = geom.count > 0 ? indices[0] : 0;
      geom.colorSig = palCacheSig;
    }
  }
  return geom;
}

function getCompiledSteps(geom) {
  if (!geom.steps) {
    geom.steps = buildDirectionalSteps(geom.dx, geom.dy);
  }
  return geom.steps;
}

function beginPathVisited(gw, gh) {
  const len = Math.max(0, gw * gh);
  if (pathVisited.length !== len || pathVisitedGw !== gw || pathVisitedGh !== gh) {
    pathVisited = new Uint32Array(len);
    pathVisitedGw = gw;
    pathVisitedGh = gh;
    pathGen = 1;
    return pathGen;
  }
  if (pathGen >= 0xfffffffe) {
    pathVisited.fill(0);
    pathGen = 1;
  } else {
    pathGen += 1;
  }
  return pathGen;
}

/**
 * Estampa un sello compilado en `(cx, cy)` para todas las transformaciones de simetría,
 * escribiendo directo a `grid` y devolviendo los dirty rects acumulados por transform.
 * @param {{
 *   grid: number[][],
 *   gw: number,
 *   gh: number,
 *   cx: number,
 *   cy: number,
 *   compiled: ReturnType<typeof getCompiledCustomBrush>,
 *   colorIndex: number,
 *   useOrigColor: boolean,
 *   transforms: Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>,
 *   selection: { x: number, y: number, w: number, h: number, mask?: Uint8Array | null } | null,
 *   tileX: boolean,
 *   tileY: boolean,
 * }} params
 * @returns {Array<[number, number, number, number]>}
 */
export function stampCompiledBrushAtCore({
  grid,
  gw,
  gh,
  cx,
  cy,
  compiled,
  colorIndex,
  useOrigColor,
  transforms,
  selection,
  tileX,
  tileY,
}) {
  const count = compiled.count;
  if (count === 0 || gw <= 0 || gh <= 0) return [];

  const dxArr = compiled.dx;
  const dyArr = compiled.dy;
  const colArr = useOrigColor ? compiled.colorIndices : null;
  const fixedCol = useOrigColor && compiled.isUniformHex ? compiled.uniformColorIndex : colorIndex;
  const usePerPixelCol = Boolean(colArr && !compiled.isUniformHex);

  const hasSel = Boolean(selection);
  const selX = hasSel ? selection.x : 0;
  const selY = hasSel ? selection.y : 0;
  const selW = hasSel ? selection.w : 0;
  const selX2 = selX + selW;
  const selY2 = selY + (hasSel ? selection.h : 0);
  const selMask = hasSel ? selection.mask || null : null;

  /** @type {Array<[number, number, number, number]>} */
  const dirtyRects = [];

  for (let t = 0; t < transforms.length; t++) {
    const { swap, sx, sy, ox, oy } = transforms[t];
    let minX = gw;
    let minY = gh;
    let maxX = -1;
    let maxY = -1;

    for (let i = 0; i < count; i++) {
      const bx = cx + dxArr[i];
      const by = cy + dyArr[i];
      let px = swap ? ox + sx * by : ox + sx * bx;
      let py = swap ? oy + sy * bx : oy + sy * by;

      if (tileX) px = ((px % gw) + gw) % gw;
      else if (px < 0 || px >= gw) continue;

      if (tileY) py = ((py % gh) + gh) % gh;
      else if (py < 0 || py >= gh) continue;

      if (hasSel) {
        if (px < selX || px >= selX2 || py < selY || py >= selY2) continue;
        if (selMask && selMask[(py - selY) * selW + (px - selX)] !== 1) continue;
      }

      const row = grid[py];
      if (!row || row[px] === undefined) continue;
      row[px] = usePerPixelCol ? colArr[i] : fixedCol;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }

    if (maxX >= minX) {
      dirtyRects.push([minX, minY, maxX, maxY]);
    }
  }

  return dirtyRects;
}

/**
 * Estampa un sello compilado a lo largo de una trayectoria de `pointCount` puntos `(pointsX, pointsY)`.
 * - En modo tint o sello de color uniforme: usa deltas direccionales de frente de avance O(L·perímetro).
 * - En modo color multicolor: recorre en orden inverso con buffer generacional `Uint32Array`
 *   escribiendo cada píxel del lienzo exactamente 1 vez con paridad 100% bit-a-bit.
 * @param {{
 *   grid: number[][],
 *   gw: number,
 *   gh: number,
 *   pointsX: Int32Array | number[],
 *   pointsY: Int32Array | number[],
 *   pointCount: number,
 *   compiled: ReturnType<typeof getCompiledCustomBrush>,
 *   colorIndex: number,
 *   useOrigColor: boolean,
 *   transforms: Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>,
 *   selection: { x: number, y: number, w: number, h: number, mask?: Uint8Array | null } | null,
 *   tileX: boolean,
 *   tileY: boolean,
 * }} params
 * @returns {Array<[number, number, number, number]>}
 */
export function stampCompiledBrushPathCore({
  grid,
  gw,
  gh,
  pointsX,
  pointsY,
  pointCount,
  compiled,
  colorIndex,
  useOrigColor,
  transforms,
  selection,
  tileX,
  tileY,
}) {
  if (pointCount <= 0 || compiled.count === 0 || gw <= 0 || gh <= 0) return [];
  if (pointCount === 1) {
    return stampCompiledBrushAtCore({
      grid,
      gw,
      gh,
      cx: pointsX[0],
      cy: pointsY[0],
      compiled,
      colorIndex,
      useOrigColor,
      transforms,
      selection,
      tileX,
      tileY,
    });
  }

  const hasSel = Boolean(selection);
  const selX = hasSel ? selection.x : 0;
  const selY = hasSel ? selection.y : 0;
  const selW = hasSel ? selection.w : 0;
  const selX2 = selX + selW;
  const selY2 = selY + (hasSel ? selection.h : 0);
  const selMask = hasSel ? selection.mask || null : null;

  const isUniform = !useOrigColor || compiled.isUniformHex;
  const gen = beginPathVisited(gw, gh);
  const visited = pathVisited;

  /** @type {Array<[number, number, number, number]>} */
  const dirtyRects = [];

  if (isUniform) {
    const fixedCol = useOrigColor ? compiled.uniformColorIndex : colorIndex;
    const steps = getCompiledSteps(compiled);
    const fullDx = compiled.dx;
    const fullDy = compiled.dy;

    for (let t = 0; t < transforms.length; t++) {
      const { swap, sx, sy, ox, oy } = transforms[t];
      let minX = gw;
      let minY = gh;
      let maxX = -1;
      let maxY = -1;

      let prevCx = pointsX[0];
      let prevCy = pointsY[0];

      for (let pIdx = 0; pIdx < pointCount; pIdx++) {
        const cx = pointsX[pIdx];
        const cy = pointsY[pIdx];
        let dxs;
        let dys;
        if (pIdx === 0) {
          dxs = fullDx;
          dys = fullDy;
        } else {
          const stepX = cx - prevCx;
          const stepY = cy - prevCy;
          if (stepX === 0 && stepY === 0) continue;
          if (stepX >= -1 && stepX <= 1 && stepY >= -1 && stepY <= 1) {
            const st = steps[(stepX + 1) * 3 + (stepY + 1)];
            dxs = st.dx;
            dys = st.dy;
          } else {
            dxs = fullDx;
            dys = fullDy;
          }
          prevCx = cx;
          prevCy = cy;
        }

        const len = dxs.length;
        for (let i = 0; i < len; i++) {
          const bx = cx + dxs[i];
          const by = cy + dys[i];
          let px = swap ? ox + sx * by : ox + sx * bx;
          let py = swap ? oy + sy * bx : oy + sy * by;

          if (tileX) px = ((px % gw) + gw) % gw;
          else if (px < 0 || px >= gw) continue;

          if (tileY) py = ((py % gh) + gh) % gh;
          else if (py < 0 || py >= gh) continue;

          if (hasSel) {
            if (px < selX || px >= selX2 || py < selY || py >= selY2) continue;
            if (selMask && selMask[(py - selY) * selW + (px - selX)] !== 1) continue;
          }

          const cellIdx = py * gw + px;
          if (visited[cellIdx] === gen) continue;
          visited[cellIdx] = gen;

          const row = grid[py];
          if (!row || row[px] === undefined) continue;
          row[px] = fixedCol;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }

      if (maxX >= minX) {
        dirtyRects.push([minX, minY, maxX, maxY]);
      }
    }

    return dirtyRects;
  }

  // Rama B: Sello multicolor en modo "color" -> orden inverso exacto (pIdx↓, t↓, i↓)
  const dxArr = compiled.dx;
  const dyArr = compiled.dy;
  const colArr = compiled.colorIndices;
  const count = compiled.count;
  const bMinDx = compiled.minDx;
  const bMaxDx = compiled.maxDx;
  const bMinDy = compiled.minDy;
  const bMaxDy = compiled.maxDy;
  const tLen = transforms.length;

  const tMinX = new Int32Array(tLen);
  const tMinY = new Int32Array(tLen);
  const tMaxX = new Int32Array(tLen);
  const tMaxY = new Int32Array(tLen);
  tMinX.fill(gw);
  tMinY.fill(gh);
  tMaxX.fill(-1);
  tMaxY.fill(-1);

  const fastNoTileNoSel = !tileX && !tileY && !hasSel;

  for (let pIdx = pointCount - 1; pIdx >= 0; pIdx--) {
    const cx = pointsX[pIdx];
    const cy = pointsY[pIdx];

    for (let t = tLen - 1; t >= 0; t--) {
      const { swap, sx, sy, ox, oy } = transforms[t];
      // Early-reject por bounding box del sello proyectado
      if (!tileX && !tileY) {
        const ax0 = swap ? ox + sx * (cy + bMinDy) : ox + sx * (cx + bMinDx);
        const ax1 = swap ? ox + sx * (cy + bMaxDy) : ox + sx * (cx + bMaxDx);
        const ay0 = swap ? oy + sy * (cx + bMinDx) : oy + sy * (cy + bMinDy);
        const ay1 = swap ? oy + sy * (cx + bMaxDx) : oy + sy * (cy + bMaxDy);
        const rMinX = ax0 <= ax1 ? ax0 : ax1;
        const rMaxX = ax0 <= ax1 ? ax1 : ax0;
        const rMinY = ay0 <= ay1 ? ay0 : ay1;
        const rMaxY = ay0 <= ay1 ? ay1 : ay0;
        if (rMaxX < 0 || rMinX >= gw || rMaxY < 0 || rMinY >= gh) continue;
        if (hasSel && (rMaxX < selX || rMinX >= selX2 || rMaxY < selY || rMinY >= selY2)) continue;
      }

      let minX = tMinX[t];
      let minY = tMinY[t];
      let maxX = tMaxX[t];
      let maxY = tMaxY[t];

      if (fastNoTileNoSel) {
        const baseX = swap ? ox + sx * cy : ox + sx * cx;
        const baseY = swap ? oy + sy * cx : oy + sy * cy;
        if (!swap) {
          for (let i = count - 1; i >= 0; i--) {
            const px = baseX + sx * dxArr[i];
            if (px < 0 || px >= gw) continue;
            const py = baseY + sy * dyArr[i];
            if (py < 0 || py >= gh) continue;
            const cellIdx = py * gw + px;
            if (visited[cellIdx] === gen) continue;
            visited[cellIdx] = gen;
            const row = grid[py];
            if (!row || row[px] === undefined) continue;
            row[px] = colArr[i];
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        } else {
          for (let i = count - 1; i >= 0; i--) {
            const px = baseX + sx * dyArr[i];
            if (px < 0 || px >= gw) continue;
            const py = baseY + sy * dxArr[i];
            if (py < 0 || py >= gh) continue;
            const cellIdx = py * gw + px;
            if (visited[cellIdx] === gen) continue;
            visited[cellIdx] = gen;
            const row = grid[py];
            if (!row || row[px] === undefined) continue;
            row[px] = colArr[i];
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
      } else {
        for (let i = count - 1; i >= 0; i--) {
          const bx = cx + dxArr[i];
          const by = cy + dyArr[i];
          let px = swap ? ox + sx * by : ox + sx * bx;
          let py = swap ? oy + sy * bx : oy + sy * by;

          if (tileX) px = ((px % gw) + gw) % gw;
          else if (px < 0 || px >= gw) continue;

          if (tileY) py = ((py % gh) + gh) % gh;
          else if (py < 0 || py >= gh) continue;

          const cellIdx = py * gw + px;
          if (visited[cellIdx] === gen) continue;

          if (hasSel) {
            if (px < selX || px >= selX2 || py < selY || py >= selY2) continue;
            if (selMask && selMask[(py - selY) * selW + (px - selX)] !== 1) continue;
          }

          visited[cellIdx] = gen;
          const row = grid[py];
          if (!row || row[px] === undefined) continue;
          row[px] = colArr[i];
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }

      tMinX[t] = minX;
      tMinY[t] = minY;
      tMaxX[t] = maxX;
      tMaxY[t] = maxY;
    }
  }

  for (let t = 0; t < tLen; t++) {
    if (tMaxX[t] >= tMinX[t]) {
      dirtyRects.push([tMinX[t], tMinY[t], tMaxX[t], tMaxY[t]]);
    }
  }
  return dirtyRects;
}
