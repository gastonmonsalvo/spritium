/**
 * toolStrategies.js: Patrón Strategy ({ onDown, onMove, onUp }) para las herramientas del lienzo.
 */

import { state, pushLayerState, commitLayerHistoryDelta, cloneGrid, getGridDims, isSymmetryActive, getSymmetryPoints, getSymmetryTransforms, forEachSymmetryPoint } from "../core/state.js";
import { renderAll, zoomAtClientPoint, markActiveLayerDirtyPixel, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import {
  createTileSnapshotSession,
  backupSymmetryBox,
  restoreSessionDirty,
  resetTileSnapshotSession,
} from "./previewPatchCore.js";
import { createPixelPerfectSession, stepPixelPerfectSession } from "./pixelPerfectCore.js";
import { wrapCoordX, wrapCoordY } from "./selectionOps.js";
import { getBrushShapeOffsets } from "./customBrushCore.js";
import {
  applyToolAt,
  pickColorAt,
  plotWithMirror,
  plotBrushWithMirror,
  plotBrushPathWithMirror,
  isActiveCustomBrushDrawing,
  traceBresenhamPoints,
  removeConnectedColor,
  replaceColorInActiveLayer,
  replaceColorWithTransparent,
  restoreActiveLayerFromSnapshot,
  applyJumbleAt,
  applyBlurAt,
  applyNoiseAt,
  applySprayAt,
  isInsideSelection,
} from "./tools.js";
import {
  drawBresenhamLine,
  drawStyledLine,
  drawBezierCurve,
  drawPixelRect,
  drawMidpointCircle,
  drawMidpointEllipse,
  drawPixelTriangle,
} from "./shapes.js";
import { translateFromSnapshot, computeSnappedDelta } from "./transforms.js";
import { getShadingLut } from "../core/color.js";
import {
  createShadingStrokeSession,
  beginShadingStroke,
  getDirectionalBrushDelta,
  applyShadingCellsCore,
} from "./shadingCore.js";
import { setStatus, restorePreviousToolAfterEyedropper } from "../ui/index.js";
import { highlightCurrentSwatch } from "../workspace/paletteManager.js";
import {
  shouldFillShape,
  getFixedCircleRadius,
  cancelSelectionIfOutside,
  resolveStrokeColor,
  resolveShapeBox,
  getActiveStampPad,
  createShapeStrategy,
  isPixelPerfectEnabled,
  filterPixelPerfectPoints,
} from "./strategyHelpers.js";
import {
  selectStrategy,
  ellipseSelectStrategy,
  triangleSelectStrategy,
  lassoStrategy,
  magicSelectStrategy,
} from "./selectionStrategies.js";
import { createPolygonStrategy, createContourStrategy } from "./polygonStrategies.js";

const strokeStrategy = (() => {
  let ppSession = null;
  let lastPt = null;

  const paintPpPointSym = (px, py, colorIdx, gw, gh) => {
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    const wx = wrapCoordX(px, gw);
    const wy = wrapCoordY(py, gh);
    forEachSymmetryPoint(wx, wy, gw, gh, (rawX, rawY) => {
      const cx = tileX ? wrapCoordX(rawX, gw) : rawX;
      const cy = tileY ? wrapCoordY(rawY, gh) : rawY;
      if (cx < 0 || cx >= gw || cy < 0 || cy >= gh) return;
      if (!isInsideSelection(cx, cy) || state.grid[cy]?.[cx] === undefined) return;
      const flat = cy * gw + cx;
      if (!ppSession.savedColors.has(flat)) {
        ppSession.savedColors.set(flat, state.grid[cy][cx]);
      }
      ppSession.paintedCounts.set(flat, (ppSession.paintedCounts.get(flat) || 0) + 1);
      state.grid[cy][cx] = colorIdx;
      markActiveLayerDirtyPixel(cx, cy);
    });
  };

  const unpaintPpPointSym = (px, py, gw, gh) => {
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    const wx = wrapCoordX(px, gw);
    const wy = wrapCoordY(py, gh);
    forEachSymmetryPoint(wx, wy, gw, gh, (rawX, rawY) => {
      const cx = tileX ? wrapCoordX(rawX, gw) : rawX;
      const cy = tileY ? wrapCoordY(rawY, gh) : rawY;
      if (cx < 0 || cx >= gw || cy < 0 || cy >= gh) return;
      if (!isInsideSelection(cx, cy) || state.grid[cy]?.[cx] === undefined) return;
      const flat = cy * gw + cx;
      const nextCount = (ppSession.paintedCounts.get(flat) || 0) - 1;
      if (nextCount <= 0) {
        ppSession.paintedCounts.delete(flat);
        if (ppSession.savedColors.has(flat)) {
          state.grid[cy][cx] = ppSession.savedColors.get(flat);
          markActiveLayerDirtyPixel(cx, cy);
        }
      } else {
        ppSession.paintedCounts.set(flat, nextCount);
      }
    });
  };

  return {
    onDown({ x, y, button, event }) {
      if (button !== 0 && button !== 2) return;
      cancelSelectionIfOutside(x, y);
      if (state.currentTool === "bucket" && event?.shiftKey) {
        const targetColor = state.grid[y]?.[x];
        const nextColor = resolveStrokeColor(button);
        pushLayerState();
        if (replaceColorInActiveLayer(targetColor, nextColor)) {
          renderAll();
          setStatus({ key: "log.color_layer_replaced" }, false, "pixel");
        }
        return;
      }
      if (state.currentTool !== "bucket") {
        pushLayerState();
      }
      if (
        state.currentTool === "pencil" &&
        button === 0 &&
        isPixelPerfectEnabled() &&
        (state.brushSize || 1) <= 1 &&
        !state.activeCustomBrushId
      ) {
        const { w: gw, h: gh } = getGridDims();
        ppSession = createPixelPerfectSession(x, y);
        lastPt = { x, y };
        paintPpPointSym(x, y, state.currentColorIndex, gw, gh);
        state.isDirtySinceImport = true;
        renderAll();
        return;
      }
      ppSession = null;
      if (state.currentTool === "pencil") {
        const bSize = Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1)));
        const bStart = -Math.floor((bSize - 1) / 2);
        state.patternAnchor = { x: x + bStart, y: y + bStart };
      } else {
        state.patternAnchor = null;
      }
      lastPt = state.currentTool === "bucket" ? null : { x, y };
      applyToolAt(x, y, button === 2);
    },
    onMove({ x, y, button }) {
      if (state.currentTool === "bucket") return;
      if (lastPt && lastPt.x === x && lastPt.y === y) return;
      if (ppSession && button === 0) {
        const { w: gw, h: gh } = getGridDims();
        const col = state.currentColorIndex;
        let changed = false;
        traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (cx, cy) => {
          const step = stepPixelPerfectSession(ppSession, cx, cy);
          if (step.skipped) return;
          if (step.removed) unpaintPpPointSym(step.removed.x, step.removed.y, gw, gh);
          if (step.added) paintPpPointSym(step.added.x, step.added.y, col, gw, gh);
          changed = true;
        });
        lastPt = { x, y };
        if (changed) {
          state.isDirtySinceImport = true;
          renderAll();
        }
        return;
      }
      if (lastPt && (lastPt.x !== x || lastPt.y !== y)) {
        const col = resolveStrokeColor(button);
        if (isActiveCustomBrushDrawing()) {
          const xs = [];
          const ys = [];
          traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
            xs.push(px);
            ys.push(py);
          });
          plotBrushPathWithMirror(xs, ys, xs.length, col, state.brushSize);
        } else {
          traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
            plotBrushWithMirror(px, py, col, state.brushSize);
          });
        }
        lastPt = { x, y };
        state.isDirtySinceImport = true;
        renderAll();
        return;
      }
      applyToolAt(x, y, button === 2);
    },
    onUp() {
      ppSession = null;
      lastPt = null;
      state.patternAnchor = null;
    },
  };
})();

const shadingStrategy = (() => {
  const strokeSession = createShadingStrokeSession(0, 0);
  let lastPt = null;
  let activeLut = null;
  let activeTransforms = null;
  let activeDelta = null;
  let activeGw = 0;
  let activeGh = 0;
  let activeTileX = false;
  let activeTileY = false;

  const prepareStrokeContext = (button) => {
    const { w: gw, h: gh } = getGridDims();
    const size = Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1)));
    const dir = button === 2 ? -1 : 1;
    const tiled = state.tiledMode || "none";
    activeGw = gw;
    activeGh = gh;
    activeTileX = tiled === "x" || tiled === "both";
    activeTileY = tiled === "y" || tiled === "both";
    activeLut = getShadingLut(state.paletteMap, dir);
    activeTransforms = getSymmetryTransforms(gw, gh);
    activeDelta = getDirectionalBrushDelta(size, state.brushShape || "square");
  };

  const applyAt = (cx, cy, dxArr, dyArr) => {
    const { changed, dirtyRects } = applyShadingCellsCore({
      grid: state.grid,
      gw: activeGw,
      gh: activeGh,
      cx,
      cy,
      dxArr,
      dyArr,
      transforms: activeTransforms,
      lut: activeLut,
      selection: state.selection,
      tileX: activeTileX,
      tileY: activeTileY,
      session: strokeSession,
    });
    for (let i = 0; i < dirtyRects.length; i++) {
      const r = dirtyRects[i];
      markActiveLayerDirtyRect(r[0], r[1], r[2], r[3]);
    }
    if (changed) state.isDirtySinceImport = true;
    return changed;
  };

  return {
    onDown({ x, y, button }) {
      if (button !== 0 && button !== 2) return;
      prepareStrokeContext(button);
      beginShadingStroke(strokeSession, activeGw, activeGh);
      lastPt = { x, y };
      pushLayerState();
      if (applyAt(x, y, activeDelta.fullDx, activeDelta.fullDy)) renderAll();
    },
    onMove({ x, y, button }) {
      if (!lastPt || !activeLut || !activeDelta) {
        prepareStrokeContext(button);
        beginShadingStroke(strokeSession, activeGw, activeGh);
        lastPt = { x, y };
        if (applyAt(x, y, activeDelta.fullDx, activeDelta.fullDy)) renderAll();
        return;
      }
      let changed = false;
      let prevX = lastPt.x;
      let prevY = lastPt.y;
      traceBresenhamPoints(prevX, prevY, x, y, (px, py) => {
        const sx = px - prevX;
        const sy = py - prevY;
        if (sx === 0 && sy === 0) return;
        const stepDelta =
          sx >= -1 && sx <= 1 && sy >= -1 && sy <= 1
            ? activeDelta.steps[(sx + 1) * 3 + (sy + 1)]
            : { dx: activeDelta.fullDx, dy: activeDelta.fullDy };
        if (applyAt(px, py, stepDelta.dx, stepDelta.dy)) changed = true;
        prevX = px;
        prevY = py;
      });
      lastPt = { x, y };
      if (changed) renderAll();
    },
    onUp() {
      commitLayerHistoryDelta();
      lastPt = null;
      activeLut = null;
      activeTransforms = null;
      activeDelta = null;
    },
  };
})();

const circleStrategy = (() => {
  let start = null;
  let session = null;
  let lastKey = "";
  let lastStatusPayload = null;

  const backupBox = (x0, y0, x1, y1, filled) => {
    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    const pad = filled ? 2 : getActiveStampPad(state.brushSize);
    backupSymmetryBox(
      session,
      state.grid,
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.max(x0, x1),
      Math.max(y0, y1),
      pad,
      getSymmetryTransforms(w, h),
      tileX,
      tileY,
    );
  };

  return {
    onDown({ x, y, button, event }) {
      if (button !== 0 && button !== 2) return;
      pushLayerState();
      const { w, h } = getGridDims();
      start = { x, y };
      session = createTileSnapshotSession(w, h);
      const col = resolveStrokeColor(button);
      const filled = shouldFillShape(event);
      const fixedR = getFixedCircleRadius();
      const style = state.lineStyle || "solid";
      if (fixedR > 0) {
        lastKey = `F,${x},${y},${fixedR},${col},${filled ? 1 : 0}`;
        backupBox(x - fixedR, y - fixedR, x + fixedR, y + fixedR, filled);
        drawMidpointCircle(x, y, fixedR, col, filled, state.brushSize, style);
        lastStatusPayload = { key: "log.circle_radius", params: { r: fixedR } };
      } else {
        lastKey = `E,${x},${y},${x},${y},${col},${filled ? 1 : 0}`;
        backupBox(x, y, x, y, filled);
        drawMidpointEllipse(x, y, x, y, col, filled, state.brushSize, style);
        lastStatusPayload = { key: "log.circle_radius", params: { r: 0 } };
      }
      renderAll();
    },
    onMove({ x, y, button, event }) {
      if (!start || !session) return;
      const col = resolveStrokeColor(button);
      const filled = shouldFillShape(event);
      const fixedR = getFixedCircleRadius();
      const style = state.lineStyle || "solid";

      if (fixedR > 0) {
        const key = `F,${x},${y},${fixedR},${col},${filled ? 1 : 0}`;
        if (key === lastKey) return;
        lastKey = key;
        restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
        backupBox(x - fixedR, y - fixedR, x + fixedR, y + fixedR, filled);
        drawMidpointCircle(x, y, fixedR, col, filled, state.brushSize, style);
        lastStatusPayload = { key: "log.circle_center_fixed", params: { x, y, r: fixedR } };
      } else {
        const box = resolveShapeBox(start, x, y, event);
        const key = `E,${box.x0},${box.y0},${box.x1},${box.y1},${col},${filled ? 1 : 0}`;
        if (key === lastKey) return;
        lastKey = key;
        restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
        backupBox(box.x0, box.y0, box.x1, box.y1, filled);
        drawMidpointEllipse(box.x0, box.y0, box.x1, box.y1, col, filled, state.brushSize, style);
        const rx = Math.round(Math.abs(box.x1 - box.x0) / 2);
        lastStatusPayload = { key: "log.circle_radius", params: { r: rx } };
      }
      renderAll();
    },
    onUp() {
      if (session) {
        if (lastStatusPayload) setStatus(lastStatusPayload, false, "pixel");
        commitLayerHistoryDelta();
        resetTileSnapshotSession(session);
      }
      start = null;
      session = null;
      lastKey = "";
      lastStatusPayload = null;
    },
  };
})();

const moveStrategy = (() => {
  let start = null;
  let baseGrid = null;
  let baseOutOfBounds = [];
  let baseSelection = null;

  return {
    onDown({ x, y, button }) {
      if (button !== 0) return;
      pushLayerState();
      start = { x, y };
      baseGrid = cloneGrid(state.grid);
      const activeLayer = state.layers?.[state.activeLayerIndex];
      baseOutOfBounds = activeLayer?.outOfBounds
        ? activeLayer.outOfBounds.map((p) => [...p])
        : [];
      baseSelection = state.selection ? { ...state.selection } : null;
      state.snapGuides = null;
    },
    onMove({ x, y, event }) {
      if (!start || !baseGrid) return;
      const { dx, dy, guides } = computeSnappedDelta(
        baseGrid,
        baseSelection,
        x - start.x,
        y - start.y,
        {
          lockAxis: Boolean(event?.shiftKey),
          snapToGuides: Boolean(event?.ctrlKey),
          baseOutOfBounds,
        },
      );
      state.snapGuides = guides;
      translateFromSnapshot(baseGrid, baseSelection, dx, dy, baseOutOfBounds);
      renderAll();
    },
    onUp() {
      start = null;
      baseGrid = null;
      baseOutOfBounds = [];
      baseSelection = null;
      if (state.snapGuides) {
        state.snapGuides = null;
        renderAll();
      }
    },
  };
})();

// --- SELECCIÓN (RECTÁNGULO, ELIPSE/CÍRCULO, LAZO RAY-CASTING Y VARITA) ---

const eyedropperStrategy = {
  onDown({ x, y, button }) {
    if (button !== 0 && button !== 2) return;
    pickColorAt(x, y, highlightCurrentSwatch, button === 2);
    const isTouchOrMobile =
      state.lastPointerType === "touch" ||
      state.lastPointerType === "pen" ||
      (typeof window !== "undefined" && window.innerWidth <= 860);
    if (button === 0 && isTouchOrMobile) {
      restorePreviousToolAfterEyedropper();
    }
  },
  onMove() {},
  onUp() {},
};

const backgroundEraserStrategy = {
  onDown({ x, y, button }) {
    if (button === 0) {
      pushLayerState();
      if (removeConnectedColor(x, y)) {
        commitLayerHistoryDelta();
        renderAll();
        setStatus({ key: "log.bg_connected_removed" }, false, "pixel");
      }
    } else if (button === 2) {
      pushLayerState();
      const targetColor = state.grid[y]?.[x];
      if (replaceColorWithTransparent(targetColor)) {
        commitLayerHistoryDelta();
        renderAll();
        setStatus({ key: "log.color_layer_removed" }, false, "pixel");
      }
    }
  },
  onMove() {},
  onUp() {},
};

// --- LÍNEA RECTA Y CURVA DE CASTELJAU (1-3 PUNTOS) ---
function snapLineEndpoint(x0, y0, x1, y1, snap45) {
  if (!snap45) return { x: x1, y: y1 };
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return { x: x1, y: y1 };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: x0 + Math.round(Math.cos(angle) * dist),
    y: y0 + Math.round(Math.sin(angle) * dist),
  };
}

const lineStrategy = (() => {
  let phase = "idle"; // "idle" | "straight" | "pickEnd" | "bend"
  let start = null;
  let end = null;
  let controlPoints = [];
  let session = null;
  let strokeColor = 1;
  let lastMoveKey = "";

  const reset = () => {
    phase = "idle";
    start = null;
    end = null;
    controlPoints = [];
    if (session) resetTileSnapshotSession(session);
    session = null;
    lastMoveKey = "";
    state.patternAnchor = null;
  };

  const getMaxPoints = () => Math.max(1, Math.min(3, Number(state.curveControlPoints) || 1));

  const backupPointsHull = (pts) => {
    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = getActiveStampPad(state.brushSize);
    backupSymmetryBox(session, state.grid, minX, minY, maxX, maxY, pad, getSymmetryTransforms(w, h), tileX, tileY);
  };

  const renderCurve = (hoverPt = null) => {
    if (!session || !start || !end) return;
    restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
    const pts = hoverPt ? [...controlPoints, hoverPt] : controlPoints;
    const hullPts =
      pts.length === 1
        ? [
            start,
            end,
            {
              x: 2 * pts[0].x - 0.5 * (start.x + end.x),
              y: 2 * pts[0].y - 0.5 * (start.y + end.y),
            },
          ]
        : [start, end, ...pts];
    backupPointsHull(hullPts);
    drawBezierCurve(
      start.x,
      start.y,
      pts,
      end.x,
      end.y,
      strokeColor,
      state.brushSize,
      state.lineStyle || "solid",
    );
    renderAll();
  };

  return {
    isBending() {
      return phase === "pickEnd" || phase === "bend";
    },
    commitBend() {
      if (phase !== "pickEnd" && phase !== "bend") return false;
      if (phase === "bend" && controlPoints.length > 0) {
        renderCurve(null);
      }
      commitLayerHistoryDelta();
      reset();
      renderAll();
      setStatus({ key: "log.curve_applied" }, false, "pixel");
      return true;
    },
    cancelBend() {
      if ((phase !== "pickEnd" && phase !== "bend") || !session) return false;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      if (state.undoStack.length > 0) state.undoStack.pop();
      reset();
      renderAll();
      setStatus({ key: "log.curve_cancelled" });
      return true;
    },
    onDown({ x, y, button, event }) {
      if (phase === "pickEnd") {
        if (button === 2) {
          this.cancelBend();
          return;
        }
        if (button !== 0 || !session || !start) return;
        const pt = snapLineEndpoint(start.x, start.y, x, y, Boolean(event?.shiftKey));
        if (pt.x === start.x && pt.y === start.y) return;
        end = pt;
        controlPoints = [];
        phase = "bend";
        lastMoveKey = "";
        renderCurve({ x, y });
        setStatus({ key: "log.curve_bend_start", params: { max: getMaxPoints() } });
        return;
      }

      if (phase === "bend") {
        if (button === 2) {
          this.cancelBend();
          return;
        }
        if (button !== 0 || !session || !start || !end) return;
        controlPoints.push({ x, y });
        const maxPts = getMaxPoints();
        if (controlPoints.length >= maxPts) {
          renderCurve(null);
          commitLayerHistoryDelta();
          reset();
          setStatus({ key: "log.curve_applied" }, false, "pixel");
          return;
        }
        lastMoveKey = "";
        renderCurve({ x, y });
        setStatus(
          { key: "log.curve_bend_next", params: { idx: controlPoints.length + 1, max: maxPts } },
        );
        return;
      }

      if (button !== 0 && button !== 2) return;
      pushLayerState();
      strokeColor = resolveStrokeColor(button);
      const bSize = Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1)));
      const bStart = -Math.floor((bSize - 1) / 2);
      state.patternAnchor = { x: x + bStart, y: y + bStart };
      start = { x, y };
      end = { x, y };
      controlPoints = [];
      const { w, h } = getGridDims();
      session = createTileSnapshotSession(w, h);
      lastMoveKey = "";
      phase = state.lineMode === "curve" ? "pickEnd" : "straight";
      backupPointsHull([start]);
      drawStyledLine(x, y, x, y, strokeColor, state.brushSize, state.lineStyle || "solid");
      renderAll();
      if (phase === "pickEnd") {
        setStatus({ key: "log.curve_pick_end" });
      }
    },
    onMove({ x, y, event }) {
      if (!session || !start) return;
      if (phase === "bend" && end) {
        const key = `B,${x},${y}`;
        if (key === lastMoveKey) return;
        lastMoveKey = key;
        renderCurve({ x, y });
        return;
      }

      if (phase !== "straight" && phase !== "pickEnd") return;
      const pt = snapLineEndpoint(start.x, start.y, x, y, Boolean(event?.shiftKey));
      end = pt;
      const sx = phase === "straight" && event?.altKey ? 2 * start.x - pt.x : start.x;
      const sy = phase === "straight" && event?.altKey ? 2 * start.y - pt.y : start.y;
      const key = `S,${sx},${sy},${pt.x},${pt.y}`;
      if (key === lastMoveKey) return;
      lastMoveKey = key;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      backupPointsHull([{ x: sx, y: sy }, pt]);
      drawStyledLine(
        sx,
        sy,
        pt.x,
        pt.y,
        strokeColor,
        state.brushSize,
        state.lineStyle || "solid",
      );
      renderAll();
    },
    onUp({ x, y, event }) {
      if (phase === "pickEnd" && start) {
        const pt = snapLineEndpoint(start.x, start.y, x, y, Boolean(event?.shiftKey));
        // Si arrastró desde A hasta B (>= 2px), pasa directo a curvar; si fue clic en A, espera el 2° clic en B
        if (Math.hypot(pt.x - start.x, pt.y - start.y) >= 2) {
          end = pt;
          controlPoints = [];
          phase = "bend";
          lastMoveKey = "";
          setStatus({ key: "log.curve_bend_start", params: { max: getMaxPoints() } });
        }
        return;
      }
      if (phase === "bend") return;
      if (session) commitLayerHistoryDelta();
      reset();
    },
  };
})();

const filterBrushStrategy = (() => {
  let lastPt = null;
  let lastStampPt = null;
  const applyAt = (x, y) => {
    const { w: gw, h: gh } = getGridDims();
    const tool = state.currentTool;
    const size = state.brushSize;
    forEachSymmetryPoint(x, y, gw, gh, (sx, sy) => {
      if (tool === "jumble") {
        applyJumbleAt(sx, sy, size);
      } else if (tool === "noise") {
        applyNoiseAt(sx, sy, size);
      } else {
        applyBlurAt(sx, sy, size);
      }
    });
  };
  return {
    onDown({ x, y, button }) {
      if (button !== 0) return;
      pushLayerState();
      lastPt = { x, y };
      lastStampPt = { x, y };
      applyAt(x, y);
      renderAll();
    },
    onMove({ x, y }) {
      if (!lastPt) return;
      const size = Math.max(1, Math.round(Number(state.brushSize) || 1));
      const spacing = size >= 4 ? Math.max(1, Math.floor(size * 0.25)) : 1;
      const spacingSq = spacing * spacing;
      let applied = false;
      traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
        if (spacing <= 1) {
          applyAt(px, py);
          lastStampPt = { x: px, y: py };
          applied = true;
          return;
        }
        const dx = px - lastStampPt.x;
        const dy = py - lastStampPt.y;
        if (dx * dx + dy * dy >= spacingSq) {
          applyAt(px, py);
          lastStampPt = { x: px, y: py };
          applied = true;
        }
      });
      lastPt = { x, y };
      if (applied) renderAll();
    },
    onUp() {
      if (lastPt) commitLayerHistoryDelta();
      lastPt = null;
      lastStampPt = null;
    },
  };
})();

const sprayStrategy = (() => {
  let activeButton = 0;
  const getDensity = () =>
    Math.max(0.1, Math.min(1, Number(state.sprayDensity ?? 0.3)));
  return {
    onDown({ x, y, button }) {
      if (button !== 0 && button !== 2) return;
      pushLayerState();
      activeButton = button;
      const col = resolveStrokeColor(button);
      applySprayAt(x, y, col, Math.max(3, state.brushSize), getDensity());
      renderAll();
    },
    onMove({ x, y }) {
      const col = resolveStrokeColor(activeButton);
      applySprayAt(x, y, col, Math.max(3, state.brushSize), getDensity());
      renderAll();
    },
    onUp() {},
  };
})();

const polygonStrategy = createPolygonStrategy();
const contourStrategy = createContourStrategy();

const zoomStrategy = {
  onDown({ button, event }) {
    if (button !== 0 && button !== 2) return;
    const prevZoom = state.zoom || 1;
    const step = prevZoom >= 4 ? 1 : prevZoom >= 2 ? 0.5 : 0.25;
    const nextZoom = button === 2 ? prevZoom - step : prevZoom + step;
    zoomAtClientPoint(nextZoom, event?.clientX ?? null, event?.clientY ?? null);
  },
  onMove() {},
  onUp() {},
};

// --- TABLA DE DESPACHO STRATEGY ---
export const TOOL_STRATEGIES = {
  pencil: strokeStrategy,
  eraser: strokeStrategy,
  bucket: strokeStrategy,
  spray: sprayStrategy,
  blur: filterBrushStrategy,
  jumble: filterBrushStrategy,
  noise: filterBrushStrategy,
  line: lineStrategy,
  rect: createShapeStrategy(
    ({ start, x, y }, col, filled) =>
      drawPixelRect(start.x, start.y, x, y, col, filled, state.brushSize, state.lineStyle || "solid"),
    { hollowPerimeterBackup: true },
  ),
  circle: circleStrategy,
  triangle: createShapeStrategy(({ start, x, y }, col, filled) =>
    drawPixelTriangle(start.x, start.y, x, y, col, filled, state.brushSize, state.lineStyle || "solid"),
  ),
  polygon: polygonStrategy,
  contour: contourStrategy,
  move: moveStrategy,
  shading: shadingStrategy,
  select: selectStrategy,
  ellipseSelect: ellipseSelectStrategy,
  triangleSelect: triangleSelectStrategy,
  lasso: lassoStrategy,
  magicSelect: magicSelectStrategy,
  eyedropper: eyedropperStrategy,
  backgroundEraser: backgroundEraserStrategy,
  zoom: zoomStrategy,
};

