/**
 * tools.js: Trazado Bresenham, simetría, pinceles y Spray,
 * más fachada de re-exportación para selectionOps.js, floodAndColorTools.js y pixelFilters.js.
 */

import {
  state,
  pushState,
  getGridDims,
  isSymmetryActive,
  getSymmetryPoints,
  getSymmetryTransforms,
  forEachSymmetryPoint,
} from "../core/state.js";
import { renderAll, markActiveLayerDirtyPixel, markActiveLayerDirtyRect, markActiveLayerDirtyFull } from "../canvas/canvas.js";
import { getBrushShapeOffsets, matchesBrushPattern } from "./customBrushCore.js";
import {
  getCompiledCustomBrush,
  stampCompiledBrushAtCore,
  stampCompiledBrushPathCore,
} from "./customBrushStampCore.js";
import { stampStandardBrushPathCore } from "./brushPathEngineCore.js";
import {
  getActiveRegion,
  isInsideSelection,
  cloneSelection,
  getSelectionMode,
  combineSelections,
  wrapCoordX,
  wrapCoordY,
  clearSelection,
  magicSelectAt,
  selectAll,
  invertSelection,
} from "./selectionOps.js";
import {
  floodFill,
  pickColorAt,
  removeConnectedColor,
  replaceColorInActiveLayer,
  replaceColorWithTransparent,
} from "./floodAndColorTools.js";
import {
  applyJumbleAt,
  applyBlurAt,
  applyNoiseAt,
  applyNoiseToRegion,
  applyHslToRegion,
} from "./pixelFilters.js";

export {
  getActiveRegion,
  isInsideSelection,
  cloneSelection,
  getSelectionMode,
  combineSelections,
  wrapCoordX,
  wrapCoordY,
  clearSelection,
  magicSelectAt,
  selectAll,
  invertSelection,
  floodFill,
  pickColorAt,
  removeConnectedColor,
  replaceColorInActiveLayer,
  replaceColorWithTransparent,
  applyJumbleAt,
  applyBlurAt,
  applyNoiseAt,
  applyNoiseToRegion,
  applyHslToRegion,
};

/**
 * Pinta un píxel en (x, y) aplicando espejado horizontal/vertical.
 * @param {number} x
 * @param {number} y
 * @param {number} colorIndex
 */
export function plotWithMirror(x, y, colorIndex) {
  const { w, h } = getGridDims();
  const tiled = state.tiledMode || "none";
  const tileX = tiled === "x" || tiled === "both";
  const tileY = tiled === "y" || tiled === "both";
  const wx = wrapCoordX(x, w);
  const wy = wrapCoordY(y, h);

  forEachSymmetryPoint(wx, wy, w, h, (rawPx, rawPy) => {
    const px = tileX ? wrapCoordX(rawPx, w) : rawPx;
    const py = tileY ? wrapCoordY(rawPy, h) : rawPy;
    if (px < 0 || px >= w || py < 0 || py >= h) return;
    if (isInsideSelection(px, py) && state.grid[py]?.[px] !== undefined) {
      state.grid[py][px] = colorIndex;
      markActiveLayerDirtyPixel(px, py);
    }
  });
}

/**
 * Calcula los desplazamientos relativos [start, end] para un pincel/grosor cuadrado de `size` px.
 * @param {number} [size=state.brushSize]
 * @returns {{start: number, end: number, size: number}}
 */
export function getBrushOffsets(size = state.brushSize) {
  const clamped = Math.max(1, Math.min(256, Math.round(Number(size) || 1)));
  const start = -Math.floor((clamped - 1) / 2);
  return { start, end: start + clamped - 1, size: clamped };
}

/**
 * Pinta un sello de grosor `brushSize` centrado en (cx, cy) respetando selección y espejos H/V.
 * @param {number} cx
 * @param {number} cy
 * @param {number} colorIndex
 * @param {number} [brushSize=state.brushSize]
 */
const BRUSH_PATTERN_TOOLS = new Set(["pencil", "line", "rect", "circle", "triangle", "polygon", "contour"]);

let cachedBrushListRef = null;
let cachedBrushId = null;
let cachedBrushRef = null;

/**
 * Devuelve el pincel personalizado activo con caché O(1) (evita `.find()` en cada punto de trazo).
 * @returns {any | null}
 */
export function getActiveCustomBrushCached() {
  const id = state.activeCustomBrushId;
  if (!id) return null;
  const list = state.customBrushes;
  if (!Array.isArray(list) || list.length === 0) return null;
  if (list === cachedBrushListRef && id === cachedBrushId && cachedBrushRef && cachedBrushRef.id === id) {
    return cachedBrushRef;
  }
  const found = list.find((b) => b.id === id) || null;
  cachedBrushListRef = list;
  cachedBrushId = id;
  cachedBrushRef = found;
  return found;
}

/**
 * Indica si la herramienta actual está pintando con un pincel personalizado activo.
 * @returns {boolean}
 */
export function isActiveCustomBrushDrawing() {
  return Boolean(
    BRUSH_PATTERN_TOOLS.has(state.currentTool) &&
      state.activeCustomBrushId &&
      getActiveCustomBrushCached()?.pixels?.length,
  );
}

/**
 * Pinta un sello de pincel (estándar o personalizado) respetando los ejes de simetría.
 * @param {number} cx
 * @param {number} cy
 * @param {number} colorIndex
 * @param {number} [brushSize=state.brushSize]
 */
export function plotBrushWithMirror(cx, cy, colorIndex, brushSize = state.brushSize) {
  const allowBrushPattern = BRUSH_PATTERN_TOOLS.has(state.currentTool);

  if (allowBrushPattern && state.activeCustomBrushId) {
    const brush = getActiveCustomBrushCached();
    if (brush?.pixels?.length) {
      const useOrigColor = colorIndex !== 0 && state.customBrushMode === "color";
      const bw = Math.max(1, Number(brush.w) || 1);
      const bh = Math.max(1, Number(brush.h) || 1);
      const nativeSize = Math.max(bw, bh);
      const targetSize = Math.max(1, Math.round(Number(brushSize) || nativeSize));
      const compiled = getCompiledCustomBrush(brush, targetSize, state.paletteMap, useOrigColor);
      const { w, h } = getGridDims();
      const tiled = state.tiledMode || "none";
      const dirtyRects = stampCompiledBrushAtCore({
        grid: state.grid,
        gw: w,
        gh: h,
        cx,
        cy,
        compiled,
        colorIndex,
        useOrigColor,
        transforms: getSymmetryTransforms(w, h),
        selection: state.selection,
        tileX: tiled === "x" || tiled === "both",
        tileY: tiled === "y" || tiled === "both",
      });
      for (let i = 0; i < dirtyRects.length; i++) {
        const r = dirtyRects[i];
        markActiveLayerDirtyRect(r[0], r[1], r[2], r[3]);
      }
      return;
    }
  }

  const pat = allowBrushPattern ? (state.activeBrushPattern || "solid") : "solid";
  const shape = allowBrushPattern && pat === "solid" ? (state.brushShape || "square") : "square";
  const { start, end, size } = getBrushOffsets(brushSize);
  const isSolid = pat === "solid";
  const anchorX = state.patternAnchor ? state.patternAnchor.x : cx + start;
  const anchorY = state.patternAnchor ? state.patternAnchor.y : cy + start;
  if (size <= 1) {
    if (isSolid || matchesBrushPattern(cx, cy, pat, anchorX, anchorY, size)) {
      plotWithMirror(cx, cy, colorIndex);
    }
    return;
  }
  if (shape !== "square") {
    const offsets = getBrushShapeOffsets(size, shape);
    if (isSolid) {
      const { w, h } = getGridDims();
      const tiled = state.tiledMode || "none";
      const tileX = tiled === "x" || tiled === "both";
      const tileY = tiled === "y" || tiled === "both";
      if (!tileX && !tileY) {
        const grid = state.grid;
        const hasSel = Boolean(state.selection);
        const transforms = getSymmetryTransforms(w, h);
        for (let t = 0; t < transforms.length; t++) {
          const { swap, sx, sy, ox, oy } = transforms[t];
          let minX = w;
          let minY = h;
          let maxX = -1;
          let maxY = -1;
          for (let i = 0; i < offsets.length; i++) {
            const x0 = cx + offsets[i][0];
            const y0 = cy + offsets[i][1];
            const px = swap ? ox + sx * y0 : ox + sx * x0;
            const py = swap ? oy + sy * x0 : oy + sy * y0;
            if (px < 0 || px >= w || py < 0 || py >= h) continue;
            if (hasSel && !isInsideSelection(px, py)) continue;
            const row = grid[py];
            if (row && row[px] !== undefined) {
              row[px] = colorIndex;
              if (px < minX) minX = px;
              if (px > maxX) maxX = px;
              if (py < minY) minY = py;
              if (py > maxY) maxY = py;
            }
          }
          if (maxX >= minX) markActiveLayerDirtyRect(minX, minY, maxX, maxY);
        }
        return;
      }
    }
    for (let i = 0; i < offsets.length; i++) {
      const [dx, dy] = offsets[i];
      const px = cx + dx;
      const py = cy + dy;
      if (isSolid || matchesBrushPattern(px, py, pat, anchorX, anchorY, size)) {
        plotWithMirror(px, py, colorIndex);
      }
    }
    return;
  }
  if (isSolid) {
    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    if (!tileX && !tileY) {
      const grid = state.grid;
      const hasSel = Boolean(state.selection);
      const transforms = getSymmetryTransforms(w, h);
      const xStart = cx + start;
      const xEnd = cx + end;
      const yStart = cy + start;
      const yEnd = cy + end;
      for (let t = 0; t < transforms.length; t++) {
        const { swap, sx, sy, ox, oy } = transforms[t];
        const ax0 = swap ? ox + sx * yStart : ox + sx * xStart;
        const ax1 = swap ? ox + sx * yEnd : ox + sx * xEnd;
        const ay0 = swap ? oy + sy * xStart : oy + sy * yStart;
        const ay1 = swap ? oy + sy * xEnd : oy + sy * yEnd;
        const rx0 = Math.max(0, ax0 <= ax1 ? ax0 : ax1);
        const rx1 = Math.min(w - 1, ax0 <= ax1 ? ax1 : ax0);
        const ry0 = Math.max(0, ay0 <= ay1 ? ay0 : ay1);
        const ry1 = Math.min(h - 1, ay0 <= ay1 ? ay1 : ay0);
        if (rx1 < rx0 || ry1 < ry0) continue;
        if (!hasSel) {
          for (let py = ry0; py <= ry1; py++) {
            const row = grid[py];
            if (!row) continue;
            for (let px = rx0; px <= rx1; px++) {
              row[px] = colorIndex;
            }
          }
        } else {
          for (let py = ry0; py <= ry1; py++) {
            const row = grid[py];
            if (!row) continue;
            for (let px = rx0; px <= rx1; px++) {
              if (isInsideSelection(px, py)) row[px] = colorIndex;
            }
          }
        }
        markActiveLayerDirtyRect(rx0, ry0, rx1, ry1);
      }
      return;
    }
    for (let dy = start; dy <= end; dy++) {
      const py = cy + dy;
      for (let dx = start; dx <= end; dx++) {
        plotWithMirror(cx + dx, py, colorIndex);
      }
    }
    return;
  }
  const { w, h } = getGridDims();
  const tiled = state.tiledMode || "none";
  const dirtyRects = stampStandardBrushPathCore({
    grid: state.grid,
    gw: w,
    gh: h,
    pointsX: [cx],
    pointsY: [cy],
    pointCount: 1,
    size,
    shape: "square",
    pattern: pat,
    anchorX,
    anchorY,
    colorIndex,
    transforms: getSymmetryTransforms(w, h),
    selection: state.selection,
    tileX: tiled === "x" || tiled === "both",
    tileY: tiled === "y" || tiled === "both",
  });
  for (let i = 0; i < dirtyRects.length; i++) {
    const r = dirtyRects[i];
    markActiveLayerDirtyRect(r[0], r[1], r[2], r[3]);
  }
}

/**
 * Estampa una trayectoria completa de `pointCount` puntos `(pointsX, pointsY)` usando el motor
 * batch de pincel personalizado cuando hay uno activo, o `plotBrushWithMirror` como fallback.
 * @param {Int32Array | number[]} pointsX
 * @param {Int32Array | number[]} pointsY
 * @param {number} pointCount
 * @param {number} colorIndex
 * @param {number} [brushSize=state.brushSize]
 */
export function plotBrushPathWithMirror(pointsX, pointsY, pointCount, colorIndex, brushSize = state.brushSize) {
  if (pointCount <= 0) return;
  const allowBrushPattern = BRUSH_PATTERN_TOOLS.has(state.currentTool);
  if (allowBrushPattern && state.activeCustomBrushId) {
    const brush = getActiveCustomBrushCached();
    if (brush?.pixels?.length) {
      const useOrigColor = colorIndex !== 0 && state.customBrushMode === "color";
      const bw = Math.max(1, Number(brush.w) || 1);
      const bh = Math.max(1, Number(brush.h) || 1);
      const nativeSize = Math.max(bw, bh);
      const targetSize = Math.max(1, Math.round(Number(brushSize) || nativeSize));
      const compiled = getCompiledCustomBrush(brush, targetSize, state.paletteMap, useOrigColor);
      const { w, h } = getGridDims();
      const tiled = state.tiledMode || "none";
      const dirtyRects = stampCompiledBrushPathCore({
        grid: state.grid,
        gw: w,
        gh: h,
        pointsX,
        pointsY,
        pointCount,
        compiled,
        colorIndex,
        useOrigColor,
        transforms: getSymmetryTransforms(w, h),
        selection: state.selection,
        tileX: tiled === "x" || tiled === "both",
        tileY: tiled === "y" || tiled === "both",
      });
      for (let i = 0; i < dirtyRects.length; i++) {
        const r = dirtyRects[i];
        markActiveLayerDirtyRect(r[0], r[1], r[2], r[3]);
      }
      return;
    }
  }
  const pat = allowBrushPattern ? (state.activeBrushPattern || "solid") : "solid";
  const shape = allowBrushPattern && pat === "solid" ? (state.brushShape || "square") : "square";
  const { start, size } = getBrushOffsets(brushSize);
  const anchorX = state.patternAnchor ? state.patternAnchor.x : pointsX[0] + start;
  const anchorY = state.patternAnchor ? state.patternAnchor.y : pointsY[0] + start;
  const { w, h } = getGridDims();
  const tiled = state.tiledMode || "none";
  const dirtyRects = stampStandardBrushPathCore({
    grid: state.grid,
    gw: w,
    gh: h,
    pointsX,
    pointsY,
    pointCount,
    size,
    shape,
    pattern: pat,
    anchorX,
    anchorY,
    colorIndex,
    transforms: getSymmetryTransforms(w, h),
    selection: state.selection,
    tileX: tiled === "x" || tiled === "both",
    tileY: tiled === "y" || tiled === "both",
  });
  for (let i = 0; i < dirtyRects.length; i++) {
    const r = dirtyRects[i];
    markActiveLayerDirtyRect(r[0], r[1], r[2], r[3]);
  }
}

/**
 * Recorre todos los puntos enteros entre (x0, y0) y (x1, y1) con el algoritmo de Bresenham.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {(x: number, y: number) => void} onPoint
 */
export function traceBresenhamPoints(x0, y0, x1, y1, onPoint) {
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    onPoint(cx, cy);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
}

/**
 * Copia in-place un snapshot de grilla dentro de la capa activa sin romper la referencia.
 * @param {number[][]} baseGrid
 */
export function restoreActiveLayerFromSnapshot(baseGrid) {
  const { w, h } = getGridDims();
  for (let y = 0; y < h; y++) {
    const srcRow = baseGrid[y];
    const dstRow = state.grid[y];
    if (!srcRow || !dstRow) continue;
    for (let x = 0; x < w; x++) {
      dstRow[x] = srcRow[x];
    }
  }
  markActiveLayerDirtyFull();
}

/**
 * Aplica la herramienta de pincel, goma o tarro en la coordenada (x, y).
 * @param {number} x
 * @param {number} y
 * @param {boolean} [isRightClick=false]
 */
export function applyToolAt(x, y, isRightClick = false) {
  const tx = wrapCoordX(x);
  const ty = wrapCoordY(y);
  const colorIndex =
    state.currentTool === "eraser"
      ? 0
      : isRightClick
        ? (state.secondaryColorIndex ?? 0)
        : state.currentColorIndex;

  if (state.currentTool === "bucket") {
    if (!isInsideSelection(tx, ty)) return;
    pushState();
    floodFill(tx, ty, colorIndex);
    state.isDirtySinceImport = true;
    renderAll();
    return;
  }

  const size = Math.max(1, Math.round(state.brushSize || 1));
  if (size <= 1) {
    if (!isInsideSelection(tx, ty)) return;
    if (!state.grid[ty] || state.grid[ty][tx] === undefined) return;
    if (state.grid[ty][tx] === colorIndex && !isSymmetryActive()) return;
  }

  plotBrushWithMirror(tx, ty, colorIndex, size);
  state.isDirtySinceImport = true;
  renderAll();
}

/**
 * Spray Tool (Aerógrafo): rocía píxeles aleatorios dentro de la huella discreta circular
 * `getBrushShapeOffsets(diameter, "circle")` garantizando que ningún píxel exceda el área real.
 * @param {number} cx
 * @param {number} cy
 * @param {number} colorIndex
 * @param {number} [brushSize=state.brushSize]
 * @param {number} [density=0.25]
 */
export function applySprayAt(cx, cy, colorIndex, brushSize = state.brushSize, density = 0.25) {
  const diameter = Math.max(2, Math.min(256, Math.round(Number(brushSize) || 2)));
  const offsets = getBrushShapeOffsets(diameter, "circle");
  if (!offsets.length) return;
  const effDensity = Math.max(0.05, Math.min(1, Number(density) || 0.25));
  const drops = Math.max(1, Math.round(offsets.length * effDensity * 0.35));

  for (let i = 0; i < drops; i++) {
    const [dx, dy] = offsets[Math.floor(Math.random() * offsets.length)];
    plotWithMirror(cx + dx, cy + dy, colorIndex);
  }
  state.isDirtySinceImport = true;
}

