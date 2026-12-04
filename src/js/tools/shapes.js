/**
 * shapes.js: Algoritmos de rasterización geométrica pixel-art sin antialiasing:
 * - Bresenham Line (entero puro) + patrones discretos (sólida, punteada, guiones, punto-guión).
 * - Curvas Bézier de 1 a 3 puntos mediante Algoritmo de De Casteljau + muestreo Bresenham.
 * - Rectángulo, Midpoint Circle simétrico en 8 octantes y Triángulo isósceles.
 */

import { state, getGridDims, getSymmetryTransforms } from "../core/state.js";
import { markActiveLayerDirtyRect } from "../canvas/canvas.js";
import {
  plotWithMirror,
  plotBrushWithMirror,
  plotBrushPathWithMirror,
  isActiveCustomBrushDrawing,
  traceBresenhamPoints,
  isInsideSelection,
} from "./tools.js";
import { normalizePolygonVertices, forEachPolygonSpan } from "./polygonGeometry.js";

let scratchPathX = new Int32Array(2048);
let scratchPathY = new Int32Array(2048);
let scratchPathLen = 0;

function resetScratchPath() {
  scratchPathLen = 0;
}

function pushScratchPt(x, y) {
  if (scratchPathLen > 0 && scratchPathX[scratchPathLen - 1] === x && scratchPathY[scratchPathLen - 1] === y) {
    return;
  }
  if (scratchPathLen >= scratchPathX.length) {
    const nextCap = scratchPathX.length * 2;
    const nx = new Int32Array(nextCap);
    const ny = new Int32Array(nextCap);
    nx.set(scratchPathX);
    ny.set(scratchPathY);
    scratchPathX = nx;
    scratchPathY = ny;
  }
  scratchPathX[scratchPathLen] = x;
  scratchPathY[scratchPathLen] = y;
  scratchPathLen += 1;
}

function appendStyledLineToScratch(x0, y0, x1, y1, thickness, style) {
  if (!style || style === "solid") {
    traceBresenhamPoints(x0, y0, x1, y1, pushScratchPt);
    return;
  }
  let step = 0;
  traceBresenhamPoints(x0, y0, x1, y1, (cx, cy) => {
    if (shouldPlotPatternStep(step++, style, thickness)) {
      pushScratchPt(cx, cy);
    }
  });
}

function shouldUseBatchBrushPath(thickness) {
  return (
    isActiveCustomBrushDrawing() ||
    (thickness || 1) > 1 ||
    Boolean(state.activeBrushPattern && state.activeBrushPattern !== "solid")
  );
}

function flushScratchPath(colorIndex, thickness) {
  if (scratchPathLen > 0) {
    plotBrushPathWithMirror(scratchPathX, scratchPathY, scratchPathLen, colorIndex, thickness);
    scratchPathLen = 0;
  }
}

/**
 * Traza un segmento horizontal `[x0..x1]` en la fila `py` aplicando simetría y dirty-rect por rama.
 * Usa fast-path sin tiling con `getSymmetryTransforms` y fallback seguro a `plotWithMirror` en Tiled Mode.
 * @param {number} py
 * @param {number} x0
 * @param {number} x1
 * @param {number} colorIndex
 */
function plotSpanWithMirror(py, x0, x1, colorIndex) {
  const sx = x0 <= x1 ? x0 : x1;
  const ex = x0 <= x1 ? x1 : x0;
  const { w, h } = getGridDims();
  const tiled = state.tiledMode || "none";
  const tileX = tiled === "x" || tiled === "both";
  const tileY = tiled === "y" || tiled === "both";

  if (tileX || tileY) {
    for (let px = sx; px <= ex; px++) {
      plotWithMirror(px, py, colorIndex);
    }
    return;
  }

  const grid = state.grid;
  const hasSel = Boolean(state.selection);
  const transforms = getSymmetryTransforms(w, h);

  for (let t = 0; t < transforms.length; t++) {
    const { swap, sx: fsx, sy: fsy, ox, oy } = transforms[t];
    if (!swap) {
      const ty = oy + fsy * py;
      if (ty < 0 || ty >= h) continue;
      const row = grid[ty];
      if (!row) continue;
      const ax0 = ox + fsx * sx;
      const ax1 = ox + fsx * ex;
      const rx0 = Math.max(0, ax0 <= ax1 ? ax0 : ax1);
      const rx1 = Math.min(w - 1, ax0 <= ax1 ? ax1 : ax0);
      if (rx1 < rx0) continue;
      if (!hasSel) {
        for (let px = rx0; px <= rx1; px++) row[px] = colorIndex;
        markActiveLayerDirtyRect(rx0, ty, rx1, ty);
      } else {
        let dMinX = w;
        let dMaxX = -1;
        for (let px = rx0; px <= rx1; px++) {
          if (isInsideSelection(px, ty)) {
            row[px] = colorIndex;
            if (px < dMinX) dMinX = px;
            if (px > dMaxX) dMaxX = px;
          }
        }
        if (dMaxX >= dMinX) markActiveLayerDirtyRect(dMinX, ty, dMaxX, ty);
      }
    } else {
      const tx = ox + fsx * py;
      if (tx < 0 || tx >= w) continue;
      const ay0 = oy + fsy * sx;
      const ay1 = oy + fsy * ex;
      const ry0 = Math.max(0, ay0 <= ay1 ? ay0 : ay1);
      const ry1 = Math.min(h - 1, ay0 <= ay1 ? ay1 : ay0);
      if (ry1 < ry0) continue;
      if (!hasSel) {
        for (let y = ry0; y <= ry1; y++) {
          const row = grid[y];
          if (row) row[tx] = colorIndex;
        }
        markActiveLayerDirtyRect(tx, ry0, tx, ry1);
      } else {
        let dMinY = h;
        let dMaxY = -1;
        for (let y = ry0; y <= ry1; y++) {
          const row = grid[y];
          if (row && isInsideSelection(tx, y)) {
            row[tx] = colorIndex;
            if (y < dMinY) dMinY = y;
            if (y > dMaxY) dMaxY = y;
          }
        }
        if (dMaxY >= dMinY) markActiveLayerDirtyRect(tx, dMinY, tx, dMaxY);
      }
    }
  }
}

/**
 * Determina si el paso `step` debe pintarse según el estilo de línea y grosor.
 * @param {number} step
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} style
 * @param {number} thickness
 * @returns {boolean}
 */
// --- PATRONES DE TRAZO Y LÍNEAS BRESENHAM ---
function shouldPlotPatternStep(step, style, thickness) {
  if (style === "solid" || !style) return true;
  const unit = Math.max(1, thickness);
  if (style === "dotted") {
    return step % (unit + 1) === 0;
  }
  if (style === "dashed") {
    const on = unit * 3;
    const off = unit * 2;
    return step % (on + off) < on;
  }
  if (style === "dashdot") {
    const onLong = unit * 3;
    const gap = unit * 2;
    const onDot = unit;
    const period = onLong + gap + onDot + gap;
    const m = step % period;
    return m < onLong || (m >= onLong + gap && m < onLong + gap + onDot);
  }
  return true;
}

/**
 * Traza una línea recta pixel-perfect entre (x0, y0) y (x1, y1) con algoritmo de Bresenham.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} colorIndex
 * @param {number} [thickness=1]
 */
export function drawBresenhamLine(x0, y0, x1, y1, colorIndex, thickness = 1) {
  if (shouldUseBatchBrushPath(thickness)) {
    resetScratchPath();
    traceBresenhamPoints(x0, y0, x1, y1, pushScratchPt);
    flushScratchPath(colorIndex, thickness);
    state.isDirtySinceImport = true;
    return;
  }
  traceBresenhamPoints(x0, y0, x1, y1, (cx, cy) => {
    plotBrushWithMirror(cx, cy, colorIndex, thickness);
  });
  state.isDirtySinceImport = true;
}

/**
 * Traza una línea recta con estilo configurable (solid, dotted, dashed, dashdot).
 */
export function drawStyledLine(x0, y0, x1, y1, colorIndex, thickness = 1, style = "solid") {
  if (shouldUseBatchBrushPath(thickness)) {
    resetScratchPath();
    appendStyledLineToScratch(x0, y0, x1, y1, thickness, style);
    flushScratchPath(colorIndex, thickness);
    state.isDirtySinceImport = true;
    return;
  }
  if (style === "solid") {
    drawBresenhamLine(x0, y0, x1, y1, colorIndex, thickness);
    return;
  }
  let step = 0;
  traceBresenhamPoints(x0, y0, x1, y1, (cx, cy) => {
    if (shouldPlotPatternStep(step++, style, thickness)) {
      plotBrushWithMirror(cx, cy, colorIndex, thickness);
    }
  });
  state.isDirtySinceImport = true;
}

// --- CURVAS BÉZIER (ALGORITMO DE DE CASTELJAU) ---
/**
 * Evalúa un punto en una curva Bézier de grado arbitrario (De Casteljau).
 * @param {Array<{x: number, y: number}>} pts
 * @param {number} t
 * @returns {{x: number, y: number}}
 */
function evalDeCasteljau(pts, t) {
  let work = pts.map((p) => ({ x: p.x, y: p.y }));
  while (work.length > 1) {
    const next = [];
    for (let i = 0; i < work.length - 1; i++) {
      next.push({
        x: work[i].x + (work[i + 1].x - work[i].x) * t,
        y: work[i].y + (work[i + 1].y - work[i].y) * t,
      });
    }
    work = next;
  }
  return work[0];
}

/**
 * Traza una curva Bézier pixel-art de 1, 2 o 3 puntos de curvatura desde (x0,y0) hasta (x1,y1).
 * Con 1 punto de control ajusta el vértice para que el arco pase exactamente por el cursor.
 * @param {number} x0
 * @param {number} y0
 * @param {Array<{x: number, y: number}>} controlPoints
 * @param {number} x1
 * @param {number} y1
 * @param {number} colorIndex
 * @param {number} [thickness=1]
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} [style="solid"]
 */
export function drawBezierCurve(
  x0,
  y0,
  controlPoints,
  x1,
  y1,
  colorIndex,
  thickness = 1,
  style = "solid",
) {
  const cps = Array.isArray(controlPoints) ? controlPoints : [];
  let poly;
  if (cps.length === 1) {
    const p = cps[0];
    const cx = 2 * p.x - 0.5 * (x0 + x1);
    const cy = 2 * p.y - 0.5 * (y0 + y1);
    poly = [{ x: x0, y: y0 }, { x: cx, y: cy }, { x: x1, y: y1 }];
  } else {
    poly = [{ x: x0, y: y0 }, ...cps, { x: x1, y: y1 }];
  }

  let estLen = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    estLen += Math.hypot(poly[i + 1].x - poly[i].x, poly[i + 1].y - poly[i].y);
  }
  const samples = Math.max(16, Math.ceil(estLen * 2));

  let prevX = Math.round(x0);
  let prevY = Math.round(y0);
  let step = 0;
  let lastPlottedX = null;
  let lastPlottedY = null;

  const useBatchPath = shouldUseBatchBrushPath(thickness);
  if (useBatchPath) resetScratchPath();

  const plotPoint = (gx, gy) => {
    if (gx === lastPlottedX && gy === lastPlottedY) return;
    lastPlottedX = gx;
    lastPlottedY = gy;
    if (shouldPlotPatternStep(step++, style, thickness)) {
      if (useBatchPath) pushScratchPt(gx, gy);
      else plotBrushWithMirror(gx, gy, colorIndex, thickness);
    }
  };

  plotPoint(prevX, prevY);

  for (let i = 1; i <= samples; i++) {
    const pt = evalDeCasteljau(poly, i / samples);
    const bx = Math.round(pt.x);
    const by = Math.round(pt.y);
    if (bx === prevX && by === prevY) continue;
    traceBresenhamPoints(prevX, prevY, bx, by, (sx, sy) => {
      plotPoint(sx, sy);
    });
    prevX = bx;
    prevY = by;
  }

  if (useBatchPath) flushScratchPath(colorIndex, thickness);
  state.isDirtySinceImport = true;
}

/**
 * Alias compatible para curva cuadrática de 1 punto.
 */
export function drawQuadraticCurve(x0, y0, px, py, x1, y1, colorIndex, thickness = 1, style = "solid") {
  drawBezierCurve(x0, y0, [{ x: px, y: py }], x1, y1, colorIndex, thickness, style);
}

// --- FORMAS GEOMÉTRICAS (RECTÁNGULO, MIDPOINT CIRCLE, TRIÁNGULO) ---
/**
 * Traza un rectángulo alineado a la grilla (contorno o relleno).
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} colorIndex
 * @param {boolean} [filled=false]
 * @param {number} [thickness=1]
 */
export function drawPixelRect(x0, y0, x1, y1, colorIndex, filled = false, thickness = 1, style = "solid") {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);

  if (!filled) {
    if (shouldUseBatchBrushPath(thickness)) {
      resetScratchPath();
      appendStyledLineToScratch(minX, minY, maxX, minY, thickness, style);
      appendStyledLineToScratch(maxX, minY, maxX, maxY, thickness, style);
      appendStyledLineToScratch(maxX, maxY, minX, maxY, thickness, style);
      appendStyledLineToScratch(minX, maxY, minX, minY, thickness, style);
      flushScratchPath(colorIndex, thickness);
      state.isDirtySinceImport = true;
      return;
    }
    drawStyledLine(minX, minY, maxX, minY, colorIndex, thickness, style);
    drawStyledLine(maxX, minY, maxX, maxY, colorIndex, thickness, style);
    drawStyledLine(maxX, maxY, minX, maxY, colorIndex, thickness, style);
    drawStyledLine(minX, maxY, minX, minY, colorIndex, thickness, style);
    return;
  }

  for (let y = minY; y <= maxY; y++) {
    plotSpanWithMirror(y, minX, maxX, colorIndex);
  }
  state.isDirtySinceImport = true;
}

/**
 * Traza un círculo simétrico en 8 octantes mediante el algoritmo Midpoint Circle.
 * @param {number} cx Centro X.
 * @param {number} cy Centro Y.
 * @param {number} radius Radio en píxeles.
 * @param {number} colorIndex
 * @param {boolean} [filled=false]
 * @param {number} [thickness=1]
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} [style="solid"]
 */
export function drawMidpointCircle(cx, cy, radius, colorIndex, filled = false, thickness = 1, style = "solid") {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) {
    plotBrushWithMirror(cx, cy, colorIndex, filled ? 1 : thickness);
    state.isDirtySinceImport = true;
    return;
  }

  const plotSpan = (yOff, xSpan) => {
    plotSpanWithMirror(cy + yOff, cx - xSpan, cx + xSpan, colorIndex);
    if (yOff !== 0) plotSpanWithMirror(cy - yOff, cx - xSpan, cx + xSpan, colorIndex);
  };

  let x = r;
  let y = 0;
  let err = 1 - x;
  const styledOutline = !filled && style && style !== "solid";
  const useBatchPath = !filled && shouldUseBatchBrushPath(thickness);
  const octBuckets = useBatchPath && !styledOutline ? [[], [], [], [], [], [], [], []] : null;
  if (useBatchPath && !styledOutline) resetScratchPath();
  const ringPts = styledOutline ? new Map() : null;

  const addRingPt = (px, py) => {
    const key = (py + 32768) * 65536 + (px + 32768);
    if (!ringPts.has(key)) ringPts.set(key, { x: px, y: py, angle: Math.atan2(py - cy, px - cx) });
  };

  while (x >= y) {
    if (filled) {
      plotSpan(y, x);
      plotSpan(x, y);
    } else if (styledOutline) {
      addRingPt(cx + x, cy + y);
      addRingPt(cx - x, cy + y);
      addRingPt(cx + x, cy - y);
      addRingPt(cx - x, cy - y);
      addRingPt(cx + y, cy + x);
      addRingPt(cx - y, cy + x);
      addRingPt(cx + y, cy - x);
      addRingPt(cx - y, cy - x);
    } else if (useBatchPath) {
      octBuckets[0].push(cx + x, cy + y);
      octBuckets[1].push(cx - x, cy + y);
      octBuckets[2].push(cx + x, cy - y);
      octBuckets[3].push(cx - x, cy - y);
      octBuckets[4].push(cx + y, cy + x);
      octBuckets[5].push(cx - y, cy + x);
      octBuckets[6].push(cx + y, cy - x);
      octBuckets[7].push(cx - y, cy - x);
    } else {
      plotBrushWithMirror(cx + x, cy + y, colorIndex, thickness);
      plotBrushWithMirror(cx - x, cy + y, colorIndex, thickness);
      plotBrushWithMirror(cx + x, cy - y, colorIndex, thickness);
      plotBrushWithMirror(cx - x, cy - y, colorIndex, thickness);
      plotBrushWithMirror(cx + y, cy + x, colorIndex, thickness);
      plotBrushWithMirror(cx - y, cy + x, colorIndex, thickness);
      plotBrushWithMirror(cx + y, cy - x, colorIndex, thickness);
      plotBrushWithMirror(cx - y, cy - x, colorIndex, thickness);
    }
    y++;
    if (err < 0) {
      err += 2 * y + 1;
    } else {
      x--;
      err += 2 * (y - x + 1);
    }
  }

  if (octBuckets) {
    for (let b = 0; b < 8; b++) {
      const pts = octBuckets[b];
      for (let i = 0; i < pts.length; i += 2) {
        pushScratchPt(pts[i], pts[i + 1]);
      }
    }
  }

  if (styledOutline) {
    const sorted = Array.from(ringPts.values()).sort((a, b) => a.angle - b.angle);
    if (useBatchPath) resetScratchPath();
    for (let i = 0; i < sorted.length; i++) {
      if (shouldPlotPatternStep(i, style, thickness)) {
        if (useBatchPath) pushScratchPt(sorted[i].x, sorted[i].y);
        else plotBrushWithMirror(sorted[i].x, sorted[i].y, colorIndex, thickness);
      }
    }
    if (useBatchPath) flushScratchPath(colorIndex, thickness);
  } else if (useBatchPath) {
    flushScratchPath(colorIndex, thickness);
  }
  state.isDirtySinceImport = true;
}

/**
 * Traza una elipse (o círculo si el bounding box es cuadrado) pixel-perfect
 * usando el algoritmo de Zingl/Midpoint sobre `[x0, y0] → [x1, y1]`.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} colorIndex
 * @param {boolean} [filled=false]
 * @param {number} [thickness=1]
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} [style="solid"]
 */
export function drawMidpointEllipse(x0, y0, x1, y1, colorIndex, filled = false, thickness = 1, style = "solid") {
  let xa = Math.min(Math.round(x0), Math.round(x1));
  let xb = Math.max(Math.round(x0), Math.round(x1));
  let ya = Math.min(Math.round(y0), Math.round(y1));
  let yb = Math.max(Math.round(y0), Math.round(y1));

  let a = Math.abs(xb - xa);
  const b = Math.abs(yb - ya);
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;

  if (xa > xb) { xa = xb; xb += a; }
  if (ya > yb) ya = yb;
  ya += Math.floor((b + 1) / 2);
  yb = ya - b1;
  a *= 8 * a;
  b1 = 8 * b * b;

  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const styledOutline = !filled && style && style !== "solid";
  const useBatchPath = !filled && shouldUseBatchBrushPath(thickness);
  const quadBuckets = useBatchPath && !styledOutline ? [[], [], [], []] : null;
  if (useBatchPath && !styledOutline) resetScratchPath();
  const ringPts = styledOutline ? new Map() : null;
  const rowSpans = filled ? new Map() : null;

  const recordPoint = (px, py, qIdx = 0) => {
    if (filled) {
      const span = rowSpans.get(py);
      if (!span) rowSpans.set(py, [px, px]);
      else {
        if (px < span[0]) span[0] = px;
        if (px > span[1]) span[1] = px;
      }
    } else if (styledOutline) {
      const key = (py + 32768) * 65536 + (px + 32768);
      if (!ringPts.has(key)) ringPts.set(key, { x: px, y: py, angle: Math.atan2(py - cy, px - cx) });
    } else if (quadBuckets) {
      quadBuckets[qIdx].push(px, py);
    } else {
      plotBrushWithMirror(px, py, colorIndex, thickness);
    }
  };

  do {
    recordPoint(xb, ya, 0);
    recordPoint(xa, ya, 1);
    recordPoint(xa, yb, 2);
    recordPoint(xb, yb, 3);
    const e2 = 2 * err;
    if (e2 <= dy) { ya++; yb--; err += dy += a; }
    if (e2 >= dx || 2 * err > dy) { xa++; xb--; err += dx += b1; }
  } while (xa <= xb);

  while (ya - yb < b) {
    recordPoint(xa - 1, ya, 1);
    recordPoint(xb + 1, ya++, 0);
    recordPoint(xa - 1, yb, 2);
    recordPoint(xb + 1, yb--, 3);
  }

  if (quadBuckets) {
    for (let q = 0; q < 4; q++) {
      const pts = quadBuckets[q];
      for (let i = 0; i < pts.length; i += 2) {
        pushScratchPt(pts[i], pts[i + 1]);
      }
    }
  }

  if (filled) {
    for (const [py, [minX, maxX]] of rowSpans) {
      plotSpanWithMirror(py, minX, maxX, colorIndex);
    }
  } else if (styledOutline) {
    const sorted = Array.from(ringPts.values()).sort((p, q) => p.angle - q.angle);
    if (useBatchPath) resetScratchPath();
    for (let i = 0; i < sorted.length; i++) {
      if (shouldPlotPatternStep(i, style, thickness)) {
        if (useBatchPath) pushScratchPt(sorted[i].x, sorted[i].y);
        else plotBrushWithMirror(sorted[i].x, sorted[i].y, colorIndex, thickness);
      }
    }
    if (useBatchPath) flushScratchPath(colorIndex, thickness);
  } else if (useBatchPath) {
    flushScratchPath(colorIndex, thickness);
  }
  state.isDirtySinceImport = true;
}

/**
 * Traza un triángulo isósceles pixel-perfect dentro del bounding box (contorno o relleno).
 * @param {any} x0
 * @param {any} y0
 * @param {any} x1
 * @param {any} y1
 * @param {number} colorIndex
 * @param {boolean} [filled=false]
 * @param {number} [thickness=1]
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} [style="solid"]
 */
export function drawPixelTriangle(x0, y0, x1, y1, colorIndex, filled = false, thickness = 1, style = "solid") {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const invertY = y1 < y0;

  const apexX = Math.round((minX + maxX) / 2);
  const apexY = invertY ? maxY : minY;
  const baseY = invertY ? minY : maxY;

  if (!filled) {
    if (shouldUseBatchBrushPath(thickness)) {
      resetScratchPath();
      appendStyledLineToScratch(apexX, apexY, minX, baseY, thickness, style);
      appendStyledLineToScratch(minX, baseY, maxX, baseY, thickness, style);
      appendStyledLineToScratch(maxX, baseY, apexX, apexY, thickness, style);
      flushScratchPath(colorIndex, thickness);
      state.isDirtySinceImport = true;
      return;
    }
    drawStyledLine(apexX, apexY, minX, baseY, colorIndex, thickness, style);
    drawStyledLine(minX, baseY, maxX, baseY, colorIndex, thickness, style);
    drawStyledLine(maxX, baseY, apexX, apexY, colorIndex, thickness, style);
    return;
  }

  const totalH = Math.max(1, Math.abs(baseY - apexY));
  const stepY = baseY >= apexY ? 1 : -1;
  for (let i = 0; i <= totalH; i++) {
    const py = apexY + i * stepY;
    const t = totalH === 0 ? 1 : i / totalH;
    const lx = Math.round(apexX + (minX - apexX) * t);
    const rx = Math.round(apexX + (maxX - apexX) * t);
    plotSpanWithMirror(py, lx, rx, colorIndex);
  }
  state.isDirtySinceImport = true;
}

/**
 * Traza un polígono arbitrario de N vértices (contorno estilizado o relleno scanline pixel-perfect).
 * @param {Array<{x: number, y: number}>} vertices
 * @param {number} colorIndex
 * @param {boolean} [filled=true]
 * @param {number} [thickness=1]
 * @param {"solid"|"dotted"|"dashed"|"dashdot"} [style="solid"]
 * @returns {boolean}
 */
export function drawPixelPolygon(
  vertices,
  colorIndex,
  filled = true,
  thickness = 1,
  style = "solid",
) {
  const verts = normalizePolygonVertices(vertices);
  if (verts.length === 0) return false;

  if (verts.length === 1) {
    plotBrushWithMirror(verts[0].x, verts[0].y, colorIndex, filled ? 1 : thickness);
    state.isDirtySinceImport = true;
    return true;
  }

  if (verts.length === 2 || !filled) {
    const edgeCount = verts.length === 2 ? 1 : verts.length;
    if (shouldUseBatchBrushPath(thickness)) {
      resetScratchPath();
      for (let i = 0; i < edgeCount; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        appendStyledLineToScratch(a.x, a.y, b.x, b.y, thickness, style);
      }
      flushScratchPath(colorIndex, thickness);
      state.isDirtySinceImport = true;
      return true;
    }
    for (let i = 0; i < edgeCount; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      drawStyledLine(a.x, a.y, b.x, b.y, colorIndex, thickness, style);
    }
    state.isDirtySinceImport = true;
    return true;
  }

  forEachPolygonSpan(
    verts,
    (py, sx, ex) => {
      plotSpanWithMirror(py, sx, ex, colorIndex);
    },
    { includeOutline: true },
  );
  if ((thickness || 1) > 1) {
    if (shouldUseBatchBrushPath(thickness)) {
      resetScratchPath();
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        appendStyledLineToScratch(a.x, a.y, b.x, b.y, thickness, "solid");
      }
      flushScratchPath(colorIndex, thickness);
    } else {
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        drawStyledLine(a.x, a.y, b.x, b.y, colorIndex, thickness, "solid");
      }
    }
  }
  state.isDirtySinceImport = true;
  return true;
}
