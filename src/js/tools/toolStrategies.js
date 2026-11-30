/**
 * toolStrategies.js: Patrón Strategy ({ onDown, onMove, onUp }) para las herramientas del lienzo.
 */

import { state, pushLayerState, cloneGrid, getGridDims, isSymmetryActive, getSymmetryPoints, forEachSymmetryPoint } from "../core/state.js";
import { renderAll, zoomAtClientPoint, markActiveLayerDirtyPixel, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import { createPixelPerfectSession, stepPixelPerfectSession } from "./pixelPerfectCore.js";
import { wrapCoordX, wrapCoordY } from "./selectionOps.js";
import { getBrushShapeOffsets } from "./customBrushCore.js";
import {
  applyToolAt,
  pickColorAt,
  plotWithMirror,
  plotBrushWithMirror,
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
import { findShadedColorIndex } from "../core/color.js";
import { setStatus, restorePreviousToolAfterEyedropper } from "../ui/index.js";
import { highlightCurrentSwatch } from "../workspace/paletteManager.js";
import {
  shouldFillShape,
  getFixedCircleRadius,
  cancelSelectionIfOutside,
  resolveStrokeColor,
  resolveShapeBox,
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
        traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
          plotBrushWithMirror(px, py, col, state.brushSize);
        });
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
  let visited = new Set();
  let lastPt = null;

  const shadeCell = (px, py, dir, gw, gh) => {
    if (px < 0 || px >= gw || py < 0 || py >= gh) return false;
    if (!isInsideSelection(px, py)) return false;
    const key = `${px},${py}`;
    if (visited.has(key)) return false;
    visited.add(key);

    const curIdx = state.grid[py]?.[px];
    if (!curIdx || curIdx === 0) return false;
    const nextIdx = findShadedColorIndex(curIdx, state.paletteMap, dir);
    if (nextIdx !== curIdx) {
      state.grid[py][px] = nextIdx;
      markActiveLayerDirtyPixel(px, py);
      return true;
    }
    return false;
  };

  const shadeStampAt = (cx, cy, button) => {
    const { w: gw, h: gh } = getGridDims();
    const size = Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1)));
    const offsets = getBrushShapeOffsets(size, state.brushShape || "square");
    const dir = button === 2 ? -1 : 1;
    const sym = isSymmetryActive();
    let changed = false;

    for (let i = 0; i < offsets.length; i++) {
      const [dx, dy] = offsets[i];
      const bx = cx + dx;
      const by = cy + dy;
      const pts = sym ? getSymmetryPoints(bx, by, gw, gh) : [[bx, by]];
      for (const [sx, sy] of pts) {
        if (shadeCell(sx, sy, dir, gw, gh)) changed = true;
      }
    }
    if (changed) state.isDirtySinceImport = true;
    return changed;
  };

  return {
    onDown({ x, y, button }) {
      if (button !== 0 && button !== 2) return;
      visited = new Set();
      lastPt = { x, y };
      pushLayerState();
      if (shadeStampAt(x, y, button)) renderAll();
    },
    onMove({ x, y, button }) {
      if (!lastPt) {
        if (shadeStampAt(x, y, button)) renderAll();
        return;
      }
      let changed = false;
      traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
        if (shadeStampAt(px, py, button)) changed = true;
      });
      lastPt = { x, y };
      if (changed) renderAll();
    },
    onUp() {
      visited.clear();
      lastPt = null;
    },
  };
})();

const circleStrategy = (() => {
  let start = null;
  let baseGrid = null;

  return {
    onDown({ x, y, button, event }) {
      if (button !== 0 && button !== 2) return;
      pushLayerState();
      start = { x, y };
      baseGrid = cloneGrid(state.grid);
      const col = resolveStrokeColor(button);
      const fixedR = getFixedCircleRadius();
      if (fixedR > 0) {
        drawMidpointCircle(x, y, fixedR, col, shouldFillShape(event), state.brushSize, state.lineStyle || "solid");
        setStatus({ key: "log.circle_radius", params: { r: fixedR } }, false, "pixel");
      } else {
        drawMidpointEllipse(x, y, x, y, col, shouldFillShape(event), state.brushSize, state.lineStyle || "solid");
        setStatus({ key: "log.circle_radius", params: { r: 0 } }, false, "pixel");
      }
      renderAll();
    },
    onMove({ x, y, button, event }) {
      if (!start || !baseGrid) return;
      restoreActiveLayerFromSnapshot(baseGrid);
      const col = resolveStrokeColor(button);
      const filled = shouldFillShape(event);
      const fixedR = getFixedCircleRadius();
      const style = state.lineStyle || "solid";

      if (fixedR > 0) {
        drawMidpointCircle(x, y, fixedR, col, filled, state.brushSize, style);
        setStatus({ key: "log.circle_center_fixed", params: { x, y, r: fixedR } }, false, "pixel");
      } else {
        const box = resolveShapeBox(start, x, y, event);
        drawMidpointEllipse(box.x0, box.y0, box.x1, box.y1, col, filled, state.brushSize, style);
        const rx = Math.round(Math.abs(box.x1 - box.x0) / 2);
        setStatus({ key: "log.circle_radius", params: { r: rx } }, false, "pixel");
      }
      renderAll();
    },
    onUp() {
      start = null;
      baseGrid = null;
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
        renderAll();
        setStatus({ key: "log.bg_connected_removed" }, false, "pixel");
      }
    } else if (button === 2) {
      pushLayerState();
      const targetColor = state.grid[y]?.[x];
      if (replaceColorWithTransparent(targetColor)) {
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
  let baseGrid = null;
  let strokeColor = 1;

  const reset = () => {
    phase = "idle";
    start = null;
    end = null;
    controlPoints = [];
    baseGrid = null;
    state.patternAnchor = null;
  };

  const getMaxPoints = () => Math.max(1, Math.min(3, Number(state.curveControlPoints) || 1));

  const renderCurve = (hoverPt = null) => {
    if (!baseGrid || !start || !end) return;
    restoreActiveLayerFromSnapshot(baseGrid);
    const pts = hoverPt ? [...controlPoints, hoverPt] : controlPoints;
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
      reset();
      renderAll();
      setStatus({ key: "log.curve_applied" }, false, "pixel");
      return true;
    },
    cancelBend() {
      if ((phase !== "pickEnd" && phase !== "bend") || !baseGrid) return false;
      restoreActiveLayerFromSnapshot(baseGrid);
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
        if (button !== 0 || !baseGrid || !start) return;
        const pt = snapLineEndpoint(start.x, start.y, x, y, Boolean(event?.shiftKey));
        if (pt.x === start.x && pt.y === start.y) return;
        end = pt;
        controlPoints = [];
        phase = "bend";
        renderCurve({ x, y });
        setStatus({ key: "log.curve_bend_start", params: { max: getMaxPoints() } });
        return;
      }

      if (phase === "bend") {
        if (button === 2) {
          this.cancelBend();
          return;
        }
        if (button !== 0 || !baseGrid || !start || !end) return;
        controlPoints.push({ x, y });
        const maxPts = getMaxPoints();
        if (controlPoints.length >= maxPts) {
          renderCurve(null);
          reset();
          setStatus({ key: "log.curve_applied" }, false, "pixel");
          return;
        }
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
      baseGrid = cloneGrid(state.grid);
      phase = state.lineMode === "curve" ? "pickEnd" : "straight";
      drawStyledLine(x, y, x, y, strokeColor, state.brushSize, state.lineStyle || "solid");
      renderAll();
      if (phase === "pickEnd") {
        setStatus({ key: "log.curve_pick_end" });
      }
    },
    onMove({ x, y, event }) {
      if (!baseGrid || !start) return;
      if (phase === "bend" && end) {
        renderCurve({ x, y });
        return;
      }

      if (phase !== "straight" && phase !== "pickEnd") return;
      const pt = snapLineEndpoint(start.x, start.y, x, y, Boolean(event?.shiftKey));
      end = pt;
      const sx = phase === "straight" && event?.altKey ? 2 * start.x - pt.x : start.x;
      const sy = phase === "straight" && event?.altKey ? 2 * start.y - pt.y : start.y;
      restoreActiveLayerFromSnapshot(baseGrid);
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
          setStatus({ key: "log.curve_bend_start", params: { max: getMaxPoints() } });
        }
        return;
      }
      if (phase === "bend") return;
      reset();
    },
  };
})();

const filterBrushStrategy = (() => {
  let lastPt = null;
  const applyAt = (x, y) => {
    const { w: gw, h: gh } = getGridDims();
    const bSize = Math.max(2, Math.min(256, Math.round(Number(state.brushSize) || 2)));
    const half = Math.ceil(bSize / 2) + 1;
    const pts = isSymmetryActive() ? getSymmetryPoints(x, y, gw, gh) : [[x, y]];
    for (const [sx, sy] of pts) {
      markActiveLayerDirtyRect(sx - half, sy - half, sx + half, sy + half);
      if (state.currentTool === "jumble") {
        applyJumbleAt(sx, sy, state.brushSize);
      } else if (state.currentTool === "noise") {
        applyNoiseAt(sx, sy, state.brushSize);
      } else {
        applyBlurAt(sx, sy, state.brushSize);
      }
    }
  };
  return {
    onDown({ x, y, button }) {
      if (button !== 0) return;
      pushLayerState();
      lastPt = { x, y };
      applyAt(x, y);
      renderAll();
    },
    onMove({ x, y }) {
      if (!lastPt) return;
      traceBresenhamPoints(lastPt.x, lastPt.y, x, y, (px, py) => {
        applyAt(px, py);
      });
      lastPt = { x, y };
      renderAll();
    },
    onUp() {
      lastPt = null;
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
  rect: createShapeStrategy(({ start, x, y }, col, filled) =>
    drawPixelRect(start.x, start.y, x, y, col, filled, state.brushSize, state.lineStyle || "solid"),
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

