// @ts-check
/**
 * previewPatchCore.js: Motor puro de instantáneas dispersas por tiles 32×32 (`Uint16Array`)
 * para previews interactivos en O(área modificada) sin clonar ni restaurar la grilla completa.
 * Sin dependencias del DOM.
 */

const TILE_SHIFT = 5;
const TILE_SIZE = 1 << TILE_SHIFT; // 32
const TILE_AREA = TILE_SIZE * TILE_SIZE; // 1024
const MAX_DIRTY_RECTS = 8;

/**
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} PatchRect
 * @typedef {{
 *   w: number,
 *   h: number,
 *   tilesX: number,
 *   tilesY: number,
 *   tiles: Map<number, Uint16Array>,
 *   dirtyRects: PatchRect[]
 * }} TileSnapshotSession
 * @typedef {{ swap: boolean, sx: number, sy: number, ox: number, oy: number }} SymmetryTransform
 */

/**
 * Crea una sesión liviana de instantánea por tiles 32×32 en O(1) sin clonar la grilla.
 * @param {number} w Ancho de la grilla en píxeles.
 * @param {number} h Alto de la grilla en píxeles.
 * @returns {TileSnapshotSession}
 */
export function createTileSnapshotSession(w, h) {
  const safeW = Math.max(0, Math.floor(Number(w) || 0));
  const safeH = Math.max(0, Math.floor(Number(h) || 0));
  return {
    w: safeW,
    h: safeH,
    tilesX: Math.ceil(safeW / TILE_SIZE),
    tilesY: Math.ceil(safeH / TILE_SIZE),
    tiles: new Map(),
    dirtyRects: [],
  };
}

/**
 * Registra un rectángulo sucio fusionando solapes o el merge de menor desperdicio si excede el límite.
 * @param {PatchRect[]} rects
 * @param {number} lx
 * @param {number} ty
 * @param {number} rx
 * @param {number} by
 */
function addDirtyRect(rects, lx, ty, rx, by) {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (lx <= r.maxX + 1 && rx >= r.minX - 1 && ty <= r.maxY + 1 && by >= r.minY - 1) {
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
  let bestIdx = 0;
  let bestWaste = Infinity;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const ux0 = lx < r.minX ? lx : r.minX;
    const ux1 = rx > r.maxX ? rx : r.maxX;
    const uy0 = ty < r.minY ? ty : r.minY;
    const uy1 = by > r.maxY ? by : r.maxY;
    const waste = (ux1 - ux0 + 1) * (uy1 - uy0 + 1) - (r.maxX - r.minX + 1) * (r.maxY - r.minY + 1);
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
 * Respalda en forma lazy los tiles 32×32 que intersectan `[x0..x1] × [y0..y1]` antes de mutar la grilla.
 * Cada tile se captura como máximo una vez por sesión, preservando el estado original previo al trazo.
 * @param {TileSnapshotSession} session
 * @param {number[][]} grid
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 */
export function backupTileRect(session, grid, x0, y0, x1, y1) {
  if (!session || !grid || session.w <= 0 || session.h <= 0) return;
  const lx = x0 <= x1 ? x0 : x1;
  const rx = x0 <= x1 ? x1 : x0;
  const ty = y0 <= y1 ? y0 : y1;
  const by = y0 <= y1 ? y1 : y0;

  const cx0 = Math.max(0, Math.floor(lx));
  const cy0 = Math.max(0, Math.floor(ty));
  const cx1 = Math.min(session.w - 1, Math.ceil(rx));
  const cy1 = Math.min(session.h - 1, Math.ceil(by));
  if (cx1 < cx0 || cy1 < cy0) return;

  const tx0 = cx0 >> TILE_SHIFT;
  const tx1 = cx1 >> TILE_SHIFT;
  const ty0 = cy0 >> TILE_SHIFT;
  const ty1 = cy1 >> TILE_SHIFT;
  const { w, h, tilesX, tiles } = session;

  for (let tileY = ty0; tileY <= ty1; tileY++) {
    const pyStart = tileY << TILE_SHIFT;
    const pyEnd = Math.min(h, pyStart + TILE_SIZE);
    const keyRow = tileY * tilesX;
    for (let tileX = tx0; tileX <= tx1; tileX++) {
      const key = keyRow + tileX;
      if (tiles.has(key)) continue;
      const buf = new Uint16Array(TILE_AREA);
      const pxStart = tileX << TILE_SHIFT;
      const pxEnd = Math.min(w, pxStart + TILE_SIZE);
      for (let py = pyStart; py < pyEnd; py++) {
        const row = grid[py];
        if (!row) continue;
        const dstOff = (py - pyStart) << TILE_SHIFT;
        for (let px = pxStart; px < pxEnd; px++) {
          buf[dstOff + (px - pxStart)] = row[px] || 0;
        }
      }
      tiles.set(key, buf);
    }
  }

  addDirtyRect(session.dirtyRects, cx0, cy0, cx1, cy1);
}

/**
 * Envuelve un intervalo 1D `[a..b]` sobre `[0..limit-1]` devolviendo 1 o 2 sub-intervalos válidos.
 * @param {number} a
 * @param {number} b
 * @param {number} limit
 * @returns {Array<[number, number]>}
 */
function wrapRange1D(a, b, limit) {
  if (limit <= 0) return [];
  const lo = Math.floor(a <= b ? a : b);
  const hi = Math.ceil(a <= b ? b : a);
  if (hi - lo + 1 >= limit) return [[0, limit - 1]];
  const start = ((lo % limit) + limit) % limit;
  const end = ((hi % limit) + limit) % limit;
  if (start <= end) return [[start, end]];
  return [
    [0, end],
    [start, limit - 1],
  ];
}

/**
 * Calcula los rectángulos acotados al lienzo `[0..w-1] × [0..h-1]` que cubrirá una forma
 * expandida por `pad` bajo las transformaciones de simetría y el modo Tiled.
 * @param {number} minX
 * @param {number} minY
 * @param {number} maxX
 * @param {number} maxY
 * @param {number} pad
 * @param {number} w
 * @param {number} h
 * @param {SymmetryTransform[]} transforms
 * @param {boolean} [tileX=false]
 * @param {boolean} [tileY=false]
 * @returns {PatchRect[]}
 */
export function computeSymmetryBounds(
  minX,
  minY,
  maxX,
  maxY,
  pad,
  w,
  h,
  transforms,
  tileX = false,
  tileY = false,
) {
  if (w <= 0 || h <= 0) return [];
  const p = Math.max(0, Math.ceil(Number(pad) || 0));
  const x0 = (minX <= maxX ? minX : maxX) - p;
  const x1 = (minX <= maxX ? maxX : minX) + p;
  const y0 = (minY <= maxY ? minY : maxY) - p;
  const y1 = (minY <= maxY ? maxY : minY) + p;

  const list =
    Array.isArray(transforms) && transforms.length > 0
      ? transforms
      : [{ swap: false, sx: 1, sy: 1, ox: 0, oy: 0 }];

  /** @type {PatchRect[]} */
  const out = [];

  if (!tileX && !tileY) {
    for (let i = 0; i < list.length; i++) {
      const { swap, sx, sy, ox, oy } = list[i];
      const ax0 = swap ? ox + sx * y0 : ox + sx * x0;
      const ax1 = swap ? ox + sx * y1 : ox + sx * x1;
      const ay0 = swap ? oy + sy * x0 : oy + sy * y0;
      const ay1 = swap ? oy + sy * x1 : oy + sy * y1;
      const cx0 = Math.max(0, Math.floor(ax0 <= ax1 ? ax0 : ax1));
      const cx1 = Math.min(w - 1, Math.ceil(ax0 <= ax1 ? ax1 : ax0));
      const cy0 = Math.max(0, Math.floor(ay0 <= ay1 ? ay0 : ay1));
      const cy1 = Math.min(h - 1, Math.ceil(ay0 <= ay1 ? ay1 : ay0));
      if (cx0 <= cx1 && cy0 <= cy1) {
        out.push({ minX: cx0, minY: cy0, maxX: cx1, maxY: cy1 });
      }
    }
    return out;
  }

  const xRanges = tileX ? wrapRange1D(x0, x1, w) : [[Math.max(0, Math.floor(x0)), Math.min(w - 1, Math.ceil(x1))]];
  const yRanges = tileY ? wrapRange1D(y0, y1, h) : [[Math.max(0, Math.floor(y0)), Math.min(h - 1, Math.ceil(y1))]];

  for (let xi = 0; xi < xRanges.length; xi++) {
    const [rx0, rx1] = xRanges[xi];
    if (rx1 < rx0) continue;
    for (let yi = 0; yi < yRanges.length; yi++) {
      const [ry0, ry1] = yRanges[yi];
      if (ry1 < ry0) continue;
      for (let i = 0; i < list.length; i++) {
        const { swap, sx, sy, ox, oy } = list[i];
        const ax0 = swap ? ox + sx * ry0 : ox + sx * rx0;
        const ax1 = swap ? ox + sx * ry1 : ox + sx * rx1;
        const ay0 = swap ? oy + sy * rx0 : oy + sy * ry0;
        const ay1 = swap ? oy + sy * rx1 : oy + sy * ry1;
        const txRanges = tileX
          ? wrapRange1D(ax0, ax1, w)
          : [[Math.max(0, Math.floor(ax0 <= ax1 ? ax0 : ax1)), Math.min(w - 1, Math.ceil(ax0 <= ax1 ? ax1 : ax0))]];
        const tyRanges = tileY
          ? wrapRange1D(ay0, ay1, h)
          : [[Math.max(0, Math.floor(ay0 <= ay1 ? ay0 : ay1)), Math.min(h - 1, Math.ceil(ay0 <= ay1 ? ay1 : ay0))]];
        for (let a = 0; a < txRanges.length; a++) {
          const [cx0, cx1] = txRanges[a];
          if (cx1 < cx0) continue;
          for (let b = 0; b < tyRanges.length; b++) {
            const [cy0, cy1] = tyRanges[b];
            if (cy1 < cy0) continue;
            out.push({ minX: cx0, minY: cy0, maxX: cx1, maxY: cy1 });
          }
        }
      }
    }
  }
  return out;
}

/**
 * Respalda en la sesión todos los rectángulos resultantes de aplicar simetría y tiling al bbox dado.
 * @param {TileSnapshotSession} session
 * @param {number[][]} grid
 * @param {number} minX
 * @param {number} minY
 * @param {number} maxX
 * @param {number} maxY
 * @param {number} pad
 * @param {SymmetryTransform[]} transforms
 * @param {boolean} [tileX=false]
 * @param {boolean} [tileY=false]
 */
export function backupSymmetryBox(
  session,
  grid,
  minX,
  minY,
  maxX,
  maxY,
  pad,
  transforms,
  tileX = false,
  tileY = false,
) {
  if (!session || !grid || session.w <= 0 || session.h <= 0) return;
  const rects = computeSymmetryBounds(
    minX,
    minY,
    maxX,
    maxY,
    pad,
    session.w,
    session.h,
    transforms,
    tileX,
    tileY,
  );
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    backupTileRect(session, grid, r.minX, r.minY, r.maxX, r.maxY);
  }
}

/**
 * Restaura únicamente los rectángulos sucios del frame previo desde los tiles originales
 * e invoca `onDirtyRect(minX, minY, maxX, maxY)` por cada sub-rectángulo restaurado.
 * @param {TileSnapshotSession} session
 * @param {number[][]} grid
 * @param {(minX: number, minY: number, maxX: number, maxY: number) => void} [onDirtyRect]
 */
export function restoreSessionDirty(session, grid, onDirtyRect) {
  if (!session || !grid || session.dirtyRects.length === 0) return;
  const { tilesX, tiles, dirtyRects } = session;

  for (let ri = 0; ri < dirtyRects.length; ri++) {
    const r = dirtyRects[ri];
    const tx0 = r.minX >> TILE_SHIFT;
    const tx1 = r.maxX >> TILE_SHIFT;
    const ty0 = r.minY >> TILE_SHIFT;
    const ty1 = r.maxY >> TILE_SHIFT;

    for (let tileY = ty0; tileY <= ty1; tileY++) {
      const pyTile = tileY << TILE_SHIFT;
      const yStart = Math.max(r.minY, pyTile);
      const yEnd = Math.min(r.maxY, pyTile + TILE_SIZE - 1);
      const keyRow = tileY * tilesX;
      for (let tileX = tx0; tileX <= tx1; tileX++) {
        const buf = tiles.get(keyRow + tileX);
        if (!buf) continue;
        const pxTile = tileX << TILE_SHIFT;
        const xStart = Math.max(r.minX, pxTile);
        const xEnd = Math.min(r.maxX, pxTile + TILE_SIZE - 1);
        for (let py = yStart; py <= yEnd; py++) {
          const row = grid[py];
          if (!row) continue;
          const srcOff = ((py - pyTile) << TILE_SHIFT) - pxTile;
          for (let px = xStart; px <= xEnd; px++) {
            row[px] = buf[srcOff + px];
          }
        }
      }
    }

    if (typeof onDirtyRect === "function") {
      onDirtyRect(r.minX, r.minY, r.maxX, r.maxY);
    }
  }

  dirtyRects.length = 0;
}

/**
 * Libera los tiles y rectángulos sucios acumulados en la sesión.
 * @param {TileSnapshotSession|null|undefined} session
 */
export function resetTileSnapshotSession(session) {
  if (!session) return;
  session.tiles.clear();
  session.dirtyRects.length = 0;
}
