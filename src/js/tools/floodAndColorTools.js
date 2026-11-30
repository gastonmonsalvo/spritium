/**
 * floodAndColorTools.js: Relleno Scanline/Tiled iterativo, gotero y reemplazo/borrado por color.
 */

import { state, pushState, getGridDims, isSymmetryActive, getSymmetryPoints } from "../core/state.js";
import { isInsideSelection, wrapCoordX, wrapCoordY } from "./selectionOps.js";

// --- SCANLINE FLOOD FILL ITERATIVO (STACK-SAFE) ---
function floodFillSingle(startX, startY, newColor, w, h, hasSelection) {
  if (startX < 0 || startX >= w || startY < 0 || startY >= h) return;
  if (hasSelection && !isInsideSelection(startX, startY)) return;

  const baseColor = state.grid[startY]?.[startX];
  if (baseColor === undefined || baseColor === newColor) return;

  // Ruta Tiled Mode: BFS iterativo plano (sin objetos [x,y] ni recursión)
  if (state.tiledMode && state.tiledMode !== "none") {
    const visited = new Uint8Array(w * h);
    const qx = new Int32Array(w * h);
    const qy = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    qx[tail] = startX;
    qy[tail] = startY;
    tail++;
    visited[startY * w + startX] = 1;

    while (head < tail) {
      const x = qx[head];
      const y = qy[head];
      head++;
      state.grid[y][x] = newColor;

      const nx1 = wrapCoordX(x + 1, w);
      const nx2 = wrapCoordX(x - 1, w);
      const ny1 = wrapCoordY(y + 1, h);
      const ny2 = wrapCoordY(y - 1, h);

      if (nx1 >= 0 && nx1 < w && (!hasSelection || isInsideSelection(nx1, y))) {
        const f = y * w + nx1;
        if (!visited[f] && state.grid[y][nx1] === baseColor) { visited[f] = 1; qx[tail] = nx1; qy[tail] = y; tail++; }
      }
      if (nx2 >= 0 && nx2 < w && (!hasSelection || isInsideSelection(nx2, y))) {
        const f = y * w + nx2;
        if (!visited[f] && state.grid[y][nx2] === baseColor) { visited[f] = 1; qx[tail] = nx2; qy[tail] = y; tail++; }
      }
      if (ny1 >= 0 && ny1 < h && (!hasSelection || isInsideSelection(x, ny1))) {
        const f = ny1 * w + x;
        if (!visited[f] && state.grid[ny1][x] === baseColor) { visited[f] = 1; qx[tail] = x; qy[tail] = ny1; tail++; }
      }
      if (ny2 >= 0 && ny2 < h && (!hasSelection || isInsideSelection(x, ny2))) {
        const f = ny2 * w + x;
        if (!visited[f] && state.grid[ny2][x] === baseColor) { visited[f] = 1; qx[tail] = x; qy[tail] = ny2; tail++; }
      }
    }
    return;
  }

  // Ruta estándar SOTA: Scanline Flood Fill iterativo con pila tipada Int32Array
  const stackX = new Int32Array(w * h);
  const stackY = new Int32Array(w * h);
  let sp = 0;
  stackX[sp] = startX;
  stackY[sp] = startY;
  sp++;

  while (sp > 0) {
    sp--;
    const x = stackX[sp];
    const y = stackY[sp];
    if (x < 0 || x >= w || y < 0 || y >= h) continue;
    const row = state.grid[y];
    if (row[x] !== baseColor || (hasSelection && !isInsideSelection(x, y))) continue;

    let lx = x;
    while (lx > 0 && row[lx - 1] === baseColor && (!hasSelection || isInsideSelection(lx - 1, y))) lx--;

    let rx = x;
    while (rx < w - 1 && row[rx + 1] === baseColor && (!hasSelection || isInsideSelection(rx + 1, y))) rx++;

    const rowUp = y > 0 ? state.grid[y - 1] : null;
    const rowDown = y < h - 1 ? state.grid[y + 1] : null;
    let spanAbove = false;
    let spanBelow = false;

    for (let cx = lx; cx <= rx; cx++) {
      row[cx] = newColor;

      if (rowUp) {
        const matchUp = rowUp[cx] === baseColor && (!hasSelection || isInsideSelection(cx, y - 1));
        if (!spanAbove && matchUp) {
          stackX[sp] = cx;
          stackY[sp] = y - 1;
          sp++;
          spanAbove = true;
        } else if (spanAbove && !matchUp) {
          spanAbove = false;
        }
      }

      if (rowDown) {
        const matchDown = rowDown[cx] === baseColor && (!hasSelection || isInsideSelection(cx, y + 1));
        if (!spanBelow && matchDown) {
          stackX[sp] = cx;
          stackY[sp] = y + 1;
          sp++;
          spanBelow = true;
        } else if (spanBelow && !matchDown) {
          spanBelow = false;
        }
      }
    }
  }
}

/**
 * Rellena la región conectada del mismo color desde `(startX, startY)` con `newColor`.
 * Respeta la selección activa, el modo Tiled y los ejes de simetría cuando están habilitados.
 * @param {number} startX
 * @param {number} startY
 * @param {number} newColor
 */
export function floodFill(startX, startY, newColor) {
  const { w, h } = getGridDims();
  const hasSelection = Boolean(state.selection);
  if (!isSymmetryActive()) {
    floodFillSingle(startX, startY, newColor, w, h, hasSelection);
    return;
  }

  const seen = new Set();
  for (const [sx, sy] of getSymmetryPoints(startX, startY, w, h)) {
    const key = `${sx},${sy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    floodFillSingle(sx, sy, newColor, w, h, hasSelection);
  }
}

// --- GOTERO, BORRADO DE FONDO Y VARITA MÁGICA ---
/**
 * Toma el índice de color en (x, y) y actualiza la UI de la paleta.
 * @param {number} x
 * @param {number} y
 * @param {Function} [updateUIFn]
 * @param {boolean} [isSecondary=false]
 */
export function pickColorAt(x, y, updateUIFn, isSecondary = false) {
  const tx = wrapCoordX(x);
  const ty = wrapCoordY(y);
  const colorIdx = state.grid[ty]?.[tx];
  if (colorIdx === undefined) return;
  if (isSecondary) {
    state.secondaryColorIndex = colorIdx;
    if (updateUIFn) updateUIFn(colorIdx);
    return;
  }
  if (colorIdx !== 0 && state.paletteMap[colorIdx]) {
    state.currentColorIndex = colorIdx;
    if (updateUIFn) updateUIFn(colorIdx);
  }
}

/**
 * Elimina por inundación el color conectado desde (startX, startY), volviéndolo transparente (0).
 * @param {number} startX
 * @param {number} startY
 * @returns {boolean} True si se eliminó al menos un píxel.
 */
export function removeConnectedColor(startX, startY) {
  const targetColor = state.grid[startY]?.[startX];
  if (targetColor === undefined || targetColor === 0) return false;

  const size = state.gridSize;
  const { w: gw, h: gh } = getGridDims();
  const visited = new Uint8Array(gw * gh);
  const queue = [[startX, startY]];
  visited[startY * gw + startX] = 1;
  let head = 0;

  while (head < queue.length) {
    const [cx, cy] = queue[head++];
    state.grid[cy][cx] = 0;

    const neighbors = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];

    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < gw && ny >= 0 && ny < gh) {
        const idx = ny * gw + nx;
        if (!visited[idx] && state.grid[ny][nx] === targetColor) {
          visited[idx] = 1;
          queue.push([nx, ny]);
        }
      }
    }
  }

  state.isDirtySinceImport = true;
  return true;
}

/**
 * Reemplaza todas las ocurrencias de `targetColorIndex` por `replacementColorIndex` en la capa activa
 * (respetando la selección activa si existe, e incluyendo `outOfBounds` cuando no hay selección).
 * @param {number} targetColorIndex - Índice de color origen a reemplazar.
 * @param {number} replacementColorIndex - Índice de color destino (0 para transparente).
 * @returns {boolean} True si hubo cambios.
 */
export function replaceColorInActiveLayer(targetColorIndex, replacementColorIndex) {
  if (targetColorIndex === undefined || targetColorIndex === replacementColorIndex) return false;
  const { w, h } = getGridDims();
  const hasSelection = Boolean(state.selection);
  let changed = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (hasSelection && !isInsideSelection(x, y)) continue;
      if (state.grid[y][x] === targetColorIndex) {
        state.grid[y][x] = replacementColorIndex;
        changed = true;
      }
    }
  }

  const activeLayer = state.layers?.[state.activeLayerIndex];
  if (!hasSelection && Array.isArray(activeLayer?.outOfBounds) && activeLayer.outOfBounds.length) {
    if (replacementColorIndex === 0) {
      const before = activeLayer.outOfBounds.length;
      activeLayer.outOfBounds = activeLayer.outOfBounds.filter(([, , val]) => val !== targetColorIndex);
      if (activeLayer.outOfBounds.length !== before) changed = true;
    } else {
      for (const entry of activeLayer.outOfBounds) {
        if (entry[2] === targetColorIndex) {
          entry[2] = replacementColorIndex;
          changed = true;
        }
      }
    }
  }

  if (changed) {
    state.isDirtySinceImport = true;
  }
  return changed;
}

/**
 * Reemplaza todas las ocurrencias de `targetColorIndex` por transparente (0) en la capa activa.
 * @param {number} targetColorIndex
 * @returns {boolean} True si hubo cambios.
 */
export function replaceColorWithTransparent(targetColorIndex) {
  if (targetColorIndex === undefined || targetColorIndex === 0) return false;
  return replaceColorInActiveLayer(targetColorIndex, 0);
}

