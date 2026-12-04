/**
 * selectionStrategies.js: Estrategias de selección (Rectangular, Elipse, Lazo y Varita Mágica).
 */

import { state, getGridDims } from "../core/state.js";
import { renderAll, renderOverlaysOnly } from "../canvas/canvas.js";
import { magicSelectAt, cloneSelection, getSelectionMode, combineSelections } from "./tools.js";
import { forEachPolygonSpan } from "./polygonGeometry.js";
import { setStatus } from "../ui/index.js";
import { createBrushFromSelection } from "./customBrushes.js";

function buildShapeSelectionMask(shapeType, w, h, invertY) {
  const mask = new Uint8Array(w * h);
  if (shapeType === "ellipse") {
    const rx = w / 2;
    const ry = h / 2;
    for (let r = 0; r < h; r++) {
      const ny = (r + 0.5 - ry) / ry;
      for (let c = 0; c < w; c++) {
        const nx = (c + 0.5 - rx) / rx;
        if (nx * nx + ny * ny <= 1) {
          mask[r * w + c] = 1;
        }
      }
    }
    return mask;
  }

  // Triángulo isósceles pixel-perfect dentro del bounding box (consistente con drawPixelTriangle)
  const apexX = Math.round((w - 1) / 2);
  const apexY = invertY ? h - 1 : 0;
  const stepY = invertY ? -1 : 1;
  const totalH = Math.max(1, h - 1);
  for (let i = 0; i <= totalH; i++) {
    const py = apexY + i * stepY;
    const t = i / totalH;
    const lx = Math.round(apexX + (0 - apexX) * t);
    const rx = Math.round(apexX + (w - 1 - apexX) * t);
    const s = Math.min(lx, rx);
    const e = Math.max(lx, rx);
    for (let px = s; px <= e; px++) {
      mask[py * w + px] = 1;
    }
  }
  return mask;
}

function createBoxSelectStrategy(shapeType = "rect") {
  let baseSelection = null;
  let mode = "replace";
  let lastMoveKey = "";

  const clampX = (v) => Math.max(0, Math.min(getGridDims().w - 1, v));
  const clampY = (v) => Math.max(0, Math.min(getGridDims().h - 1, v));

  return {
    onDown({ x, y, button, event }) {
      if (button !== 0) return;
      const hadFloating = Boolean(state.floatingSelection);
      state.floatingSelection = null;
      const sx = clampX(x);
      const sy = clampY(y);
      mode = getSelectionMode(event);
      baseSelection = mode === "replace" ? null : cloneSelection(state.selection);
      state.isSelecting = true;
      state.selectStart = { x: sx, y: sy };
      lastMoveKey = `${sx},${sy},${event?.shiftKey ? 1 : 0}`;
      state.selection = combineSelections(baseSelection, { x: sx, y: sy, w: 1, h: 1 }, mode);
      if (hadFloating) renderAll();
      else renderOverlaysOnly();
    },
    onMove({ x, y, event }) {
      if (!state.isSelecting || !state.selectStart) return;
      let tx = clampX(x);
      let ty = clampY(y);
      const shift = Boolean(event?.shiftKey);
      if (shift && mode === "replace") {
        const dx = tx - state.selectStart.x;
        const dy = ty - state.selectStart.y;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        tx = clampX(state.selectStart.x + (dx >= 0 ? side : -side));
        ty = clampY(state.selectStart.y + (dy >= 0 ? side : -side));
      }
      const key = `${tx},${ty},${shift ? 1 : 0}`;
      if (key === lastMoveKey) return;
      lastMoveKey = key;

      const x1 = Math.min(state.selectStart.x, tx);
      const y1 = Math.min(state.selectStart.y, ty);
      const x2 = Math.max(state.selectStart.x, tx);
      const y2 = Math.max(state.selectStart.y, ty);
      const w = x2 - x1 + 1;
      const h = y2 - y1 + 1;

      let shapeSel = { x: x1, y: y1, w, h };
      if (shapeType !== "rect" && w > 1 && h > 1) {
        const mask = buildShapeSelectionMask(shapeType, w, h, ty < state.selectStart.y);
        shapeSel = { x: x1, y: y1, w, h, mask };
      }

      state.selection = combineSelections(baseSelection, shapeSel, mode);
      renderOverlaysOnly();
    },
    onUp() {
      if (state.isSelecting) {
        state.isSelecting = false;
        baseSelection = null;
        lastMoveKey = "";
        if (state.pendingBrushFromSelection && state.selection) {
          createBrushFromSelection();
          return;
        }
        renderOverlaysOnly();
      }
    },
  };
}

export const selectStrategy = createBoxSelectStrategy("rect");
export const ellipseSelectStrategy = createBoxSelectStrategy("ellipse");
export const triangleSelectStrategy = createBoxSelectStrategy("triangle");

export const lassoStrategy = (() => {
  let points = [];
  let baseSelection = null;
  let mode = "replace";

  const clampX = (v) => Math.max(0, Math.min(getGridDims().w - 1, v));
  const clampY = (v) => Math.max(0, Math.min(getGridDims().h - 1, v));

  const appendSegment = (x1, y1) => {
    const last = points[points.length - 1];
    if (last.x === x1 && last.y === y1) return false;
    let cx = last.x;
    let cy = last.y;
    const dx = Math.abs(x1 - cx);
    const dy = Math.abs(y1 - cy);
    const sx = cx < x1 ? 1 : -1;
    const sy = cy < y1 ? 1 : -1;
    let err = dx - dy;
    while (cx !== x1 || cy !== y1) {
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
      points.push({ x: cx, y: cy });
    }
    return true;
  };

  return {
    onDown({ x, y, button, event }) {
      if (button !== 0) return;
      mode = getSelectionMode(event);
      baseSelection = mode === "replace" ? null : cloneSelection(state.selection);
      if (mode === "replace") {
        state.selection = null;
      }
      points = [{ x: clampX(x), y: clampY(y) }];
      state.lassoPreview = points;
      renderOverlaysOnly();
    },
    onMove({ x, y }) {
      if (points.length === 0) return;
      if (appendSegment(clampX(x), clampY(y))) {
        state.lassoPreview = points;
        renderOverlaysOnly();
      }
    },
    onUp() {
      state.lassoPreview = null;
      if (points.length < 3) {
        points = [];
        baseSelection = null;
        renderOverlaysOnly();
        return;
      }

      const { w: gw, h: gh } = getGridDims();
      let minX = gw;
      let minY = gh;
      let maxX = 0;
      let maxY = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      const w = maxX - minX + 1;
      const h = maxY - minY + 1;
      const mask = new Uint8Array(w * h);

      // Incluir contorno del lazo + relleno interior SOTA por Edge Buckets Even-Odd (O(w·h) con mask.fill)
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        mask[(p.y - minY) * w + (p.x - minX)] = 1;
      }
      forEachPolygonSpan(
        points,
        (py, sx, ex) => {
          if (py < minY || py > maxY) return;
          const cx0 = sx < minX ? minX : sx;
          const cx1 = ex > maxX ? maxX : ex;
          if (cx0 <= cx1) {
            const rowOff = (py - minY) * w;
            mask.fill(1, rowOff + (cx0 - minX), rowOff + (cx1 - minX) + 1);
          }
        },
        { includeOutline: false },
      );

      const lassoSel = { x: minX, y: minY, w, h, mask };
      state.selection = combineSelections(baseSelection, lassoSel, mode);
      points = [];
      baseSelection = null;
      if (state.pendingBrushFromSelection && state.selection) {
        createBrushFromSelection();
        return;
      }
      renderOverlaysOnly();
      setStatus(
        state.selection
          ? { key: "log.sel_lasso", params: { w: state.selection.w, h: state.selection.h } }
          : { key: "log.sel_empty" },
      );
    },
  };
})();



export const magicSelectStrategy = {
  onDown({ x, y, button, event }) {
    if (button !== 0) return;
    const tol = Math.max(0, Math.min(64, Number(state.magicTolerance || 0)));
    const mode = getSelectionMode(event);
    const contiguous =
      event?.shiftKey && mode === "replace"
        ? false
        : state.magicContiguous !== false;
    if (magicSelectAt(x, y, { tolerance: tol, contiguous, mode })) {
      if (state.pendingBrushFromSelection && state.selection) {
        createBrushFromSelection();
        return;
      }
      renderOverlaysOnly();
      setStatus(
        state.selection
          ? { key: "log.sel_magic", params: { w: state.selection.w, h: state.selection.h } }
          : { key: "log.sel_empty" },
      );
    }
  },
  onMove() {},
  onUp() {},
};

// --- LÍNEA RECTA Y CURVA DE CASTELJAU (1-3 PUNTOS) ---
