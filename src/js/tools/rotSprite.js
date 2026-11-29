// @ts-check
/**
 * rotSprite.js: Algoritmo de rotación RotSprite (Xenowhirl) con Scale2x/EPX
 * y proyección perceptual OKLab sobre sesiones acumulativas no destructivas.
 */

import { state, pushLayerState, getGridDims } from "../core/state.js";
import { renderAll } from "../canvas/canvas.js";
import { isActiveLayerLocked } from "../workspace/layers.js";
import { reconcileActiveTilemapLayer } from "../workspace/tilemap.js";
import { parseColorToRgb, rgbToOklab } from "../core/color.js";
import {
  getOpaqueBounds,
  scale2xFlat,
  computeTargetRect,
  findNearestOklabIndex,
  rotateScale2xIntoGrid,
} from "./rotSpriteCore.js";

export { getOpaqueBounds, scale2xFlat } from "./rotSpriteCore.js";

function syncRotSpriteSession(deg, activeLayer) {
  if (!state.rotSpriteSession || state.rotSpriteSession.layerIndex !== state.activeLayerIndex) {
    state.rotSpriteSession = {
      layerIndex: state.activeLayerIndex,
      baseGrid: state.grid.map((row) => [...row]),
      baseOutOfBounds: activeLayer?.outOfBounds ? activeLayer.outOfBounds.map((p) => [...p]) : [],
      baseSelection: state.selection ? { ...state.selection } : null,
      totalAngle: 0,
    };
  }
  state.rotSpriteSession.totalAngle = (state.rotSpriteSession.totalAngle + deg) % 360;
  return state.rotSpriteSession;
}

function extractPatchAndClearGrid(srcGrid, srcOob, srcSelection, bounds, gw, gh, activeLayer) {
  const { minX, minY, w: bw, h: bh } = bounds;
  const patch = new Int32Array(bw * bh);
  for (let r = 0; r < bh; r++) {
    const gy = minY + r;
    if (gy < 0 || gy >= gh) continue;
    for (let c = 0; c < bw; c++) {
      const gx = minX + c;
      if (gx < 0 || gx >= gw) continue;
      patch[r * bw + c] = srcGrid[gy][gx];
      state.grid[gy][gx] = 0;
    }
  }
  if (!srcSelection) {
    for (const [ox, oy, val] of srcOob) {
      if (!val) continue;
      const lx = ox - minX, ly = oy - minY;
      if (lx >= 0 && lx < bw && ly >= 0 && ly < bh) patch[ly * bw + lx] = val;
    }
    if (activeLayer) activeLayer.outOfBounds = [];
  }
  return patch;
}

function tryRotateViaCanvasOklab(srcPatch, bounds, rect, totalDeg, gw, gh, srcSelection, activeLayer) {
  if (typeof document === "undefined" || typeof ImageData === "undefined") return false;
  const usedMap = new Map();
  for (let i = 0; i < srcPatch.length; i++) {
    const idx = srcPatch[i];
    if (!idx || usedMap.has(idx)) continue;
    const rgb = parseColorToRgb(state.paletteMap[idx]);
    if (rgb) usedMap.set(idx, { idx, rgb, lab: rgbToOklab(rgb[0], rgb[1], rgb[2]) });
  }
  if (usedMap.size === 0) return false;

  const { w: bw, h: bh } = bounds;
  const { centerX, centerY, dstX0, dstY0, outW, outH } = rect;
  const up2 = scale2xFlat(srcPatch, bw, bh);
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = up2.w; srcCanvas.height = up2.h;
  const sCtx = srcCanvas.getContext("2d");
  if (!sCtx) return false;
  const sImg = sCtx.createImageData(up2.w, up2.h);
  for (let i = 0; i < up2.data.length; i++) {
    const entry = usedMap.get(up2.data[i]);
    if (!entry) continue;
    const o = i * 4;
    sImg.data[o] = entry.rgb[0]; sImg.data[o + 1] = entry.rgb[1]; sImg.data[o + 2] = entry.rgb[2]; sImg.data[o + 3] = 255;
  }
  sCtx.putImageData(sImg, 0, 0);

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = outW; dstCanvas.height = outH;
  const dCtx = dstCanvas.getContext("2d");
  dCtx.imageSmoothingEnabled = true;
  dCtx.imageSmoothingQuality = "high";
  dCtx.translate(centerX - dstX0, centerY - dstY0);
  dCtx.rotate((totalDeg * Math.PI) / 180);
  dCtx.drawImage(srcCanvas, -bw / 2, -bh / 2, bw, bh);

  const rotatedData = dCtx.getImageData(0, 0, outW, outH).data;
  const usedEntries = Array.from(usedMap.values()), oklabCache = new Map();
  for (let ry = 0; ry < outH; ry++) {
    const gy = dstY0 + ry;
    for (let rx = 0; rx < outW; rx++) {
      const o = (ry * outW + rx) * 4;
      if (rotatedData[o + 3] < 115) continue;
      const bestIdx = findNearestOklabIndex(rotatedData[o], rotatedData[o + 1], rotatedData[o + 2], usedEntries, oklabCache);
      const gx = dstX0 + rx;
      if (gx >= 0 && gx < gw && gy >= 0 && gy < gh) state.grid[gy][gx] = bestIdx;
      else if (!srcSelection && activeLayer) activeLayer.outOfBounds.push([gx, gy, bestIdx]);
    }
  }
  return true;
}

function rotateViaPureScale2xFallback(srcGrid, bounds, rect, totalDeg) {
  rotateScale2xIntoGrid(srcGrid, state.grid, bounds, rect, totalDeg);
}

/** Rotación RotSprite (Xenowhirl): recorta a bounds opacos, escala Scale2x y rota en OKLab. */
export function rotSpriteRotate(angleDeg) {
  if (isActiveLayerLocked()) return;
  const deg = Number(angleDeg);
  if (!Number.isFinite(deg) || deg === 0) return;

  const { w: gw, h: gh } = getGridDims();
  const activeLayer = state.layers?.[state.activeLayerIndex];
  const session = syncRotSpriteSession(deg, activeLayer);
  const bounds = getOpaqueBounds(session.baseGrid, session.baseSelection, session.baseSelection ? [] : session.baseOutOfBounds);
  if (!bounds) return;

  pushLayerState(true);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) state.grid[y][x] = session.baseGrid[y][x];
  if (activeLayer) activeLayer.outOfBounds = (session.baseOutOfBounds || []).map((p) => [...p]);

  if (session.totalAngle !== 0) {
    const srcPatch = extractPatchAndClearGrid(session.baseGrid, session.baseOutOfBounds || [], session.baseSelection, bounds, gw, gh, activeLayer);
    const rect = computeTargetRect(session.baseSelection, bounds, gw, gh);
    if (!tryRotateViaCanvasOklab(srcPatch, bounds, rect, session.totalAngle, gw, gh, session.baseSelection, activeLayer)) {
      rotateViaPureScale2xFallback(session.baseGrid, bounds, rect, session.totalAngle);
    }
  }
  state.isDirtySinceImport = true;
  reconcileActiveTilemapLayer("auto");
  renderAll();
}
