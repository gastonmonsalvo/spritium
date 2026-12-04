// @ts-check
/**
 * polygonStrategies.js: Estrategias de herramienta para Polígono (vértice a vértice)
 * y Contorno (lazo de relleno a mano alzada), sin acceso al DOM.
 */

import {
  state,
  pushLayerState,
  commitLayerHistoryDelta,
  getGridDims,
  getSymmetryTransforms,
  subscribe,
} from "../core/state.js";
import { renderAll, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import {
  plotBrushWithMirror,
  plotBrushPathWithMirror,
  isActiveCustomBrushDrawing,
  traceBresenhamPoints,
} from "./tools.js";
import { drawPixelPolygon } from "./shapes.js";
import { isPointNearVertex, snapPolygonAngle45 } from "./polygonGeometry.js";
import { setStatus } from "../ui/index.js";
import { cancelSelectionIfOutside, resolveStrokeColor, getActiveStampPad } from "./strategyHelpers.js";
import {
  createTileSnapshotSession,
  backupSymmetryBox,
  restoreSessionDirty,
  resetTileSnapshotSession,
} from "./previewPatchCore.js";

const DOUBLE_CLICK_MS = 400;

function shouldFillPolygons() {
  return state.fillPolygons !== false;
}

function backupVerticesBox(session, verts, pad) {
  if (!session || !verts || verts.length === 0) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i];
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  const { w, h } = getGridDims();
  const tiled = state.tiledMode || "none";
  const tileX = tiled === "x" || tiled === "both";
  const tileY = tiled === "y" || tiled === "both";
  backupSymmetryBox(session, state.grid, minX, minY, maxX, maxY, pad, getSymmetryTransforms(w, h), tileX, tileY);
}

/**
 * Construye la estrategia multi-vértice para la herramienta Polígono (`polygon`).
 */
export function createPolygonStrategy() {
  let phase = "idle"; // "idle" | "drawing"
  let vertices = [];
  let session = null;
  let strokeColor = 1;
  let hoverPt = null;
  let lastClickAt = 0;
  let lastClickPt = null;
  let lastMoveKey = "";

  const reset = () => {
    phase = "idle";
    vertices = [];
    if (session) resetTileSnapshotSession(session);
    session = null;
    hoverPt = null;
    lastClickAt = 0;
    lastClickPt = null;
    lastMoveKey = "";
    state.polygonPreview = null;
  };

  const renderPreview = (targetPt = null, snapClose = false) => {
    if (!session || vertices.length === 0) return;
    restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
    const previewVerts =
      targetPt && !snapClose ? [...vertices, targetPt] : vertices;
    const pad = getActiveStampPad(state.brushSize);
    backupVerticesBox(session, previewVerts, pad);
    drawPixelPolygon(
      previewVerts,
      strokeColor,
      shouldFillPolygons(),
      state.brushSize,
      state.lineStyle || "solid",
    );
    state.polygonPreview = {
      vertices: vertices.map((v) => ({ x: v.x, y: v.y })),
      hoverPt: targetPt ? { x: targetPt.x, y: targetPt.y } : null,
      snapClose,
      isContour: false,
    };
    renderAll();
  };

  const resolveSnappedTarget = (x, y, event) => {
    if (event?.shiftKey && vertices.length > 0) {
      const prev = vertices[vertices.length - 1];
      return snapPolygonAngle45(prev.x, prev.y, x, y);
    }
    return { x: Math.round(x), y: Math.round(y) };
  };

  const isSnapCloseTarget = (pt) =>
    vertices.length >= 3 && isPointNearVertex(pt.x, pt.y, vertices[0].x, vertices[0].y, 1);

  const strategy = {
    hasPendingSession() {
      return phase === "drawing";
    },
    refreshPreview() {
      if (phase !== "drawing" || !session) return false;
      lastMoveKey = "";
      renderPreview(hoverPt, hoverPt ? isSnapCloseTarget(hoverPt) : false);
      return true;
    },
    commitPolygon() {
      if (phase !== "drawing" || !session || vertices.length === 0) return false;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      backupVerticesBox(session, vertices, getActiveStampPad(state.brushSize));
      drawPixelPolygon(
        vertices,
        strokeColor,
        shouldFillPolygons(),
        state.brushSize,
        state.lineStyle || "solid",
      );
      commitLayerHistoryDelta();
      reset();
      renderAll();
      setStatus({ key: "log.polygon_applied" }, false, "pixel");
      return true;
    },
    undoLastVertex() {
      if (phase !== "drawing" || !session) return false;
      if (vertices.length <= 1) {
        return strategy.cancelPolygon();
      }
      vertices.pop();
      lastMoveKey = "";
      renderPreview(hoverPt, hoverPt ? isSnapCloseTarget(hoverPt) : false);
      setStatus({ key: "log.polygon_vertex", params: { count: vertices.length } });
      return true;
    },
    cancelPolygon() {
      if (phase !== "drawing" || !session) return false;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      if (state.undoStack.length > 0) state.undoStack.pop();
      reset();
      renderAll();
      setStatus({ key: "log.polygon_cancelled" });
      return true;
    },
    onDown({ x, y, button, event }) {
      if (phase === "drawing") {
        if (button === 2) {
          strategy.undoLastVertex();
          return;
        }
        if (button !== 0 || !session) return;

        const pt = resolveSnappedTarget(x, y, event);
        const now = Date.now();
        const isDoubleClickSamePt =
          Boolean(lastClickPt) &&
          lastClickPt.x === pt.x &&
          lastClickPt.y === pt.y &&
          now - lastClickAt < DOUBLE_CLICK_MS;

        if (isSnapCloseTarget(pt) || (vertices.length >= 2 && isDoubleClickSamePt)) {
          strategy.commitPolygon();
          return;
        }

        const last = vertices[vertices.length - 1];
        if (!last || last.x !== pt.x || last.y !== pt.y) {
          vertices.push(pt);
          setStatus({ key: "log.polygon_vertex", params: { count: vertices.length } });
        }
        lastClickAt = now;
        lastClickPt = pt;
        hoverPt = pt;
        lastMoveKey = "";
        renderPreview(pt, isSnapCloseTarget(pt));
        return;
      }

      if (button !== 0 && button !== 2) return;
      cancelSelectionIfOutside(x, y);
      pushLayerState();
      strokeColor = resolveStrokeColor(button);
      const { w, h } = getGridDims();
      session = createTileSnapshotSession(w, h);
      const startPt = { x: Math.round(x), y: Math.round(y) };
      vertices = [startPt];
      hoverPt = startPt;
      lastClickAt = Date.now();
      lastClickPt = startPt;
      lastMoveKey = "";
      phase = "drawing";
      renderPreview(startPt, false);
      setStatus({ key: "log.polygon_started" });
    },
    onMove({ x, y, event }) {
      if (phase !== "drawing" || !session) return;
      const pt = resolveSnappedTarget(x, y, event);
      const snapClose = isSnapCloseTarget(pt);
      const key = `${pt.x},${pt.y},${snapClose ? 1 : 0}`;
      if (key === lastMoveKey) return;
      lastMoveKey = key;
      hoverPt = pt;
      renderPreview(pt, snapClose);
    },
    onUp() {},
  };

  subscribe("tool:cancelPending", () => {
    strategy.cancelPolygon();
  });
  subscribe("polygon:refreshPreview", () => {
    strategy.refreshPreview();
  });

  return strategy;
}

/**
 * Construye la estrategia de trazo libre cerrado con relleno automático (`contour`).
 */
export function createContourStrategy() {
  let points = [];
  let session = null;
  let strokeColor = 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const trackPoint = (px, py) => {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };

  const backupBox = (x0, y0, x1, y1) => {
    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    backupSymmetryBox(
      session,
      state.grid,
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.max(x0, x1),
      Math.max(y0, y1),
      getActiveStampPad(state.brushSize),
      getSymmetryTransforms(w, h),
      tileX,
      tileY,
    );
  };

  const appendSegment = (tx, ty) => {
    const last = points[points.length - 1];
    if (!last) {
      points.push({ x: tx, y: ty });
      trackPoint(tx, ty);
      backupBox(tx, ty, tx, ty);
      plotBrushWithMirror(tx, ty, strokeColor, state.brushSize);
      return true;
    }
    if (last.x === tx && last.y === ty) return false;
    backupBox(last.x, last.y, tx, ty);
    if (isActiveCustomBrushDrawing()) {
      const segX = [];
      const segY = [];
      traceBresenhamPoints(last.x, last.y, tx, ty, (cx, cy) => {
        if (cx !== last.x || cy !== last.y) {
          points.push({ x: cx, y: cy });
          trackPoint(cx, cy);
          segX.push(cx);
          segY.push(cy);
        }
      });
      if (segX.length > 0) {
        plotBrushPathWithMirror(segX, segY, segX.length, strokeColor, state.brushSize);
      }
      return true;
    }
    traceBresenhamPoints(last.x, last.y, tx, ty, (cx, cy) => {
      if (cx !== last.x || cy !== last.y) {
        points.push({ x: cx, y: cy });
        trackPoint(cx, cy);
        plotBrushWithMirror(cx, cy, strokeColor, state.brushSize);
      }
    });
    return true;
  };

  return {
    onDown({ x, y, button }) {
      if (button !== 0 && button !== 2) return;
      cancelSelectionIfOutside(x, y);
      pushLayerState();
      strokeColor = resolveStrokeColor(button);
      const { w, h } = getGridDims();
      session = createTileSnapshotSession(w, h);
      minX = Infinity;
      minY = Infinity;
      maxX = -Infinity;
      maxY = -Infinity;
      const sx = Math.round(x);
      const sy = Math.round(y);
      points = [{ x: sx, y: sy }];
      trackPoint(sx, sy);
      backupBox(sx, sy, sx, sy);
      plotBrushWithMirror(sx, sy, strokeColor, state.brushSize);
      state.polygonPreview = {
        vertices: [{ x: sx, y: sy }],
        hoverPt: { x: sx, y: sy },
        snapClose: false,
        isContour: true,
      };
      renderAll();
    },
    onMove({ x, y }) {
      if (!session || points.length === 0) return;
      if (appendSegment(Math.round(x), Math.round(y))) {
        state.polygonPreview = {
          vertices: [points[0], points[points.length - 1]],
          hoverPt: points[0],
          snapClose: points.length >= 3,
          isContour: true,
        };
        renderAll();
      }
    },
    onUp() {
      state.polygonPreview = null;
      if (session && points.length > 0) {
        const filled = shouldFillPolygons();
        if (!filled && points.length >= 2) {
          const first = points[0];
          const last = points[points.length - 1];
          if (first.x !== last.x || first.y !== last.y) {
            backupBox(last.x, last.y, first.x, first.y);
            const closeX = [];
            const closeY = [];
            traceBresenhamPoints(last.x, last.y, first.x, first.y, (cx, cy) => {
              closeX.push(cx);
              closeY.push(cy);
            });
            plotBrushPathWithMirror(closeX, closeY, closeX.length, strokeColor, state.brushSize);
          }
          state.isDirtySinceImport = true;
        } else {
          restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
          drawPixelPolygon(
            points,
            strokeColor,
            filled,
            state.brushSize,
            "solid",
          );
        }
        commitLayerHistoryDelta();
        setStatus({ key: "log.contour_applied" }, false, "pixel");
      }
      if (session) resetTileSnapshotSession(session);
      points = [];
      session = null;
      renderAll();
    },
  };
}
