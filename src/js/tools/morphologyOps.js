/**
 * morphologyOps.js: Contorno morfológico (+1px / -1px) y desplazamiento toroidal (Wrap / Seamless).
 */

import { state, pushLayerState, commitLayerHistoryDelta, getGridDims } from "../core/state.js";
import { renderAll, markActiveLayerDirtyRect } from "../canvas/canvas.js";
import { isActiveLayerLocked } from "../workspace/layers.js";
import { reconcileActiveTilemapLayer } from "../workspace/tilemap.js";
import {
  FOUR_WAY_DIRS,
  EIGHT_WAY_DIRS,
  computeOutlineCellsCore,
  computeOutlineWithBoundsCore,
} from "./morphologyCore.js";

export { FOUR_WAY_DIRS, EIGHT_WAY_DIRS };

/**
 * Calcula las coordenadas `[x, y]` que recibirán contorno según direcciones, grosor y modo.
 * @param {number[][]} grid
 * @param {number} gw
 * @param {number} gh
 * @param {{ dirs?: number[][], thickness?: number, mode?: "outside"|"inside"|"erode", respectSelection?: boolean }} [options]
 * @returns {Array<[number, number]>}
 */
export function computeOutlineCells(
  grid,
  gw,
  gh,
  { dirs = FOUR_WAY_DIRS, thickness = 1, mode = "outside", respectSelection = true } = {},
) {
  return computeOutlineCellsCore(grid, gw, gh, {
    dirs,
    thickness,
    mode,
    selection: respectSelection ? state.selection : null,
  });
}

/** Agrega o erosiona un contorno configurable (direcciones, grosor, exterior/interior/erosionar). */
export function applyOutline(options = {}) {
  if (isActiveLayerLocked()) return 0;
  const targetColor = options.mode === "erode" ? 0 : (options.colorIndex ?? (state.currentColorIndex || 1));
  const { w: gw, h: gh } = getGridDims();
  const { cells: toOutline, minX, minY, maxX, maxY } = computeOutlineWithBoundsCore(state.grid, gw, gh, {
    dirs: options.dirs ?? FOUR_WAY_DIRS,
    thickness: options.thickness ?? 1,
    mode: options.mode ?? "outside",
    selection: options.respectSelection === false ? null : state.selection,
  });
  if (toOutline.length === 0) return 0;
  pushLayerState();
  for (let i = 0; i < toOutline.length; i++) {
    const cell = toOutline[i];
    state.grid[cell[1]][cell[0]] = targetColor;
  }
  if (maxX >= minX) markActiveLayerDirtyRect(minX, minY, maxX, maxY);
  commitLayerHistoryDelta();
  state.isDirtySinceImport = true;
  reconcileActiveTilemapLayer("auto");
  renderAll();
  return toOutline.length;
}

/** Elimina 1px del borde exterior (erosión morfológica 4-conectada) en la selección o capa activa. */
export function erodeOutline() {
  return applyOutline({
    dirs: FOUR_WAY_DIRS,
    thickness: 1,
    mode: "erode",
    respectSelection: true,
  });
}

/** Desplaza la capa activa (o selección rectangular) de forma toroidal (Wrap / Seamless). */
export function shiftCanvasWrap(dx, dy) {
  if (isActiveLayerLocked()) return false;
  const { w: gw, h: gh } = getGridDims();
  if (gw <= 0 || gh <= 0) return false;
  const sel = state.selection;
  const rx = sel ? Math.max(0, sel.x) : 0, ry = sel ? Math.max(0, sel.y) : 0;
  const rw = sel ? Math.min(gw - rx, sel.w) : gw, rh = sel ? Math.min(gh - ry, sel.h) : gh;
  if (rw <= 0 || rh <= 0) return false;

  pushLayerState();
  const activeLayer = state.layers?.[state.activeLayerIndex];
  const src = state.grid.map((row) => [...row]);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const sx = (((x - dx) % rw) + rw) % rw, sy = (((y - dy) % rh) + rh) % rh;
      state.grid[ry + y][rx + x] = src[ry + sy][rx + sx];
    }
  }
  if (activeLayer) activeLayer.grid = state.grid;
  reconcileActiveTilemapLayer("auto");
  renderAll();
  return true;
}
