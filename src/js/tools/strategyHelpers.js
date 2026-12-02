/**
 * strategyHelpers.js: Helpers compartidos y fábricas de estrategias (sin acceso al DOM).
 */

import { state, pushLayerState, commitLayerHistoryDelta, getGridDims, getSymmetryTransforms } from "../core/state.js";
import { renderAll, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import {
  createTileSnapshotSession,
  backupSymmetryBox,
  restoreSessionDirty,
  resetTileSnapshotSession,
} from "./previewPatchCore.js";
import { getActiveCustomBrushCached } from "./tools.js";

// --- HELPERS COMUNES DE ESTRATEGIAS (SIN ACCESO AL DOM) ---
/**
 * Indica si la forma debe dibujarse rellena (Shift presionado o toggle `state.fillShapes`).
 * @param {MouseEvent} [event]
 * @returns {boolean}
 */
export function shouldFillShape(event) {
  return Boolean(event?.shiftKey || state.fillShapes);
}

/**
 * Devuelve el radio fijo configurado para círculos, o `0` si el radio es libre.
 * @returns {number}
 */
export function getFixedCircleRadius() {
  const val = Number(state.circleRadius || 0);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

/**
 * Limpia la selección activa si el puntero hizo clic fuera de su bounding box.
 * @param {number} x
 * @param {number} y
 */
export function cancelSelectionIfOutside(x, y) {
  if (!state.selection) return;
  const { x: sx, y: sy, w: sw, h: sh } = state.selection;
  if (x < sx || x >= sx + sw || y < sy || y >= sy + sh) {
    state.selection = null;
    renderAll();
  }
}

/**
 * Resuelve el índice de color a pintar según el botón del mouse y la herramienta activa.
 * @param {number} button
 * @returns {number}
 */
export function resolveStrokeColor(button) {
  if (state.currentTool === "eraser") return 0;
  return button === 2 ? (state.secondaryColorIndex ?? 0) : state.currentColorIndex;
}

/**
 * Resuelve la caja `[x0, y0] → [x1, y1]` aplicando `Shift` (1:1) y `Alt` (desde el centro).
 * @param {{x: number, y: number}} start
 * @param {number} x
 * @param {number} y
 * @param {any} event
 * @returns {{x0: number, y0: number, x1: number, y1: number}}
 */
export function resolveShapeBox(start, x, y, event) {
  let dx = x - start.x;
  let dy = y - start.y;
  if (event?.shiftKey) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -side : side;
    dy = dy < 0 ? -side : side;
  }
  if (event?.altKey) {
    return { x0: start.x - dx, y0: start.y - dy, x1: start.x + dx, y1: start.y + dy };
  }
  return { x0: start.x, y0: start.y, x1: start.x + dx, y1: start.y + dy };
}

/**
 * Calcula el margen seguro en píxeles (`pad`) alrededor del bounding box de una forma
 * para garantizar que el backup por tiles cubra el grosor de pincel o sello personalizado activo.
 * @param {number} [brushSize=state.brushSize]
 * @returns {number}
 */
export function getActiveStampPad(brushSize = state.brushSize) {
  let effective = Math.max(1, Math.round(Number(brushSize) || 1));
  const brush = getActiveCustomBrushCached();
  if (brush) {
    effective = Math.max(effective, Number(brush.w) || 1, Number(brush.h) || 1);
  }
  return Math.ceil(effective / 2) + 2;
}

/**
 * Fábrica de estrategias para formas geométricas con preview en vivo (Línea / Rectángulo).
 * @param {Function} drawFn
 * @param {{ hollowPerimeterBackup?: boolean }} [options]
 */
export function createShapeStrategy(drawFn, { hollowPerimeterBackup = false } = {}) {
  let start = null;
  let session = null;
  let lastKey = "";

  const backupForBox = (box, filled) => {
    const { w, h } = getGridDims();
    const tiled = state.tiledMode || "none";
    const tileX = tiled === "x" || tiled === "both";
    const tileY = tiled === "y" || tiled === "both";
    const pad = filled ? 2 : getActiveStampPad(state.brushSize);
    const minX = Math.min(box.x0, box.x1);
    const minY = Math.min(box.y0, box.y1);
    const maxX = Math.max(box.x0, box.x1);
    const maxY = Math.max(box.y0, box.y1);
    const transforms = getSymmetryTransforms(w, h);
    if (hollowPerimeterBackup && !filled && maxX - minX > 128 && maxY - minY > 128) {
      backupSymmetryBox(session, state.grid, minX, minY, maxX, minY, pad, transforms, tileX, tileY);
      backupSymmetryBox(session, state.grid, minX, maxY, maxX, maxY, pad, transforms, tileX, tileY);
      backupSymmetryBox(session, state.grid, minX, minY, minX, maxY, pad, transforms, tileX, tileY);
      backupSymmetryBox(session, state.grid, maxX, minY, maxX, maxY, pad, transforms, tileX, tileY);
      return;
    }
    backupSymmetryBox(session, state.grid, minX, minY, maxX, maxY, pad, transforms, tileX, tileY);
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
      const box = resolveShapeBox(start, x, y, event);
      lastKey = `${box.x0},${box.y0},${box.x1},${box.y1},${col},${filled ? 1 : 0}`;
      backupForBox(box, filled);
      drawFn({ start: { x: box.x0, y: box.y0 }, x: box.x1, y: box.y1 }, col, filled);
      renderAll();
    },
    onMove({ x, y, button, event }) {
      if (!start || !session) return;
      const col = resolveStrokeColor(button);
      const filled = shouldFillShape(event);
      const box = resolveShapeBox(start, x, y, event);
      const key = `${box.x0},${box.y0},${box.x1},${box.y1},${col},${filled ? 1 : 0}`;
      if (key === lastKey) return;
      lastKey = key;
      restoreSessionDirty(session, state.grid, markActiveLayerDirtyRect);
      backupForBox(box, filled);
      drawFn({ start: { x: box.x0, y: box.y0 }, x: box.x1, y: box.y1 }, col, filled);
      renderAll();
    },
    onUp() {
      if (session) {
        commitLayerHistoryDelta();
        resetTileSnapshotSession(session);
      }
      start = null;
      session = null;
      lastKey = "";
    },
  };
}

// --- TRAZO LIBRE (LÁPIZ PIXEL-PERFECT / GOMA / BALDE) ---
/**
 * Indica si el filtro Pixel-Perfect está habilitado en el estado.
 * @returns {boolean}
 */
export function isPixelPerfectEnabled() {
  return state.pixelPerfect !== false;
}

/**
 * Elimina píxeles redundantes ("codos" en L) de una secuencia de puntos 4/8-conectados.
 */
export function filterPixelPerfectPoints(points) {
  if (points.length < 3) return points;
  const result = [points[0]];
  let i = 1;
  while (i < points.length - 1) {
    const prev = result[result.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const isDiag =
      Math.abs(prev.x - next.x) === 1 && Math.abs(prev.y - next.y) === 1;
    const isCorner =
      (curr.x === prev.x && curr.y === next.y) ||
      (curr.y === prev.y && curr.x === next.x);

    if (isDiag && isCorner) {
      i++; // Saltar codo redundante
      continue;
    }
    result.push(curr);
    i++;
  }
  result.push(points[points.length - 1]);
  return result;
}

