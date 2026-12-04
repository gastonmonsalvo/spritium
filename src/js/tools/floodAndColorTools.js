/**
 * floodAndColorTools.js: Relleno Scanline/Tiled iterativo, gotero y reemplazo/borrado por color.
 */

import { state, pushState, getGridDims, isSymmetryActive, getSymmetryPoints } from "../core/state.js";
import { markActiveLayerDirtyRect } from "../canvas/canvas.js";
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
  const { w: gw, h: gh } = getGridDims();
  if (startX < 0 || startX >= gw || startY < 0 || startY >= gh) return false;
  const targetColor = state.grid[startY]?.[startX];
  if (targetColor === undefined || targetColor === 0) return false;

  const grid = state.grid;
  let stackCap = Math.max(1024, Math.min(gw * gh * 2, 65536));
  let stack = new Int32Array(stackCap);
  let sp = 0;
  const pushSpan = (x, y) => {
    if (sp + 2 > stackCap) {
      stackCap *= 2;
      const next = new Int32Array(stackCap);
      next.set(stack);
      stack = next;
    }
    stack[sp++] = x;
    stack[sp++] = y;
  };

  pushSpan(startX, startY);
  let minX = gw;
  let minY = gh;
  let maxX = -1;
  let maxY = -1;

  while (sp > 0) {
    const cy = stack[--sp];
    const seedX = stack[--sp];
    const row = grid[cy];
    if (!row || row[seedX] !== targetColor) continue;

    let lx = seedX;
    while (lx > 0 && row[lx - 1] === targetColor) lx--;
    let rx = seedX;
    while (rx + 1 < gw && row[rx + 1] === targetColor) rx++;

    for (let x = lx; x <= rx; x++) {
      row[x] = 0;
    }
    if (lx < minX) minX = lx;
    if (rx > maxX) maxX = rx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;

    if (cy > 0) {
      const upRow = grid[cy - 1];
      let inSpan = false;
      for (let x = lx; x <= rx; x++) {
        if (upRow[x] === targetColor) {
          if (!inSpan) {
            pushSpan(x, cy - 1);
            inSpan = true;
          }
        } else {
          inSpan = false;
        }
      }
    }
    if (cy + 1 < gh) {
      const downRow = grid[cy + 1];
      let inSpan = false;
      for (let x = lx; x <= rx; x++) {
        if (downRow[x] === targetColor) {
          if (!inSpan) {
            pushSpan(x, cy + 1);
            inSpan = true;
          }
        } else {
          inSpan = false;
        }
      }
    }
  }

  if (maxX >= minX) markActiveLayerDirtyRect(minX, minY, maxX, maxY);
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
  const sel = state.selection;
  const hasSelection = Boolean(sel);
  const yStart = hasSelection ? Math.max(0, sel.y) : 0;
  const yEnd = hasSelection ? Math.min(h - 1, sel.y + sel.h - 1) : h - 1;
  const xStart = hasSelection ? Math.max(0, sel.x) : 0;
  const xEnd = hasSelection ? Math.min(w - 1, sel.x + sel.w - 1) : w - 1;
  const selMask = hasSelection ? sel.mask : null;

  let changed = false;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = yStart; y <= yEnd; y++) {
    const row = state.grid[y];
    const maskRowOff = selMask ? (y - sel.y) * sel.w - sel.x : 0;
    for (let x = xStart; x <= xEnd; x++) {
      if (selMask && selMask[maskRowOff + x] !== 1) continue;
      if (row[x] === targetColorIndex) {
        row[x] = replacementColorIndex;
        changed = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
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
    if (maxX >= minX) markActiveLayerDirtyRect(minX, minY, maxX, maxY);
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

