/**
 * input.js: Traductor de eventos DOM de mouse y rueda hacia TOOL_STRATEGIES,
 * más fachada de re-exportación para keyboardShortcuts.js.
 */

import { state, getGridDims, isSymmetryActive, getSymmetryPivot, commitLayerHistoryDelta } from "./core/state.js";
import {
  renderAll,
  renderOverlaysOnly,
  invalidateCanvasRectCache,
  getGridCoordinates,
  getFloatGridCoordinates,
  zoomAtClientPoint,
  trackCanvasPointer,
  setPointerDrawingActive,
  resetStrokeHistoryBounds,
  consumeStrokeHistoryBounds,
} from "./canvas/canvas.js";
import { createFreeTransformController, getFreeTransformCursor } from "./tools/freeTransform.js";
import { renderRulers } from "./canvas/rulers.js";
import { renderGridCoordsOverlay } from "./canvas/gridCoordsOverlay.js";
import { setDistanceMeasureActive } from "./canvas/distanceMeasureOverlay.js";
import { createCanvasResizeDragController } from "./canvas/canvasResizeDrag.js";
import { isActiveLayerLocked } from "./workspace/layers.js";
import { syncLinkedCelsForActiveLayer } from "./workspace/timelineMatrix.js";
import { isTilemapTileModeActive, getTilemapToolStrategy, reconcileActiveTilemapLayer } from "./workspace/tilemap.js";
import { pickColorAt, isInsideSelection } from "./tools/tools.js";
import { TOOL_STRATEGIES } from "./tools/toolStrategies.js";
import {
  getToolCursorCss,
  setStatus,
  setBrushSize,
  applySymmetryAxisDragUpdate,
  resetSymmetryAxes,
  syncSymmetryControlsUI,
  closeMobileDrawers,
} from "./ui/index.js";
import { ALT_CENTER_SHAPE_TOOLS, getVisibleSymmetryAxesFlags, hitTestSymmetryHandle } from "./canvas/symmetryDragCore.js";
import {
  shouldClearFloatingSelectionOnPointerDown,
  shouldCancelMoveRafOnModifierKey,
  shouldInterceptAltKey,
  isEditableKeyboardTarget,
} from "./canvas/inputStateCore.js";
import { highlightCurrentSwatch, syncCanvasColorsToPalette } from "./workspace/paletteManager.js";
import { closeCanvasContextMenu, openCanvasContextMenu } from "./ui/canvasContextMenu.js";
import { getActiveFocusZone, performUndo, performRedo, setupKeyboardShortcuts } from "./keyboardShortcuts.js";
import {
  REGION_TOOLS,
  READ_ONLY_TOOLS,
  SELECTION_CTX_TOOLS,
  applyCustomGridConstraintsToPoint,
  shouldDragSymmetryAxis,
  findNearestRulerGuide,
  computePinchMetrics,
  computePinchZoomAndScroll,
  computeGuideDragUpdate,
} from "./canvas/pointerGestureCore.js";

export { performUndo, performRedo, setupKeyboardShortcuts };

function applyCustomGridConstraints(x, y, ptr, phase) {
  const { w: gw, h: gh } = getGridDims();
  const res = applyCustomGridConstraintsToPoint({
    x,
    y,
    customGrid: state.customGrid,
    currentTool: state.currentTool,
    gridW: gw,
    gridH: gh,
    lockedCell: ptr.lockedCell || null,
    phase,
  });
  ptr.lockedCell = res.lockedCell;
  return { x: res.x, y: res.y };
}

function findSymmetryHit(e, canvas) {
  if (!canvas || !isSymmetryActive()) return null;
  const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
  const { w, h } = getGridDims();
  const { axisX, axisY } = getSymmetryPivot(w, h);
  const screenCellPx = Math.max(0.25, (canvas.clientWidth || w) / Math.max(1, w));
  const flags = getVisibleSymmetryAxesFlags(state);
  return hitTestSymmetryHandle({
    rawX,
    rawY,
    axisX,
    axisY,
    gridW: w,
    gridH: h,
    screenCellPx,
    flags,
  });
}

function resolveSymmetryDragIntent(e, canvas) {
  const hit = findSymmetryHit(e, canvas);
  const allowed = shouldDragSymmetryAxis({
    symmetryActive: isSymmetryActive(),
    freeTransformActive: Boolean(state.freeTransform),
    isMovingSymmetryAxis: state.isMovingSymmetryAxis,
    isEdgeHandleHit: Boolean(hit?.isEdgeHandle),
    hasAxisOrPivotHit: Boolean(hit),
    altKey: e?.altKey,
    ctrlKey: e?.ctrlKey,
    shiftKey: e?.shiftKey,
    currentTool: state.currentTool,
  });
  return allowed ? { hit } : null;
}

function findRulerGuideHit(e, canvas) {
  if (!canvas) return null;
  const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
  const { w } = getGridDims();
  return findNearestRulerGuide({
    rulerGuides: state.rulerGuides,
    rawX,
    rawY,
    gridW: w,
    canvasClientWidth: canvas.clientWidth || w,
  });
}

function wantsRegionPreview() {
  return Boolean(state.showPixelCursor) && REGION_TOOLS.has(state.currentTool) && state.pixelCursorConfig?.fillPreview !== false;
}

function updatePanScroll(e, ptr, canvas) {
  const dx = e.clientX - ptr.panStart.clientX;
  const dy = e.clientY - ptr.panStart.clientY;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) ptr.panMoved = true;
  const container = document.getElementById("canvasContainer");
  if (container) {
    container.scrollLeft = ptr.panStart.scrollLeft - dx;
    container.scrollTop = ptr.panStart.scrollTop - dy;
  }
  if (canvas) canvas.style.cursor = "grabbing";
}

function setupSpacePanAndContextGuards(canvas, ptr) {
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || getActiveFocusZone() === "frames") return;
    e.preventDefault();
    ptr.isSpaceHeld = true;
    if (!ptr.isPanning) canvas.style.cursor = "grab";
  });

  window.addEventListener("keyup", (e) => {
    if (e.code !== "Space") return;
    ptr.isSpaceHeld = false;
    if (!ptr.isPanning) canvas.style.cursor = getToolCursorCss(state.currentTool);
  });

  document.addEventListener("click", (e) => {
    const menu = document.getElementById("canvasContextMenu");
    if (menu?.classList.contains("open") && !menu.contains(e.target)) closeCanvasContextMenu();
  });

  document.addEventListener("contextmenu", (e) => {
    const t = e.target, tag = t?.tagName;
    const isText = (tag === "INPUT" && !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset"].includes(t.type)) || tag === "TEXTAREA" || t?.isContentEditable;
    if (!isText) e.preventDefault();
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const { x, y } = getGridCoordinates(e, canvas);
    if (SELECTION_CTX_TOOLS.has(state.currentTool) || (state.selection && isInsideSelection(x, y))) {
      openCanvasContextMenu(e.clientX, e.clientY);
    }
  });
}

function handleHoverPreview(x, y, ptr) {
  const cursorKey = `${x}:${y}`;
  const cursorChanged = cursorKey !== ptr.lastCursorCellKey;
  ptr.lastCursorCellKey = cursorKey;
  let needsRender = Boolean((state.showPixelCursor || wantsRegionPreview()) && cursorChanged);

  const activeLayer = state.layers?.[state.activeLayerIndex];
  if (activeLayer?.type === "tilemap" && state.tilemapMode === "tiles") {
    const hoverKey = `${Math.floor(x / (activeLayer.tileWidth || 16))}:${Math.floor(y / (activeLayer.tileHeight || 16))}`;
    if (hoverKey !== ptr.lastHoverTileKey) { ptr.lastHoverTileKey = hoverKey; needsRender = true; }
  } else {
    ptr.lastHoverTileKey = null;
  }
  if (needsRender) renderOverlaysOnly();
}

function handleCanvasMouseDown(e, canvas, ptr) {
  ptr.isMouseDown = true;
  ptr.mouseButton = e.button;
  const { x, y } = getGridCoordinates(e, canvas);
  state.cursorPos = { x, y };

  if (e.button === 1 || (e.button === 0 && (state.currentTool === "pan" || ptr.isSpaceHeld))) {
    e.preventDefault();
    const container = document.getElementById("canvasContainer");
    ptr.isPanning = true;
    ptr.panMoved = false;
    ptr.panStart = { clientX: e.clientX, clientY: e.clientY, scrollLeft: container?.scrollLeft || 0, scrollTop: container?.scrollTop || 0, gridX: x, gridY: y, isMiddle: e.button === 1 };
    canvas.style.cursor = "grabbing";
    return;
  }
  if (
    e.button === 0 &&
    !state.isMovingSymmetryAxis &&
    (state.currentTool === "move" || (e.altKey && !e.ctrlKey && !e.shiftKey && !ALT_SELECTION_TOOLS.has(state.currentTool) && !ALT_CENTER_SHAPE_TOOLS.has(state.currentTool)))
  ) {
    const hitGuide = findRulerGuideHit(e, canvas);
    if (hitGuide) {
      e.preventDefault();
      ptr.isMouseDown = false;
      ptr.activeStrategy = null;
      state.activeGuideDrag = {
        axis: hitGuide.guide.axis,
        pos: hitGuide.guide.pos,
        valid: true,
        editingIndex: hitGuide.index,
      };
      canvas.style.cursor = hitGuide.guide.axis === "h" ? "row-resize" : "col-resize";
      renderAll();
      return;
    }
  }
  if (state.freeTransform) {
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    ptr.ftController.onDown({ rawX, rawY, button: e.button, event: e });
    ptr.activeStrategy = null;
    return;
  }
  const symIntent = e.button === 0 ? resolveSymmetryDragIntent(e, canvas) : null;
  if (symIntent) {
    e.preventDefault();
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    const hit = symIntent.hit;
    if (hit?.isEdgeHandle && e.detail === 2) {
      resetSymmetryAxes();
      return;
    }
    const target = hit?.target || "pivot";
    const grabDx = hit ? hit.grabDx : 0;
    const grabDy = hit ? hit.grabDy : 0;
    ptr.isDraggingSymmetry = true;
    ptr.symmetryDrag = { target, grabDx, grabDy };
    ptr.activeStrategy = null;
    state.symmetryDragTarget = target;
    applySymmetryAxisDragUpdate({ rawX, rawY, target, grabDx, grabDy, snapInteger: Boolean(e.shiftKey) });
    canvas.style.cursor = hit?.cursor || "move";
    return;
  }
  if (!READ_ONLY_TOOLS.has(state.currentTool) && isActiveLayerLocked()) {
    setStatus({ key: "log.layer_locked" }, true);
    ptr.activeStrategy = null;
    return;
  }
  if (
    !READ_ONLY_TOOLS.has(state.currentTool) &&
    shouldClearFloatingSelectionOnPointerDown(state.currentTool, e.button, Boolean(state.floatingSelection))
  ) {
    state.floatingSelection = null;
  }
  ptr.usedTilemapStrategy = isTilemapTileModeActive();
  ptr.activeStrategy = ptr.usedTilemapStrategy ? getTilemapToolStrategy(state.currentTool) : (TOOL_STRATEGIES[state.currentTool] || TOOL_STRATEGIES.pencil);
  const ptDown = applyCustomGridConstraints(x, y, ptr, "down");
  state.cursorPos = { x: ptDown.x, y: ptDown.y };
  const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
  const { w: gw } = getGridDims();
  const screenCellPx = Math.max(0.25, (canvas.clientWidth || gw) / Math.max(1, gw));
  setPointerDrawingActive(true);
  resetStrokeHistoryBounds();
  ptr.activeStrategy.onDown({ x: ptDown.x, y: ptDown.y, rawX, rawY, screenCellPx, button: e.button, event: e });
}

function handleCanvasMouseMove(e, canvas, ptr) {
  if (ptr.canvasResizeDrag?.isActive?.()) return;
  const rawPt = getGridCoordinates(e, canvas);
  const ptMove = applyCustomGridConstraints(rawPt.x, rawPt.y, ptr, ptr.isMouseDown ? "move" : "hover");
  const { x, y } = ptMove;
  state.cursorPos = { x, y };
  renderRulers();
  renderGridCoordsOverlay();
  setDistanceMeasureActive(Boolean(e.ctrlKey));
  if (!ptr.isMouseDown) handleHoverPreview(x, y, ptr);
  if (state.activeGuideDrag) return;
  if (ptr.isPanning && ptr.panStart) { updatePanScroll(e, ptr, canvas); return; }
  if (ptr.isDraggingSymmetry) {
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    const drag = ptr.symmetryDrag || { target: "pivot", grabDx: 0, grabDy: 0 };
    applySymmetryAxisDragUpdate({
      rawX,
      rawY,
      target: drag.target,
      grabDx: drag.grabDx,
      grabDy: drag.grabDy,
      snapInteger: Boolean(e.shiftKey),
    });
    canvas.style.cursor = drag.target === "x" ? "col-resize" : drag.target === "y" ? "row-resize" : "move";
    return;
  }
  if (state.freeTransform) {
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    canvas.style.cursor = getFreeTransformCursor(rawX, rawY, e);
    if (ptr.isMouseDown && ptr.mouseButton !== 1) ptr.ftController.onMove({ rawX, rawY, event: e });
    return;
  }
  const altResizeCursor = ptr.canvasResizeDrag?.getHoverCursor?.(e);
  const altGuideHover =
    !altResizeCursor && e.altKey && !e.ctrlKey && !e.shiftKey && !state.isMovingSymmetryAxis && !ALT_SELECTION_TOOLS.has(state.currentTool) && !ALT_CENTER_SHAPE_TOOLS.has(state.currentTool)
      ? findRulerGuideHit(e, canvas)
      : null;
  const symIntent = !altResizeCursor && !altGuideHover ? resolveSymmetryDragIntent(e, canvas) : null;
  const nextHoverTarget = symIntent?.hit ? symIntent.hit.target : null;
  if (state.symmetryHoverTarget !== nextHoverTarget) {
    state.symmetryHoverTarget = nextHoverTarget;
    renderOverlaysOnly();
  }
  const toolCursor = altResizeCursor
    || (altGuideHover
      ? (altGuideHover.guide.axis === "h" ? "row-resize" : "col-resize")
      : symIntent
        ? (symIntent.hit?.cursor || "move")
        : getToolCursorCss(state.currentTool));
  if (canvas.style.cursor !== toolCursor) canvas.style.cursor = toolCursor;
  if (TOOL_STRATEGIES[state.currentTool]?.hasPendingSession?.()) {
    TOOL_STRATEGIES[state.currentTool].onMove({ x, y, button: 0, event: e });
    return;
  }
  if (state.currentTool === "line" && TOOL_STRATEGIES.line?.isBending?.()) {
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    const { w: gw } = getGridDims();
    const screenCellPx = Math.max(0.25, (canvas.clientWidth || gw) / Math.max(1, gw));
    if (ptr.isMouseDown && ptr.mouseButton !== 1) {
      TOOL_STRATEGIES.line.onMove({ x, y, rawX, rawY, screenCellPx, button: ptr.mouseButton, event: e });
    } else {
      const hoverCur = TOOL_STRATEGIES.line.onHover?.({ rawX, rawY, screenCellPx });
      if (hoverCur && canvas.style.cursor !== hoverCur) canvas.style.cursor = hoverCur;
    }
    return;
  }
  if (ptr.isMouseDown && ptr.mouseButton !== 1 && ptr.activeStrategy) {
    const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
    const { w: gw } = getGridDims();
    const screenCellPx = Math.max(0.25, (canvas.clientWidth || gw) / Math.max(1, gw));
    ptr.activeStrategy.onMove({ x, y, rawX, rawY, screenCellPx, button: ptr.mouseButton, event: e });
  }
}

function handleWindowMouseUp(e, canvas, ptr) {
  if (ptr.isPanning) {
    if (ptr.panStart?.isMiddle && !ptr.panMoved) pickColorAt(ptr.panStart.gridX, ptr.panStart.gridY, highlightCurrentSwatch);
    ptr.isPanning = false; ptr.panMoved = false; ptr.panStart = null; ptr.isMouseDown = false;
    canvas.style.cursor = ptr.isSpaceHeld ? "grab" : getToolCursorCss(state.currentTool);
    return;
  }
  if (ptr.isDraggingSymmetry) {
    ptr.isDraggingSymmetry = false;
    ptr.symmetryDrag = null;
    ptr.isMouseDown = false;
    state.symmetryDragTarget = null;
    if (state.isMovingSymmetryAxis) {
      state.isMovingSymmetryAxis = false;
      syncSymmetryControlsUI();
    }
    canvas.style.cursor = getToolCursorCss(state.currentTool);
    renderAll();
    setStatus({ key: "status.sym_axis_moved" });
    return;
  }
  if (state.activeSymmetryRulerDrag) {
    state.activeSymmetryRulerDrag = null;
    state.symmetryDragTarget = null;
    canvas.style.cursor = getToolCursorCss(state.currentTool);
    renderAll();
    setStatus({ key: "status.sym_axis_moved" });
    return;
  }
  if (state.activeGuideDrag) {
    const drag = state.activeGuideDrag;
    state.activeGuideDrag = null;
    if (drag.editingIndex != null && Array.isArray(state.rulerGuides) && state.rulerGuides[drag.editingIndex]) {
      if (drag.valid) {
        state.rulerGuides[drag.editingIndex].pos = drag.pos;
        setStatus({ key: "status.guide_moved", params: { axis: drag.axis === "v" ? "X" : "Y", pos: drag.pos } });
      } else {
        state.rulerGuides.splice(drag.editingIndex, 1);
        setStatus({ key: "status.guide_removed" });
      }
    } else if (drag.valid) {
      if (!Array.isArray(state.rulerGuides)) state.rulerGuides = [];
      state.rulerGuides.push({ id: Date.now() + Math.random(), axis: drag.axis, pos: drag.pos });
      setStatus({ key: "status.guide_added", params: { axis: drag.axis === "v" ? "X" : "Y", pos: drag.pos } });
    }
    canvas.style.cursor = getToolCursorCss(state.currentTool);
    renderAll();
    return;
  }
  if (!ptr.isMouseDown) { setPointerDrawingActive(false); return; }
  ptr.isMouseDown = false;
  if (state.freeTransform) { ptr.ftController.onUp(); setPointerDrawingActive(false); return; }
  if (!ptr.activeStrategy) { setPointerDrawingActive(false); return; }
  const rawUp = getGridCoordinates(e, canvas, { unclampedTiled: state.tiledMode !== "none", unclamped: state.currentTool === "move" });
  const ptUp = applyCustomGridConstraints(rawUp.x, rawUp.y, ptr, "up");
  ptr.activeStrategy.onUp({ x: ptUp.x, y: ptUp.y, button: ptr.mouseButton, event: e });
  commitLayerHistoryDelta(consumeStrokeHistoryBounds());
  setPointerDrawingActive(false);
  ptr.lockedCell = null;
  if (!ptr.usedTilemapStrategy && state.layers?.[state.activeLayerIndex]?.type === "tilemap") reconcileActiveTilemapLayer();
  syncLinkedCelsForActiveLayer();
  ptr.usedTilemapStrategy = false;
  ptr.activeStrategy = null;
  syncCanvasColorsToPalette({ fastPath: true });
}

/**
 * Registra eventos de mouse, rueda y menú contextual sobre el canvas principal.
 * @param {HTMLCanvasElement} canvas
 */
export function setupMouseEvents(canvas) {
  const ptr = {
    isMouseDown: false, mouseButton: 0, activeStrategy: null, isPanning: false, panMoved: false,
    panStart: null, isSpaceHeld: false, usedTilemapStrategy: false, lastHoverTileKey: null,
    lastCursorCellKey: null, ftController: createFreeTransformController(),
  };

  const touchPointers = new Map();
  let pinchState = null;
  let wasPinching = false;
  let touchStrokePendingUndo = false;
  let touchStrokeStartTime = 0;
  let canvasLongPressTimer = null;
  let canvasLongPressOrigin = null;
  const clearCanvasLongPress = () => {
    if (canvasLongPressTimer) {
      clearTimeout(canvasLongPressTimer);
      canvasLongPressTimer = null;
    }
    canvasLongPressOrigin = null;
  };

  let moveRafId = 0;
  let pendingMoveSnapshot = null;
  const cancelPendingMoveRaf = () => {
    if (moveRafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(moveRafId);
    }
    moveRafId = 0;
    pendingMoveSnapshot = null;
  };
  const canvasContainerEl = document.getElementById("canvasContainer");
  canvasContainerEl?.addEventListener("scroll", invalidateCanvasRectCache, { passive: true });

  canvas.style.touchAction = "none";
  setupSpacePanAndContextGuards(canvas, ptr);
  canvas.addEventListener("pointerleave", () => {
    cancelPendingMoveRaf();
    state.cursorPos = null; ptr.lastHoverTileKey = null; ptr.lastCursorCellKey = null;
    renderRulers();
    renderGridCoordsOverlay();
    if (state.showPixelCursor || wantsRegionPreview() || state.layers?.[state.activeLayerIndex]?.type === "tilemap") renderOverlaysOnly();
  });
  const handleCanvasWheelZoom = (e) => {
    const container = document.getElementById("canvasContainer");
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      e.preventDefault();
      const cur = Math.max(1, Number(state.brushSize) || 1);
      const step = e.shiftKey ? 4 : cur >= 64 ? 4 : cur >= 16 ? 2 : 1;
      setBrushSize(cur + (e.deltaY < 0 ? step : -step));
      return;
    }
    if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (container) container.scrollLeft += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (container) container.scrollTop += e.deltaY;
      return;
    }
    e.preventDefault();
    const prevZoom = state.zoom || 1;
    const step = prevZoom >= 4 ? 0.5 : 0.25;
    trackCanvasPointer(e.clientX, e.clientY);
    zoomAtClientPoint(prevZoom + (e.deltaY < 0 ? step : -step), e.clientX, e.clientY);
  };
  const wheelTarget = document.getElementById("canvasContainer") || canvas;
  const canvasResizeDrag = createCanvasResizeDragController(canvas);
  ptr.canvasResizeDrag = canvasResizeDrag;
  wheelTarget.addEventListener("pointerdown", (e) => {
    if (canvasResizeDrag.onDown(e)) return;
  }, { capture: true });
  wheelTarget.addEventListener("wheel", handleCanvasWheelZoom, { passive: false });
  wheelTarget.addEventListener("pointermove", (e) => {
    trackCanvasPointer(e.clientX, e.clientY);
    if (!canvasResizeDrag.isActive()) {
      const edgeCur = canvasResizeDrag.getHoverCursor(e);
      if (edgeCur) {
        wheelTarget.style.cursor = edgeCur;
        canvas.style.cursor = edgeCur;
      } else if (wheelTarget.style.cursor) {
        wheelTarget.style.cursor = "";
      }
    }
  });
  wheelTarget.addEventListener("pointerleave", () => trackCanvasPointer(null, null));
  canvas.addEventListener("pointerdown", (e) => {
    cancelPendingMoveRaf();
    invalidateCanvasRectCache();
    state.lastPointerType = e.pointerType || "mouse";
    if (e.pointerType === "touch" || e.pointerType === "pen") e.preventDefault();
    if (closeMobileDrawers()) return;
    if (e.pointerType === "touch") {
      touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (touchPointers.size === 2) {
        clearCanvasLongPress();
        wasPinching = true;
        if (touchStrokePendingUndo && Date.now() - touchStrokeStartTime < 450) {
          touchStrokePendingUndo = false;
          performUndo();
        }
        ptr.isMouseDown = false;
        ptr.activeStrategy = null;
        const pts = [...touchPointers.values()];
        const container = document.getElementById("canvasContainer");
        const { dist, midX, midY } = computePinchMetrics(pts[0], pts[1]);
        pinchState = {
          startDist: dist,
          startZoom: state.zoom || 1,
          midX,
          midY,
          scrollLeft: container?.scrollLeft || 0,
          scrollTop: container?.scrollTop || 0,
        };
        return;
      }
      if (touchPointers.size > 2 || wasPinching) return;
      const { x: gx, y: gy } = getGridCoordinates(e, canvas);
      if (SELECTION_CTX_TOOLS.has(state.currentTool) || (state.selection && isInsideSelection(gx, gy))) {
        clearCanvasLongPress();
        canvasLongPressOrigin = { x: e.clientX, y: e.clientY };
        const cx = e.clientX;
        const cy = e.clientY;
        canvasLongPressTimer = setTimeout(() => {
          canvasLongPressTimer = null;
          canvasLongPressOrigin = null;
          ptr.isMouseDown = false;
          ptr.activeStrategy = null;
          if (typeof navigator !== "undefined") navigator.vibrate?.(14);
          openCanvasContextMenu(cx, cy);
        }, 480);
      }
      touchStrokePendingUndo = !READ_ONLY_TOOLS.has(state.currentTool) && !isActiveLayerLocked();
      touchStrokeStartTime = Date.now();
    } else {
      touchStrokePendingUndo = false;
    }
    handleCanvasMouseDown(e, canvas, ptr);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (canvasLongPressOrigin && e.pointerType === "touch") {
      if (Math.hypot(e.clientX - canvasLongPressOrigin.x, e.clientY - canvasLongPressOrigin.y) > 6) {
        clearCanvasLongPress();
      }
    }
    if (e.pointerType === "touch" && touchPointers.has(e.pointerId)) {
      touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (pinchState && touchPointers.size === 2) {
        const pts = [...touchPointers.values()];
        const { zoom, scrollLeft, scrollTop } = computePinchZoomAndScroll({ pinchState, p0: pts[0], p1: pts[1] });
        applyZoom(zoom);
        const container = document.getElementById("canvasContainer");
        if (container) {
          container.scrollLeft = scrollLeft;
          container.scrollTop = scrollTop;
        }
        return;
      }
      if (wasPinching) return;
    }
    if (pinchState) return;
    if (typeof requestAnimationFrame === "function") {
      pendingMoveSnapshot = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        buttons: e.buttons,
        target: e.target,
      };
      if (!moveRafId) {
        moveRafId = requestAnimationFrame(() => {
          moveRafId = 0;
          const snap = pendingMoveSnapshot;
          pendingMoveSnapshot = null;
          if (snap) handleCanvasMouseMove(snap, canvas, ptr);
        });
      }
      return;
    }
    handleCanvasMouseMove(e, canvas, ptr);
  });
  window.addEventListener("pointermove", (e) => {
    if (canvasResizeDrag.onMove(e)) return;
    if (state.activeSymmetryRulerDrag) {
      const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
      const axis = state.activeSymmetryRulerDrag.axis;
      applySymmetryAxisDragUpdate({
        rawX,
        rawY,
        target: axis,
        grabDx: 0,
        grabDy: 0,
        snapInteger: Boolean(e.shiftKey),
      });
      return;
    }
    if (state.activeGuideDrag) {
      const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
      const { w, h } = getGridDims();
      const drag = state.activeGuideDrag;
      const upd = computeGuideDragUpdate({ rawX, rawY, axis: drag.axis, gridW: w, gridH: h, altKey: e.altKey });
      drag.pos = upd.pos;
      drag.valid = upd.valid;
      if (drag.editingIndex != null && drag.valid && state.rulerGuides?.[drag.editingIndex]) {
        state.rulerGuides[drag.editingIndex].pos = drag.pos;
      }
      renderAll();
      return;
    }
    if (ptr.isPanning && ptr.panStart) { updatePanScroll(e, ptr, null); return; }
    if (!ptr.isMouseDown || ptr.mouseButton === 1 || e.target === canvas) return;
    if (state.freeTransform) { const { rawX, rawY } = getFloatGridCoordinates(e, canvas); ptr.ftController.onMove({ rawX, rawY, event: e }); return; }
    if (!ptr.activeStrategy) return;
    if (typeof requestAnimationFrame === "function") {
      pendingMoveSnapshot = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        buttons: e.buttons,
        target: e.target,
        outsideCanvas: true,
      };
      if (!moveRafId) {
        moveRafId = requestAnimationFrame(() => {
          moveRafId = 0;
          const snap = pendingMoveSnapshot;
          pendingMoveSnapshot = null;
          if (!snap) return;
          if (snap.outsideCanvas) {
            if (!ptr.isMouseDown || !ptr.activeStrategy) return;
            const isShapeOrMove = state.currentTool === "move" || ALT_CENTER_SHAPE_TOOLS.has(state.currentTool);
            const { x, y } = getGridCoordinates(snap, canvas, { unclampedTiled: state.tiledMode !== "none", unclamped: isShapeOrMove });
            state.cursorPos = { x, y };
            ptr.activeStrategy.onMove({ x, y, button: ptr.mouseButton, event: snap });
            return;
          }
          handleCanvasMouseMove(snap, canvas, ptr);
        });
      }
      return;
    }
    const isShapeOrMove = state.currentTool === "move" || ALT_CENTER_SHAPE_TOOLS.has(state.currentTool);
    const { x, y } = getGridCoordinates(e, canvas, { unclampedTiled: state.tiledMode !== "none", unclamped: isShapeOrMove });
    state.cursorPos = { x, y };
    ptr.activeStrategy.onMove({ x, y, button: ptr.mouseButton, event: e });
  });
  const clearTouchPointer = (e) => {
    if (e.pointerType !== "touch") return;
    clearCanvasLongPress();
    touchPointers.delete(e.pointerId);
    if (touchPointers.size < 2) pinchState = null;
    if (touchPointers.size === 0) {
      wasPinching = false;
      touchStrokePendingUndo = false;
    }
  };
  window.addEventListener("pointerup", (e) => { cancelPendingMoveRaf(); clearTouchPointer(e); if (canvasResizeDrag.onUp()) return; handleWindowMouseUp(e, canvas, ptr); }, { capture: true });
  window.addEventListener("pointercancel", (e) => { cancelPendingMoveRaf(); clearTouchPointer(e); canvasResizeDrag.cancel(); handleWindowMouseUp(e, canvas, ptr); }, { capture: true });
  const refreshActiveDragOnModifier = (e) => {
    if (shouldInterceptAltKey(e.key, state.currentTool, ptr.isMouseDown, ALT_CENTER_SHAPE_TOOLS)) {
      e.preventDefault();
    }
    if (shouldCancelMoveRafOnModifierKey(e.key, Boolean(ptr.isMouseDown && ptr.activeStrategy), Boolean(state.cursorPos))) {
      cancelPendingMoveRaf();
      ptr.activeStrategy.onMove({ x: state.cursorPos.x, y: state.cursorPos.y, button: ptr.mouseButton, event: e });
    }
  };
  window.addEventListener("keydown", (e) => {
    if (e.key === "Control") setDistanceMeasureActive(true);
    if (e.key === "Escape") canvasResizeDrag.cancel();
    refreshActiveDragOnModifier(e);
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === "Control") setDistanceMeasureActive(false);
    refreshActiveDragOnModifier(e);
  });
  window.addEventListener("blur", () => { cancelPendingMoveRaf(); setPointerDrawingActive(false); canvasResizeDrag.cancel(); setDistanceMeasureActive(false); touchPointers.clear(); pinchState = null; wasPinching = false; touchStrokePendingUndo = false; ptr.isMouseDown = false; ptr.activeStrategy = null; state.activeGuideDrag = null; state.patternAnchor = null; ptr.ftController.onUp(); });

  // Arrastrar desde #rulerTop o #rulerLeft para crear/mover guías (clic derecho o soltar fuera quita la guía)
  const bindRulerGuideEvents = (rulerId, axis) => {
    const el = document.getElementById(rulerId);
    if (!el) return;
    el.style.cursor = axis === "h" ? "row-resize" : "col-resize";
    el.style.touchAction = "none";
    const findGuideAlongRuler = (e) => {
      const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
      const { w } = getGridDims();
      const cellPx = Math.max(1, (canvas.clientWidth || w) / Math.max(1, w));
      const hitPx = e.pointerType === "touch" || e.pointerType === "pen" ? 18 : 10;
      const tol = Math.max(0.5, hitPx / cellPx);
      const targetAxis = axis === "h" ? "v" : "h";
      const targetPos = axis === "h" ? rawX : rawY;
      return (state.rulerGuides || []).findIndex(
        (g) => g.axis === targetAxis && Math.abs(g.pos - targetPos) <= tol,
      );
    };
    const findSymmetryOnRuler = (e) => {
      if (!isSymmetryActive()) return false;
      const { rawX, rawY } = getFloatGridCoordinates(e, canvas);
      const { w, h } = getGridDims();
      const { axisX, axisY } = getSymmetryPivot(w, h);
      const flags = getVisibleSymmetryAxesFlags(state);
      const cellPx = Math.max(1, (canvas.clientWidth || w) / Math.max(1, w));
      const hitPx = e.pointerType === "touch" || e.pointerType === "pen" ? 18 : 11;
      const tol = Math.max(0.5, hitPx / cellPx);
      if (axis === "h" && (flags.showX || flags.showPivot)) {
        return Math.abs(rawX - axisX) <= tol;
      }
      if (axis === "v" && (flags.showY || flags.showPivot)) {
        return Math.abs(rawY - axisY) <= tol;
      }
      return false;
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button === 2) {
        const idx = findGuideAlongRuler(e);
        if (idx !== -1) {
          state.rulerGuides.splice(idx, 1);
          renderAll();
          setStatus({ key: "status.guide_removed" });
        }
        return;
      }
      if (e.button !== 0) return;
      e.preventDefault();
      if (findSymmetryOnRuler(e)) {
        const symAxis = axis === "h" ? "x" : "y";
        if (e.detail === 2) {
          resetSymmetryAxes();
          return;
        }
        state.activeSymmetryRulerDrag = { axis: symAxis };
        state.symmetryDragTarget = symAxis;
        renderAll();
        return;
      }
      const hitIdx = findGuideAlongRuler(e);
      if (hitIdx !== -1) {
        const g = state.rulerGuides[hitIdx];
        state.activeGuideDrag = { axis: g.axis, pos: g.pos, valid: true, editingIndex: hitIdx };
      } else {
        state.activeGuideDrag = { axis, pos: 0, valid: false };
      }
    });
  };
  bindRulerGuideEvents("rulerTop", "h");
  bindRulerGuideEvents("rulerLeft", "v");
}
