// @ts-check
/**
 * shadingCore.js: Núcleo puro de alto rendimiento para la herramienta Shading OKLab.
 * Usa buffer generacional `Uint32Array` (cero strings/Set), deltas direccionales de
 * frente de avance O(L·S) y acumulación de dirty rects por transformación de simetría.
 */

import { getBrushShapeOffsets } from "./customBrushCore.js";

const directionalDeltaCache = new Map();
const MAX_DELTA_CACHE = 32;

/**
 * Crea una sesión reutilizable de Shading con buffer generacional `Uint32Array`.
 * @param {number} gw
 * @param {number} gh
 * @returns {{ gw: number, gh: number, visited: Uint32Array, gen: number }}
 */
export function createShadingStrokeSession(gw = 0, gh = 0) {
  const len = Math.max(0, gw * gh);
  return {
    gw: Math.max(0, gw),
    gh: Math.max(0, gh),
    visited: new Uint32Array(len),
    gen: 0,
  };
}

/**
 * Inicia un nuevo trazo en la sesión incrementando el contador generacional en O(1).
 * Solo realoca si cambian las dimensiones del lienzo o si ocurre wraparound de 32 bits.
 * @param {{ gw: number, gh: number, visited: Uint32Array, gen: number }} session
 * @param {number} gw
 * @param {number} gh
 * @returns {{ gw: number, gh: number, visited: Uint32Array, gen: number }}
 */
export function beginShadingStroke(session, gw, gh) {
  const targetLen = Math.max(0, gw * gh);
  if (session.visited.length !== targetLen || session.gw !== gw || session.gh !== gh) {
    session.gw = gw;
    session.gh = gh;
    session.visited = new Uint32Array(targetLen);
    session.gen = 1;
    return session;
  }
  if (session.gen >= 0xfffffffe) {
    session.visited.fill(0);
    session.gen = 1;
  } else {
    session.gen += 1;
  }
  return session;
}

/**
 * Precomputa y cachea la huella completa y los 9 deltas direccionales `(stepX, stepY)`
 * para pasos adyacentes de 1 px (`stepX, stepY ∈ {-1, 0, 1}`).
 * @param {number} size
 * @param {string} [shape="square"]
 * @returns {{ fullDx: Int16Array, fullDy: Int16Array, steps: Array<{ dx: Int16Array, dy: Int16Array }> }}
 */
export function getDirectionalBrushDelta(size, shape = "square") {
  const clampedSize = Math.max(1, Math.min(256, Math.round(Number(size) || 1)));
  const normShape = shape || "square";
  const key = `${clampedSize}:${normShape}`;
  const cached = directionalDeltaCache.get(key);
  if (cached) return cached;

  const offsets = getBrushShapeOffsets(clampedSize, normShape);
  const n = offsets.length;
  const fullDx = new Int16Array(n);
  const fullDy = new Int16Array(n);
  const occupied = new Set();

  for (let i = 0; i < n; i++) {
    const dx = offsets[i][0];
    const dy = offsets[i][1];
    fullDx[i] = dx;
    fullDy[i] = dy;
    occupied.add(((dx + 1024) << 12) | (dy + 1024));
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
        const prevKey = ((ox + sx + 1024) << 12) | (oy + sy + 1024);
        if (!occupied.has(prevKey)) {
          dxs.push(ox);
          dys.push(oy);
        }
      }
      steps[idx] = { dx: Int16Array.from(dxs), dy: Int16Array.from(dys) };
    }
  }

  const result = { fullDx, fullDy, steps };
  if (directionalDeltaCache.size >= MAX_DELTA_CACHE) directionalDeltaCache.clear();
  directionalDeltaCache.set(key, result);
  return result;
}

/**
 * Aplica Shading OKLab sobre un conjunto de offsets `(dxArr, dyArr)` centrados en `(cx, cy)`
 * para todas las transformaciones de simetría, devolviendo si hubo cambios y los dirty rects.
 * @param {{
 *   grid: number[][],
 *   gw: number,
 *   gh: number,
 *   cx: number,
 *   cy: number,
 *   dxArr: Int16Array,
 *   dyArr: Int16Array,
 *   transforms: Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>,
 *   lut: Int32Array,
 *   selection: { x: number, y: number, w: number, h: number, mask?: Uint8Array | null } | null,
 *   tileX: boolean,
 *   tileY: boolean,
 *   session: { gw: number, gh: number, visited: Uint32Array, gen: number },
 * }} params
 * @returns {{ changed: boolean, dirtyRects: Array<[number, number, number, number]> }}
 */
export function applyShadingCellsCore({
  grid,
  gw,
  gh,
  cx,
  cy,
  dxArr,
  dyArr,
  transforms,
  lut,
  selection,
  tileX,
  tileY,
  session,
}) {
  const count = dxArr.length;
  if (count === 0 || gw <= 0 || gh <= 0) {
    return { changed: false, dirtyRects: [] };
  }

  const visited = session.visited;
  const gen = session.gen;
  const lutLen = lut.length;
  const hasSel = Boolean(selection);
  const selX = hasSel ? selection.x : 0;
  const selY = hasSel ? selection.y : 0;
  const selW = hasSel ? selection.w : 0;
  const selH = hasSel ? selection.h : 0;
  const selX2 = selX + selW;
  const selY2 = selY + selH;
  const selMask = hasSel ? selection.mask || null : null;

  let changed = false;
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

      if (tileX) {
        px = ((px % gw) + gw) % gw;
      } else if (px < 0 || px >= gw) {
        continue;
      }
      if (tileY) {
        py = ((py % gh) + gh) % gh;
      } else if (py < 0 || py >= gh) {
        continue;
      }

      if (hasSel) {
        if (px < selX || px >= selX2 || py < selY || py >= selY2) continue;
        if (selMask && selMask[(py - selY) * selW + (px - selX)] !== 1) continue;
      }

      const cellIdx = py * gw + px;
      if (visited[cellIdx] === gen) continue;
      visited[cellIdx] = gen;

      const row = grid[py];
      if (!row) continue;
      const curIdx = row[px];
      if (!curIdx || curIdx <= 0 || curIdx >= lutLen) continue;
      const nextIdx = lut[curIdx];
      if (nextIdx !== curIdx) {
        row[px] = nextIdx;
        changed = true;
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

  return { changed, dirtyRects };
}
