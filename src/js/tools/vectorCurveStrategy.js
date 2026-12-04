// @ts-check
/**
 * vectorCurveStrategy.js: Estrategia interactiva de Curva Vectorial Bézier cúbica editable
 * (estilo Pen Tool) con preview O(bbox) vía TileSnapshotSession, auto-commit al cambiar
 * de herramienta y pila local de undo para nodos y manejadores.
 */

import {
  state,
  subscribe,
  pushLayerState,
  commitLayerHistoryDelta,
  getGridDims,
  getSymmetryTransforms,
} from "../core/state.js";
import { renderAll, renderOverlaysOnly, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import {
  createTileSnapshotSession,
  backupSymmetryBox,
  restoreSessionDirty,
  resetTileSnapshotSession,
} from "./previewPatchCore.js";
import { plotBrushPathWithMirror, plotWithMirror } from "./tools.js";
import { forEachPolygonSpan } from "./polygonGeometry.js";
import { resolveStrokeColor, getActiveStampPad } from "./strategyHelpers.js";
import { setStatus } from "../ui/index.js";
import {
  createVectorNode,
  cloneVectorNodes,
  moveVectorAnchor,
  moveVectorHandle,
  toggleVectorNodeMode,
  insertNodeOnSegment,
  removeVectorNode,
  hitTestVectorCurve,
  sampleVectorCurvePoints,
} from "./vectorCurveCore.js";

const MAX_LOCAL_UNDO = 40;

/**
 * Crea la estrategia de sesión para Curva Vectorial Bézier cúbica editable.
 */
export function createVectorCurveStrategy() {
  /** @type {import("./vectorCurveCore.js").VectorNode[]} */
  let nodes = [];
  let closed = false;
  let selectedIndex = -1;
  let hoverTarget = null;
  let session = null;
  let strokeColor = 1;
  /** @type {"none" | "createHandle" | "moveAnchor" | "moveHandle"} */
  let dragMode = "none";
  /** @type {"in" | "out"} */
  let dragHandle = "out";
  let dragMoved = false;
  /** @type {Array<{ nodes: import("./vectorCurveCore.js").VectorNode[], closed: boolean, selectedIndex: number }>} */
  let localUndo = [];

  const pushLocalSnapshot = () => {
    localUndo.push({
      nodes: cloneVectorNodes(nodes),
      closed,
      selectedIndex,
    });
    if (localUndo.length > MAX_LOCAL_UNDO) localUndo.shift();
  };

  const reset = () => {
    nodes = [];
    closed = false;
    selectedIndex = -1;
    hoverTarget = null;
    dragMode = "none";
    dragHandle = "out";
    dragMoved = false;
    localUndo = [];
    if (session) resetTileSnapshotSession(session);
    session = null;
    state.vectorCurvePreview = null;
    state.patternAnchor = null;
  };

  const syncPreviewState = () => {
    state.vectorCurvePreview =
      nodes.length > 0
        ? {
            nodes: cloneVectorNodes(nodes),
            closed,
            selectedIndex,
            hoverTarget,
          }
        : null;
  };

  const renderCurve = () => {
    if (!session) return;
    restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
    if (nodes.length === 0) {
      state.vectorCurvePreview = null;
      renderAll();
      return;
    }

    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    const transforms = getSymmetryTransforms(w, h);
    const sample = sampleVectorCurvePoints(nodes, closed, {
      style: state.lineStyle || "solid",
      thickness: state.brushSize,
    });

    if (sample.count > 0) {
      const pad = getActiveStampPad(state.brushSize);
      backupSymmetryBox(
        session,
        state.grid,
        sample.minX,
        sample.minY,
        sample.maxX,
        sample.maxY,
        pad,
        transforms,
        tileX,
        tileY,
      );

      if (closed && state.fillPolygons && nodes.length >= 3) {
        const fillVerts = [];
        const solidSample =
          (state.lineStyle || "solid") === "solid"
            ? sample
            : sampleVectorCurvePoints(nodes, true, { style: "solid", thickness: 1 });
        for (let i = 0; i < solidSample.count; i++) {
          fillVerts.push({ x: solidSample.xs[i], y: solidSample.ys[i] });
        }
        if (fillVerts.length >= 3) {
          forEachPolygonSpan(fillVerts, (py, x0, x1) => {
            for (let px = x0; px <= x1; px++) {
              plotWithMirror(px, py, strokeColor);
            }
          });
        }
      }

      plotBrushPathWithMirror(sample.xs, sample.ys, sample.count, strokeColor, state.brushSize);
      state.isDirtySinceImport = true;
    }

    syncPreviewState();
    renderAll();
  };

  const api = {
    isActive() {
      return nodes.length > 0 && Boolean(session);
    },
    commit() {
      if (!this.isActive()) return false;
      renderCurve();
      commitLayerHistoryDelta();
      reset();
      renderAll();
      setStatus({ key: "log.curve_applied" }, false, "pixel");
      return true;
    },
    cancel() {
      if (!this.isActive() || !session) return false;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      if (state.undoStack.length > 0) state.undoStack.pop();
      reset();
      renderAll();
      setStatus({ key: "log.curve_cancelled" });
      return true;
    },
    undoStep() {
      if (!this.isActive()) return false;
      if (localUndo.length === 0) {
        return this.cancel();
      }
      const prev = localUndo.pop();
      if (!prev || prev.nodes.length === 0) {
        return this.cancel();
      }
      nodes = prev.nodes;
      closed = prev.closed;
      selectedIndex = prev.selectedIndex;
      dragMode = "none";
      renderCurve();
      return true;
    },
    deleteSelectedNode() {
      if (!this.isActive()) return false;
      const idx = selectedIndex >= 0 && selectedIndex < nodes.length ? selectedIndex : nodes.length - 1;
      if (nodes.length <= 1) {
        return this.cancel();
      }
      pushLocalSnapshot();
      const res = removeVectorNode(nodes, idx, closed);
      nodes = res.nodes;
      closed = res.closed;
      selectedIndex = res.selectedIndex;
      renderCurve();
      return true;
    },
    toggleSelectedNodeMode() {
      if (!this.isActive()) return false;
      const idx = selectedIndex >= 0 && selectedIndex < nodes.length ? selectedIndex : nodes.length - 1;
      pushLocalSnapshot();
      nodes = toggleVectorNodeMode(nodes, idx, closed);
      renderCurve();
      setStatus({ key: "log.curve_mode_toggled" });
      return true;
    },
    toggleClosed() {
      if (!this.isActive() || nodes.length < 3) return false;
      pushLocalSnapshot();
      closed = !closed;
      renderCurve();
      setStatus({ key: closed ? "log.curve_closed" : "log.curve_opened" });
      return true;
    },
    refreshPreview() {
      if (!this.isActive()) return false;
      strokeColor = state.currentColorIndex;
      renderCurve();
      return true;
    },
    onHover({ rawX, rawY, screenCellPx = 8 }) {
      if (!this.isActive() || dragMode !== "none") return null;
      const tol = Math.max(0.55, 8 / Math.max(1, Number(screenCellPx) || 8));
      const hit = hitTestVectorCurve(nodes, closed, rawX, rawY, {
        anchorTol: tol,
        handleTol: tol,
        segmentTol: tol * 0.85,
        selectedIndex,
      });
      const prevKey = hoverTarget
        ? `${hoverTarget.kind}:${hoverTarget.nodeIndex ?? ""}:${hoverTarget.handleType ?? ""}:${hoverTarget.segIndex ?? ""}`
        : "";
      const nextTarget = hit.kind === "none" ? null : hit;
      const nextKey = nextTarget
        ? `${nextTarget.kind}:${nextTarget.nodeIndex ?? ""}:${nextTarget.handleType ?? ""}:${nextTarget.segIndex ?? ""}`
        : "";
      if (prevKey !== nextKey) {
        hoverTarget = nextTarget;
        syncPreviewState();
        renderOverlaysOnly();
      }
      if (hit.kind === "handle" || hit.kind === "anchor") return "grab";
      if (hit.kind === "segment") return "copy";
      return null;
    },
    onDown({ x, y, rawX, rawY, screenCellPx = 8, button, event }) {
      const gx = Number.isFinite(rawX) ? rawX : x + 0.5;
      const gy = Number.isFinite(rawY) ? rawY : y + 0.5;
      const tol = Math.max(0.55, 8 / Math.max(1, Number(screenCellPx) || 8));

      if (button === 2) {
        if (!this.isActive()) return;
        const hit = hitTestVectorCurve(nodes, closed, gx, gy, {
          anchorTol: tol,
          handleTol: tol,
          segmentTol: 0,
          selectedIndex,
        });
        if (hit.kind === "anchor" && hit.nodeIndex !== undefined) {
          selectedIndex = hit.nodeIndex;
          this.deleteSelectedNode();
        } else {
          this.undoStep();
        }
        return;
      }

      if (button !== 0) return;

      if (!this.isActive()) {
        pushLayerState();
        strokeColor = resolveStrokeColor(button);
        const bSize = Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1)));
        const bStart = -Math.floor((bSize - 1) / 2);
        state.patternAnchor = { x: x + bStart, y: y + bStart };
        const { w, h } = getGridDims();
        session = createTileSnapshotSession(w, h);
        nodes = [createVectorNode(x, y, "corner")];
        closed = false;
        selectedIndex = 0;
        localUndo = [];
        dragMode = "createHandle";
        dragHandle = "out";
        dragMoved = false;
        renderCurve();
        setStatus({ key: "log.curve_node_added", params: { count: 1 } });
        return;
      }

      const hit = hitTestVectorCurve(nodes, closed, gx, gy, {
        anchorTol: tol,
        handleTol: tol,
        segmentTol: tol * 0.85,
        selectedIndex,
      });

      if (hit.kind === "handle" && hit.nodeIndex !== undefined && hit.handleType) {
        pushLocalSnapshot();
        selectedIndex = hit.nodeIndex;
        dragMode = "moveHandle";
        dragHandle = hit.handleType;
        dragMoved = false;
        syncPreviewState();
        renderOverlaysOnly();
        return;
      }

      if (hit.kind === "anchor" && hit.nodeIndex !== undefined) {
        if (event?.altKey) {
          pushLocalSnapshot();
          selectedIndex = hit.nodeIndex;
          nodes = toggleVectorNodeMode(nodes, hit.nodeIndex, closed);
          renderCurve();
          setStatus({ key: "log.curve_mode_toggled" });
          return;
        }
        if (hit.nodeIndex === 0 && nodes.length >= 3 && !closed && !event?.shiftKey) {
          pushLocalSnapshot();
          closed = true;
          selectedIndex = 0;
          dragMode = "moveAnchor";
          dragMoved = false;
          renderCurve();
          setStatus({ key: "log.curve_closed" });
          return;
        }
        pushLocalSnapshot();
        selectedIndex = hit.nodeIndex;
        dragMode = "moveAnchor";
        dragMoved = false;
        syncPreviewState();
        renderOverlaysOnly();
        return;
      }

      if (hit.kind === "segment" && hit.segIndex !== undefined && hit.t !== undefined) {
        pushLocalSnapshot();
        const ins = insertNodeOnSegment(nodes, closed, hit.segIndex, hit.t);
        nodes = ins.nodes;
        selectedIndex = ins.insertedIndex;
        dragMode = "moveAnchor";
        dragMoved = false;
        renderCurve();
        return;
      }

      if (!closed) {
        pushLocalSnapshot();
        nodes.push(createVectorNode(x, y, "corner"));
        selectedIndex = nodes.length - 1;
        dragMode = "createHandle";
        dragHandle = "out";
        dragMoved = false;
        renderCurve();
        setStatus({ key: "log.curve_node_added", params: { count: nodes.length } });
      } else {
        selectedIndex = -1;
        syncPreviewState();
        renderOverlaysOnly();
      }
    },
    onMove({ x, y, rawX, rawY, event }) {
      if (!this.isActive() || dragMode === "none" || selectedIndex < 0 || selectedIndex >= nodes.length) return;
      const hx = Number.isFinite(rawX) ? rawX - 0.5 : x;
      const hy = Number.isFinite(rawY) ? rawY - 0.5 : y;

      if (dragMode === "createHandle") {
        const nd = nodes[selectedIndex];
        if (!dragMoved && Math.hypot(hx - nd.x, hy - nd.y) < 0.75) return;
        dragMoved = true;
        nodes[selectedIndex] = moveVectorHandle(nd, "out", hx, hy, {
          symmetric: true,
          snap45: Boolean(event?.shiftKey),
        });
        renderCurve();
        return;
      }

      if (dragMode === "moveAnchor") {
        const nd = nodes[selectedIndex];
        if (nd.x === x && nd.y === y) return;
        dragMoved = true;
        nodes[selectedIndex] = moveVectorAnchor(nd, x, y);
        renderCurve();
        return;
      }

      if (dragMode === "moveHandle") {
        const nd = nodes[selectedIndex];
        dragMoved = true;
        nodes[selectedIndex] = moveVectorHandle(nd, dragHandle, hx, hy, {
          breakTangent: Boolean(event?.altKey),
          snap45: Boolean(event?.shiftKey),
        });
        renderCurve();
      }
    },
    onUp() {
      if (dragMode === "none") return;
      dragMode = "none";
      dragMoved = false;
      syncPreviewState();
      renderOverlaysOnly();
    },
  };

  subscribe("curve:commit", () => {
    api.commit();
  });
  subscribe("curve:refreshPreview", () => {
    api.refreshPreview();
  });

  return api;
}
