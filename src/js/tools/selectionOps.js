/**
 * selectionOps.js: Operaciones de región activa, selección booleana, wrap tiled y varita mágica.
 */

import { state, getGridDims } from "../core/state.js";
import { renderAll, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import { parseColorToRgb } from "../core/color.js";

// --- REGIÓN ACTIVA Y SELECCIÓN BOOLEANA ---
/**
 * Devuelve el rectángulo activo: la selección actual o el lienzo completo.
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function getActiveRegion() {
  if (state.selection) {
    return {
      x: state.selection.x,
      y: state.selection.y,
      w: state.selection.w,
      h: state.selection.h,
    };
  }
  const { w, h } = getGridDims();
  return { x: 0, y: 0, w, h };
}

/**
 * Indica si la coordenada (x, y) cae dentro de la selección activa (o si no hay selección).
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isInsideSelection(x, y) {
  if (!state.selection) return true;
  const { x: sx, y: sy, w: sw, h: sh, mask } = state.selection;
  if (x < sx || x >= sx + sw || y < sy || y >= sy + sh) return false;
  if (mask) {
    return mask[(y - sy) * sw + (x - sx)] === 1;
  }
  return true;
}

/**
 * Clona un objeto de selección (incluyendo su máscara si existe).
 * @param {any} sel
 */
export function cloneSelection(sel) {
  if (!sel) return null;
  return {
    x: sel.x,
    y: sel.y,
    w: sel.w,
    h: sel.h,
    mask: sel.mask ? new Uint8Array(sel.mask) : undefined,
  };
}

/**
 * Determina el modo booleano de selección según modificadores:
 * Ctrl = agregar, Alt = restar, Ctrl+Shift/Ctrl+Alt = intersectar, sin modificador = reemplazar.
 * @param {MouseEvent|KeyboardEvent|null|undefined} event
 * @returns {"replace"|"add"|"subtract"|"intersect"}
 */
export function getSelectionMode(event) {
  const ctrl = Boolean(event?.ctrlKey || event?.metaKey);
  const alt = Boolean(event?.altKey);
  const shift = Boolean(event?.shiftKey);
  if (ctrl && (alt || shift)) return "intersect";
  if (ctrl) return "add";
  if (alt) return "subtract";
  return "replace";
}

function isPointInSelectionObj(sel, gx, gy) {
  if (!sel) return false;
  if (gx < sel.x || gx >= sel.x + sel.w || gy < sel.y || gy >= sel.y + sel.h) return false;
  if (!sel.mask) return true;
  return sel.mask[(gy - sel.y) * sel.w + (gx - sel.x)] === 1;
}

/**
 * Combina dos selecciones según `mode` ("replace", "add", "subtract", "intersect") y recorta su bounding box.
 * @param {any} baseSel
 * @param {any} newSel
 * @param {"replace"|"add"|"subtract"|"intersect"} [mode="replace"]
 */
export function combineSelections(baseSel, newSel, mode = "replace") {
  if (mode === "replace") return newSel || null;
  if (!baseSel) return mode === "add" ? newSel || null : null;
  if (!newSel) return mode === "intersect" ? null : cloneSelection(baseSel);

  const minX = Math.min(baseSel.x, newSel.x);
  const minY = Math.min(baseSel.y, newSel.y);
  const maxX = Math.max(baseSel.x + baseSel.w - 1, newSel.x + newSel.w - 1);
  const maxY = Math.max(baseSel.y + baseSel.h - 1, newSel.y + newSel.h - 1);

  const fullW = maxX - minX + 1;
  const fullH = maxY - minY + 1;
  const temp = new Uint8Array(fullW * fullH);

  // Pintar baseSel directamente sobre su sub-rectángulo (bit 1)
  const bxOff = baseSel.x - minX;
  const byOff = baseSel.y - minY;
  const bMask = baseSel.mask;
  if (!bMask) {
    for (let r = 0; r < baseSel.h; r++) {
      const rowOff = (byOff + r) * fullW + bxOff;
      temp.fill(1, rowOff, rowOff + baseSel.w);
    }
  } else {
    for (let r = 0; r < baseSel.h; r++) {
      const dstOff = (byOff + r) * fullW + bxOff;
      const srcOff = r * baseSel.w;
      for (let c = 0; c < baseSel.w; c++) {
        if (bMask[srcOff + c] === 1) temp[dstOff + c] = 1;
      }
    }
  }

  // Aplicar newSel directamente sobre su sub-rectángulo
  const nxOff = newSel.x - minX;
  const nyOff = newSel.y - minY;
  const nMask = newSel.mask;
  if (mode === "add") {
    if (!nMask) {
      for (let r = 0; r < newSel.h; r++) {
        const rowOff = (nyOff + r) * fullW + nxOff;
        temp.fill(1, rowOff, rowOff + newSel.w);
      }
    } else {
      for (let r = 0; r < newSel.h; r++) {
        const dstOff = (nyOff + r) * fullW + nxOff;
        const srcOff = r * newSel.w;
        for (let c = 0; c < newSel.w; c++) {
          if (nMask[srcOff + c] === 1) temp[dstOff + c] = 1;
        }
      }
    }
  } else if (mode === "subtract") {
    if (!nMask) {
      for (let r = 0; r < newSel.h; r++) {
        const rowOff = (nyOff + r) * fullW + nxOff;
        temp.fill(0, rowOff, rowOff + newSel.w);
      }
    } else {
      for (let r = 0; r < newSel.h; r++) {
        const dstOff = (nyOff + r) * fullW + nxOff;
        const srcOff = r * newSel.w;
        for (let c = 0; c < newSel.w; c++) {
          if (nMask[srcOff + c] === 1) temp[dstOff + c] = 0;
        }
      }
    }
  } else {
    // intersect: marcar intersección con bit 2 (valor 3 = en ambos)
    if (!nMask) {
      for (let r = 0; r < newSel.h; r++) {
        const dstOff = (nyOff + r) * fullW + nxOff;
        for (let c = 0; c < newSel.w; c++) {
          if (temp[dstOff + c] === 1) temp[dstOff + c] = 3;
        }
      }
    } else {
      for (let r = 0; r < newSel.h; r++) {
        const dstOff = (nyOff + r) * fullW + nxOff;
        const srcOff = r * newSel.w;
        for (let c = 0; c < newSel.w; c++) {
          if (nMask[srcOff + c] === 1 && temp[dstOff + c] === 1) temp[dstOff + c] = 3;
        }
      }
    }
  }

  const targetVal = mode === "intersect" ? 3 : 1;
  let tMinX = fullW;
  let tMinY = fullH;
  let tMaxX = -1;
  let tMaxY = -1;
  let count = 0;
  for (let r = 0; r < fullH; r++) {
    const rowOff = r * fullW;
    for (let c = 0; c < fullW; c++) {
      if (temp[rowOff + c] === targetVal) {
        count++;
        if (c < tMinX) tMinX = c;
        if (c > tMaxX) tMaxX = c;
        if (r < tMinY) tMinY = r;
        if (r > tMaxY) tMaxY = r;
      }
    }
  }

  if (count === 0) return null;

  const w = tMaxX - tMinX + 1;
  const h = tMaxY - tMinY + 1;
  const outX = minX + tMinX;
  const outY = minY + tMinY;
  if (count === w * h) {
    return { x: outX, y: outY, w, h };
  }

  const mask = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    const srcOff = (tMinY + r) * fullW + tMinX;
    const dstOff = r * w;
    for (let c = 0; c < w; c++) {
      mask[dstOff + c] = temp[srcOff + c] === targetVal ? 1 : 0;
    }
  }

  return { x: outX, y: outY, w, h, mask };
}


// --- TRAZADO BRESENHAM, SIMETRÍA Y TILED WRAP ---
/**
 * Envuelve una coordenada X si Tiled Mode está activo en el eje X.
 * @param {number} x
 * @param {number} [width=getGridDims().w]
 * @returns {number}
 */
export function wrapCoordX(x, width = getGridDims().w) {
  if (state.tiledMode === "x" || state.tiledMode === "both") {
    return ((x % width) + width) % width;
  }
  return x;
}

/**
 * Envuelve una coordenada Y si Tiled Mode está activo en el eje Y.
 * @param {number} y
 * @param {number} [height=getGridDims().h]
 * @returns {number}
 */
export function wrapCoordY(y, height = getGridDims().h) {
  if (state.tiledMode === "y" || state.tiledMode === "both") {
    return ((y % height) + height) % height;
  }
  return y;
}

/**
 * Pinta un píxel en la capa activa respetando Tiled Mode, selección y ejes espejo H/V.
 * @param {number} x
 * @param {number} y
 * @param {number} colorIndex Índice de paleta (0 = transparente).

/**
 * Limpia (vuelve transparente) todos los píxeles dentro de la selección activa.
 * @returns {boolean} True si había selección activa.
 */
export function clearSelection() {
  if (!state.selection) return false;
  const { x, y, w, h } = state.selection;
  for (let r = y; r < y + h; r++) {
    const row = state.grid[r];
    if (!row) continue;
    for (let c = x; c < x + w; c++) {
      if (isInsideSelection(c, r) && row[c] !== undefined) {
        row[c] = 0;
      }
    }
  }
  if (w > 0 && h > 0) markActiveLayerDirtyRect(x, y, x + w - 1, y + h - 1);
  const activeLayer = state.layers?.[state.activeLayerIndex];
  if (Array.isArray(activeLayer?.outOfBounds) && activeLayer.outOfBounds.length > 0) {
    activeLayer.outOfBounds = activeLayer.outOfBounds.filter(([ox, oy]) => !isInsideSelection(ox, oy));
  }
  state.floatingSelection = null;
  state.isDirtySinceImport = true;
  return true;
}

/**
 * Selección inteligente (Varita Mágica) por inundación o global con tolerancia.
 * @param {any} startX
 * @param {any} startY
 * @param {Object} [options]
 */
export function magicSelectAt(startX, startY, { tolerance = 0, contiguous = true, mode = "replace" } = {}) {
  const { w: gw, h: gh } = getGridDims();
  const sx = wrapCoordX(startX, gw);
  const sy = wrapCoordY(startY, gh);
  const targetIdx = state.grid[sy]?.[sx];
  if (targetIdx === undefined) return false;

  const targetRgb = targetIdx === 0 ? null : parseColorToRgb(state.paletteMap[targetIdx]);
  const tolSq = (tolerance * 2.2) ** 2;
  let maxPalIdx = targetIdx;
  const palEntries = Object.entries(state.paletteMap || {});
  for (let i = 0; i < palEntries.length; i++) {
    const idx = Number(palEntries[i][0]);
    if (idx > maxPalIdx && Number.isFinite(idx)) maxPalIdx = idx;
  }
  const matchLut = new Uint8Array(maxPalIdx + 1);
  matchLut[targetIdx] = 1;
  if (tolerance > 0 && targetIdx !== 0 && targetRgb) {
    for (let i = 0; i < palEntries.length; i++) {
      const idx = Number(palEntries[i][0]);
      if (idx <= 0 || idx === targetIdx) continue;
      const rgb = parseColorToRgb(palEntries[i][1]);
      if (!rgb) continue;
      const dr = rgb[0] - targetRgb[0];
      const dg = rgb[1] - targetRgb[1];
      const db = rgb[2] - targetRgb[2];
      if (dr * dr + dg * dg + db * db <= tolSq) matchLut[idx] = 1;
    }
  }
  const lutLen = matchLut.length;

  const selected = new Uint8Array(gw * gh);
  const grid = state.grid;
  let minX = gw;
  let maxX = -1;
  let minY = gh;
  let maxY = -1;
  let selectedCount = 0;

  if (contiguous) {
    const startIdx = grid[sy][sx];
    if (startIdx >= lutLen || !matchLut[startIdx]) return false;

    let stackCap = Math.max(1024, Math.min(gw * gh, 65536));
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

    pushSpan(sx, sy);

    while (sp > 0) {
      const cy = stack[--sp];
      const seedX = stack[--sp];
      const rowOff = cy * gw;
      if (selected[rowOff + seedX]) continue;
      const row = grid[cy];
      const sv = row[seedX];
      if (sv >= lutLen || !matchLut[sv]) continue;

      let lx = seedX;
      while (lx > 0 && !selected[rowOff + lx - 1]) {
        const v = row[lx - 1];
        if (v >= lutLen || !matchLut[v]) break;
        lx--;
      }
      let rx = seedX;
      while (rx + 1 < gw && !selected[rowOff + rx + 1]) {
        const v = row[rx + 1];
        if (v >= lutLen || !matchLut[v]) break;
        rx++;
      }

      selected.fill(1, rowOff + lx, rowOff + rx + 1);
      selectedCount += rx - lx + 1;
      if (lx < minX) minX = lx;
      if (rx > maxX) maxX = rx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      if (cy > 0) {
        const upRow = grid[cy - 1];
        const upOff = rowOff - gw;
        let inSpan = false;
        for (let x = lx; x <= rx; x++) {
          const v = upRow[x];
          if (!selected[upOff + x] && v < lutLen && matchLut[v]) {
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
        const downOff = rowOff + gw;
        let inSpan = false;
        for (let x = lx; x <= rx; x++) {
          const v = downRow[x];
          if (!selected[downOff + x] && v < lutLen && matchLut[v]) {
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
  } else {
    for (let y = 0; y < gh; y++) {
      const row = grid[y];
      const rowOff = y * gw;
      for (let x = 0; x < gw; x++) {
        const idx = row[x];
        if (idx < lutLen && matchLut[idx]) {
          selected[rowOff + x] = 1;
          selectedCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (selectedCount === 0) return false;

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  let nextSel;
  if (selectedCount === w * h) {
    nextSel = { x: minX, y: minY, w, h };
  } else {
    const mask = new Uint8Array(w * h);
    for (let y = minY; y <= maxY; y++) {
      const srcOff = y * gw + minX;
      const dstOff = (y - minY) * w;
      mask.set(selected.subarray(srcOff, srcOff + w), dstOff);
    }
    nextSel = { x: minX, y: minY, w, h, mask };
  }

  state.selection = combineSelections(state.selection, nextSel, mode);
  return true;
}

/**
 * Selecciona la totalidad del lienzo activo.
 */
export function selectAll() {
  const { w, h } = getGridDims();
  state.selection = { x: 0, y: 0, w, h };
  return true;
}

/**
 * Invierte la máscara de selección actual sobre todo el lienzo.
 */
export function invertSelection() {
  const { w, h } = getGridDims();
  if (!state.selection) {
    return selectAll();
  }
  const mask = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isInsideSelection(x, y)) {
        mask[y * w + x] = 1;
        count++;
      }
    }
  }
  if (count === 0) {
    state.selection = null;
    return false;
  }
  state.selection = { x: 0, y: 0, w, h, mask };
  return true;
}
