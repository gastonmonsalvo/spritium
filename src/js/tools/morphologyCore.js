// @ts-check
/**
 * morphologyCore.js: Motor puro de contorno morfológico (outside / inside / erode)
 * mediante Multi-Source Frontier BFS Wavefront sobre buffers planos `Uint8Array` sin strings ni DOM.
 */

export const FOUR_WAY_DIRS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

export const EIGHT_WAY_DIRS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/**
 * @typedef {{ x: number, y: number, w: number, h: number, mask?: Uint8Array }} SelectionBox
 * @typedef {{
 *   dirs?: number[][],
 *   thickness?: number,
 *   mode?: "outside"|"inside"|"erode",
 *   selection?: SelectionBox|null
 * }} OutlineCoreOptions
 */

/**
 * Calcula las celdas `[x, y]` de contorno morfológico y su bounding box exacto `[minX..maxX, minY..maxY]`
 * en `O(ROI + perímetro × steps)` usando Frontier BFS Wavefront sin claves string ni clonado de grilla.
 * @param {number[][]} grid
 * @param {number} gw
 * @param {number} gh
 * @param {OutlineCoreOptions} [options]
 * @returns {{ cells: Array<[number, number]>, minX: number, minY: number, maxX: number, maxY: number }}
 */
export function computeOutlineWithBoundsCore(
  grid,
  gw,
  gh,
  { dirs = FOUR_WAY_DIRS, thickness = 1, mode = "outside", selection = null } = {},
) {
  /** @type {Array<[number, number]>} */
  const emptyCells = [];
  if (!grid || gw <= 0 || gh <= 0 || !Array.isArray(dirs) || dirs.length === 0) {
    return { cells: emptyCells, minX: 0, minY: 0, maxX: -1, maxY: -1 };
  }

  const steps = Math.max(1, Math.min(8, Math.round(Number(thickness) || 1)));
  const dLen = dirs.length;
  const dxArr = new Int8Array(dLen);
  const dyArr = new Int8Array(dLen);
  let maxStepX = 0;
  let maxStepY = 0;
  for (let i = 0; i < dLen; i++) {
    dxArr[i] = dirs[i][0] | 0;
    dyArr[i] = dirs[i][1] | 0;
    const ax = Math.abs(dxArr[i]);
    const ay = Math.abs(dyArr[i]);
    if (ax > maxStepX) maxStepX = ax;
    if (ay > maxStepY) maxStepY = ay;
  }

  if (selection && (!(selection.w > 0) || !(selection.h > 0))) {
    return { cells: emptyCells, minX: 0, minY: 0, maxX: -1, maxY: -1 };
  }
  const hasSel = Boolean(selection);
  const selX = hasSel ? selection.x : 0;
  const selY = hasSel ? selection.y : 0;
  const selW = hasSel ? selection.w : gw;
  const selH = hasSel ? selection.h : gh;
  const selMask = hasSel && selection.mask ? selection.mask : null;

  const roiX0 = Math.max(0, selX);
  const roiY0 = Math.max(0, selY);
  const roiX1 = Math.min(gw - 1, selX + selW - 1);
  const roiY1 = Math.min(gh - 1, selY + selH - 1);
  if (roiX1 < roiX0 || roiY1 < roiY0) {
    return { cells: emptyCells, minX: 0, minY: 0, maxX: -1, maxY: -1 };
  }

  const readX0 = Math.max(0, roiX0 - maxStepX);
  const readY0 = Math.max(0, roiY0 - maxStepY);
  const readX1 = Math.min(gw - 1, roiX1 + maxStepX);
  const readY1 = Math.min(gh - 1, roiY1 + maxStepY);

  const canEdit = (x, y) => {
    if (!hasSel) return true;
    if (x < selX || x >= selX + selW || y < selY || y >= selY + selH) return false;
    if (!selMask) return true;
    return selMask[(y - selY) * selW + (x - selX)] === 1;
  };

  // Mapa de ocupación local acotado a [readX0..readX1] × [readY0..readY1]
  const rw = readX1 - readX0 + 1;
  const rh = readY1 - readY0 + 1;
  const occ = new Uint8Array(rw * rh);
  for (let y = readY0; y <= readY1; y++) {
    const row = grid[y];
    if (!row) continue;
    const dstOff = (y - readY0) * rw;
    for (let x = readX0; x <= readX1; x++) {
      if (row[x]) occ[dstOff + (x - readX0)] = 1;
    }
  }

  const seen = new Uint8Array(rw * rh);
  /** @type {Array<[number, number]>} */
  const added = [];
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  /** @type {number[]} */
  let frontier = [];

  if (mode === "inside" || mode === "erode") {
    // Pasada 0: único escaneo del ROI para detectar píxeles opacos en el borde
    for (let y = roiY0; y <= roiY1; y++) {
      const ly = y - readY0;
      const rowOff = ly * rw;
      for (let x = roiX0; x <= roiX1; x++) {
        const lx = x - readX0;
        const lIdx = rowOff + lx;
        if (occ[lIdx] === 0 || !canEdit(x, y)) continue;
        let touchesBorder = false;
        for (let d = 0; d < dLen; d++) {
          const nx = x + dxArr[d];
          const ny = y + dyArr[d];
          if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) {
            touchesBorder = true;
            break;
          }
          if (occ[(ny - readY0) * rw + (nx - readX0)] === 0) {
            touchesBorder = true;
            break;
          }
        }
        if (touchesBorder) {
          seen[lIdx] = 1;
          frontier.push(lIdx);
          added.push([x, y]);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    for (let i = 0; i < frontier.length; i++) {
      occ[frontier[i]] = 0;
    }

    // Pasadas 1..steps-1: expandir SOLO desde vecinos inversos (-dx, -dy) de la frontera erosionada
    for (let step = 1; step < steps && frontier.length > 0; step++) {
      /** @type {number[]} */
      const nextFrontier = [];
      for (let i = 0; i < frontier.length; i++) {
        const fIdx = frontier[i];
        const flx = fIdx % rw;
        const fly = (fIdx - flx) / rw;
        const fx = readX0 + flx;
        const fy = readY0 + fly;
        for (let d = 0; d < dLen; d++) {
          const nx = fx - dxArr[d];
          const ny = fy - dyArr[d];
          if (nx < roiX0 || nx > roiX1 || ny < roiY0 || ny > roiY1) continue;
          const nIdx = (ny - readY0) * rw + (nx - readX0);
          if (occ[nIdx] === 1 && !seen[nIdx] && canEdit(nx, ny)) {
            seen[nIdx] = 1;
            nextFrontier.push(nIdx);
            added.push([nx, ny]);
            if (nx < minX) minX = nx;
            if (nx > maxX) maxX = nx;
            if (ny < minY) minY = ny;
            if (ny > maxY) maxY = ny;
          }
        }
      }
      for (let i = 0; i < nextFrontier.length; i++) {
        occ[nextFrontier[i]] = 0;
      }
      frontier = nextFrontier;
    }
  } else {
    // Modo "outside": Pasada 0 escanea [readX0..readX1] × [readY0..readY1] 1 sola vez
    for (let y = readY0; y <= readY1; y++) {
      const ly = y - readY0;
      const rowOff = ly * rw;
      for (let x = readX0; x <= readX1; x++) {
        const lx = x - readX0;
        if (occ[rowOff + lx] === 0) continue;
        for (let d = 0; d < dLen; d++) {
          const nx = x + dxArr[d];
          const ny = y + dyArr[d];
          if (nx < roiX0 || nx > roiX1 || ny < roiY0 || ny > roiY1) continue;
          const nIdx = (ny - readY0) * rw + (nx - readX0);
          if (occ[nIdx] !== 0 || seen[nIdx] || !canEdit(nx, ny)) continue;
          seen[nIdx] = 1;
          frontier.push(nIdx);
          added.push([nx, ny]);
          if (nx < minX) minX = nx;
          if (nx > maxX) maxX = nx;
          if (ny < minY) minY = ny;
          if (ny > maxY) maxY = ny;
        }
      }
    }

    for (let i = 0; i < frontier.length; i++) {
      occ[frontier[i]] = 1;
    }

    // Pasadas 1..steps-1: expandir SOLO desde la frontera recién agregada
    for (let step = 1; step < steps && frontier.length > 0; step++) {
      /** @type {number[]} */
      const nextFrontier = [];
      for (let i = 0; i < frontier.length; i++) {
        const fIdx = frontier[i];
        const flx = fIdx % rw;
        const fly = (fIdx - flx) / rw;
        const fx = readX0 + flx;
        const fy = readY0 + fly;
        for (let d = 0; d < dLen; d++) {
          const nx = fx + dxArr[d];
          const ny = fy + dyArr[d];
          if (nx < roiX0 || nx > roiX1 || ny < roiY0 || ny > roiY1) continue;
          const nIdx = (ny - readY0) * rw + (nx - readX0);
          if (occ[nIdx] !== 0 || seen[nIdx] || !canEdit(nx, ny)) continue;
          seen[nIdx] = 1;
          nextFrontier.push(nIdx);
          added.push([nx, ny]);
          if (nx < minX) minX = nx;
          if (nx > maxX) maxX = nx;
          if (ny < minY) minY = ny;
          if (ny > maxY) maxY = ny;
        }
      }
      for (let i = 0; i < nextFrontier.length; i++) {
        occ[nextFrontier[i]] = 1;
      }
      frontier = nextFrontier;
    }
  }

  return { cells: added, minX, minY, maxX, maxY };
}

/**
 * Calcula únicamente la lista de coordenadas `[x, y]` que recibirán contorno morfológico.
 * @param {number[][]} grid
 * @param {number} gw
 * @param {number} gh
 * @param {OutlineCoreOptions} [options]
 * @returns {Array<[number, number]>}
 */
export function computeOutlineCellsCore(grid, gw, gh, options = {}) {
  return computeOutlineWithBoundsCore(grid, gw, gh, options).cells;
}
