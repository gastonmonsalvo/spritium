// @ts-check
/**
 * brushPathEngineCore.js: Motor puro vectorizado de trayectorias para pinceles estándar
 * (sólido, círculo, línea, líneaV y patrones de dithering checker/diag/diag2/dots)
 * usando frente de avance direccional O(perímetro) y buffer generacional Uint32Array.
 * Sin dependencias del DOM.
 */

import { getBrushShapeOffsets } from "./customBrushCore.js";

const deltaCache = new Map();
const MAX_DELTA_CACHE = 64;

let visitedBuf = new Uint32Array(0);
let visitedGw = 0;
let visitedGh = 0;
let visitedGen = 0;

function beginVisited(gw, gh) {
  const len = Math.max(0, gw * gh);
  if (visitedBuf.length !== len || visitedGw !== gw || visitedGh !== gh) {
    visitedBuf = new Uint32Array(len);
    visitedGw = gw;
    visitedGh = gh;
    visitedGen = 1;
    return visitedGen;
  }
  if (visitedGen >= 0xfffffffe) {
    visitedBuf.fill(0);
    visitedGen = 1;
  } else {
    visitedGen += 1;
  }
  return visitedGen;
}

/**
 * Limpia las cachés internas de deltas y buffer generacional de `brushPathEngineCore`.
 */
export function clearBrushPathEngineCache() {
  deltaCache.clear();
  visitedBuf = new Uint32Array(0);
  visitedGw = 0;
  visitedGh = 0;
  visitedGen = 0;
}

/**
 * Precomputa y cachea `fullDx`, `fullDy` y los 9 deltas direccionales `steps` para `(size, shape)`.
 * @param {number} size
 * @param {"square"|"circle"|"line"|"lineV"|string} [shape="square"]
 * @returns {{ fullDx: Int16Array, fullDy: Int16Array, steps: Array<{ dx: Int16Array, dy: Int16Array }> }}
 */
export function getStandardBrushDelta(size, shape = "square") {
  const safeSize = Math.max(1, Math.min(256, Math.round(Number(size) || 1)));
  const normShape =
    shape === "lineV" ? "lineV"
    : shape === "line" ? "line"
    : shape === "circle" ? "circle"
    : "square";
  const key = `${safeSize}:${normShape}`;
  const cached = deltaCache.get(key);
  if (cached) return cached;

  const offsets = getBrushShapeOffsets(safeSize, normShape);
  const n = offsets.length;
  const fullDx = new Int16Array(n);
  const fullDy = new Int16Array(n);
  const occupied = new Set();
  for (let i = 0; i < n; i++) {
    const ox = offsets[i][0] | 0;
    const oy = offsets[i][1] | 0;
    fullDx[i] = ox;
    fullDy[i] = oy;
    occupied.add(((ox + 512) << 11) | (oy + 512));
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
        const ox = fullDx[i];
        const oy = fullDy[i];
        if (!occupied.has(((ox + sx + 512) << 11) | (oy + sy + 512))) {
          dxs.push(ox);
          dys.push(oy);
        }
      }
      steps[idx] = { dx: Int16Array.from(dxs), dy: Int16Array.from(dys) };
    }
  }

  const entry = { fullDx, fullDy, steps };
  if (deltaCache.size >= MAX_DELTA_CACHE) deltaCache.clear();
  deltaCache.set(key, entry);
  return entry;
}

/**
 * Estampa una trayectoria completa de puntos `(pointsX, pointsY)` para pincel estándar
 * (sólido o con patrón de dithering) aplicando simetrías y tiling, devolviendo dirty rects por transform.
 * @param {{
 *   grid: number[][],
 *   gw: number,
 *   gh: number,
 *   pointsX: Int32Array | number[],
 *   pointsY: Int32Array | number[],
 *   pointCount: number,
 *   size: number,
 *   shape?: string,
 *   pattern?: string,
 *   anchorX?: number,
 *   anchorY?: number,
 *   colorIndex: number,
 *   transforms: Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>,
 *   selection: { x: number, y: number, w: number, h: number, mask?: Uint8Array | null } | null,
 *   tileX: boolean,
 *   tileY: boolean,
 * }} params
 * @returns {Array<[number, number, number, number]>}
 */
export function stampStandardBrushPathCore({
  grid,
  gw,
  gh,
  pointsX,
  pointsY,
  pointCount,
  size,
  shape = "square",
  pattern = "solid",
  anchorX = 0,
  anchorY = 0,
  colorIndex,
  transforms,
  selection,
  tileX,
  tileY,
}) {
  if (!grid || pointCount <= 0 || gw <= 0 || gh <= 0) return [];
  const safeSize = Math.max(1, Math.min(256, Math.round(Number(size) || 1)));
  const effShape = pattern && pattern !== "solid" ? "square" : shape;
  const delta = getStandardBrushDelta(safeSize, effShape);
  const fullDx = delta.fullDx;
  const fullDy = delta.fullDy;
  const steps = delta.steps;

  const patCode =
    pattern === "checker" ? 1
    : pattern === "diag" ? 2
    : pattern === "diag2" ? 3
    : pattern === "dots" ? 4
    : 0;
  const diagShift = Math.max(0, safeSize - 1);

  const hasSel = Boolean(selection);
  const selX = hasSel ? selection.x : 0;
  const selY = hasSel ? selection.y : 0;
  const selW = hasSel ? selection.w : 0;
  const selX2 = selX + selW;
  const selY2 = selY + (hasSel ? selection.h : 0);
  const selMask = hasSel ? selection.mask || null : null;

  const list =
    Array.isArray(transforms) && transforms.length > 0
      ? transforms
      : [{ swap: false, sx: 1, sy: 1, ox: 0, oy: 0 }];

  const gen = beginVisited(gw, gh);
  const visited = visitedBuf;
  const fastSolidNoTileNoSel = patCode === 0 && !tileX && !tileY && !hasSel;
  const fastPatNoTileNoSel = patCode !== 0 && !tileX && !tileY && !hasSel;
  /** @type {Array<[number, number, number, number]>} */
  const dirtyRects = [];

  for (let t = 0; t < list.length; t++) {
    const { swap, sx, sy, ox, oy } = list[t];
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
      if (fastSolidNoTileNoSel) {
        const baseX = swap ? ox + sx * cy : ox + sx * cx;
        const baseY = swap ? oy + sy * cx : oy + sy * cy;
        if (!swap) {
          for (let i = 0; i < len; i++) {
            const px = baseX + sx * dxs[i];
            if (px < 0 || px >= gw) continue;
            const py = baseY + sy * dys[i];
            if (py < 0 || py >= gh) continue;
            const cellIdx = py * gw + px;
            if (visited[cellIdx] === gen) continue;
            visited[cellIdx] = gen;
            grid[py][px] = colorIndex;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        } else {
          for (let i = 0; i < len; i++) {
            const px = baseX + sx * dys[i];
            if (px < 0 || px >= gw) continue;
            const py = baseY + sy * dxs[i];
            if (py < 0 || py >= gh) continue;
            const cellIdx = py * gw + px;
            if (visited[cellIdx] === gen) continue;
            visited[cellIdx] = gen;
            grid[py][px] = colorIndex;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
        continue;
      }

      if (fastPatNoTileNoSel) {
        const baseX = swap ? ox + sx * cy : ox + sx * cx;
        const baseY = swap ? oy + sy * cx : oy + sy * cy;
        const uxBase = cx - anchorX;
        const uyBase = cy - anchorY;
        for (let i = 0; i < len; i++) {
          const dx0 = dxs[i];
          const dy0 = dys[i];
          const ux = uxBase + dx0;
          const uy = uyBase + dy0;
          if (patCode === 1) {
            if (((ux + uy) & 1) !== 0) continue;
          } else if (patCode === 2) {
            if ((((ux + uy - diagShift) % 3) + 3) % 3 !== 0) continue;
          } else if (patCode === 3) {
            if ((((ux - uy) % 3) + 3) % 3 !== 0) continue;
          } else if ((ux & 1) !== 0 || (uy & 1) !== 0) {
            continue;
          }
          const px = swap ? baseX + sx * dy0 : baseX + sx * dx0;
          if (px < 0 || px >= gw) continue;
          const py = swap ? baseY + sy * dx0 : baseY + sy * dy0;
          if (py < 0 || py >= gh) continue;
          const cellIdx = py * gw + px;
          if (visited[cellIdx] === gen) continue;
          visited[cellIdx] = gen;
          grid[py][px] = colorIndex;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
        continue;
      }

      for (let i = 0; i < len; i++) {
        const bx0 = cx + dxs[i];
        const by0 = cy + dys[i];

        if (patCode !== 0) {
          const ux = bx0 - anchorX;
          const uy = by0 - anchorY;
          if (patCode === 1) {
            if (((ux + uy) & 1) !== 0) continue;
          } else if (patCode === 2) {
            if ((((ux + uy - diagShift) % 3) + 3) % 3 !== 0) continue;
          } else if (patCode === 3) {
            if ((((ux - uy) % 3) + 3) % 3 !== 0) continue;
          } else if (patCode === 4) {
            if ((ux & 1) !== 0 || (uy & 1) !== 0) continue;
          }
        }

        const wx = tileX ? ((bx0 % gw) + gw) % gw : bx0;
        const wy = tileY ? ((by0 % gh) + gh) % gh : by0;
        let px = swap ? ox + sx * wy : ox + sx * wx;
        let py = swap ? oy + sy * wx : oy + sy * wy;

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
        row[px] = colorIndex;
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
