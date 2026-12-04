/**
 * canvas.js: Rendering con escala adaptativa (64 o 32).
 */
import { CANVAS_PX, state, getGridDims, notify } from "../core/state.js";
import {
  createDirtyTracker,
  markDirtyPixel,
  markDirtyRect,
  markDirtyFull,
  consumeDirtyRect,
  consumeDirtyRects,
} from "./dirtyRectCore.js";
import {
  computeLayerStackSignature,
  canUseAboveStackCache,
  scaleDirtyRectsToCanvas,
} from "./layerCompositorCore.js";
import {
  resolveDownscalePresentation,
  projectDirtyRectsToMipLevel,
} from "./downscaleMipmapCore.js";
import { renderRulers } from "./rulers.js";
import { renderGridCoordsOverlay } from "./gridCoordsOverlay.js";
import { renderDistanceMeasureOverlay } from "./distanceMeasureOverlay.js";
import { parseColorToRgba } from "../core/color.js";
import {
  drawAdaptivePixelGrid,
  drawCanvasCenterGuides,
  drawRulerGuides,
  drawSymmetryAxes,
  drawTiledCenterBorder,
  drawSnapGuides,
} from "./GridAndGuidesRenderer.js";
import {
  registerCanvasOverlay,
  runCanvasOverlays,
  drawSelectionAndGizmosOverlay,
} from "./OverlayPipeline.js";

export { registerCanvasOverlay, drawSnapGuides };

let ctx = null;
let overlayCtx = null;
let tiledFrameBuffer = null;
let onionFrameBuffer = null;

function drawOnionSkinLayer(targetCtx, frameLayers, drawLayersStack, baseW, baseH, alpha, tintHex) {
  if (!frameLayers?.length || alpha <= 0) return;
  if (!tintHex) {
    drawLayersStack(targetCtx, frameLayers, alpha);
    return;
  }
  if (!onionFrameBuffer) onionFrameBuffer = document.createElement("canvas");
  if (onionFrameBuffer.width !== baseW || onionFrameBuffer.height !== baseH) {
    onionFrameBuffer.width = baseW;
    onionFrameBuffer.height = baseH;
  }
  const oCtx = onionFrameBuffer.getContext("2d");
  oCtx.clearRect(0, 0, baseW, baseH);
  oCtx.globalCompositeOperation = "source-over";
  drawLayersStack(oCtx, frameLayers, 1);
  oCtx.globalCompositeOperation = "source-atop";
  oCtx.fillStyle = tintHex;
  oCtx.fillRect(0, 0, baseW, baseH);
  oCtx.globalCompositeOperation = "source-over";

  targetCtx.save();
  targetCtx.globalAlpha = alpha;
  targetCtx.drawImage(onionFrameBuffer, 0, 0);
  targetCtx.restore();
}

function drawOnionSkinOverlays(targetCtx, drawLayersStack, baseW, baseH) {
  if (!state.onionSkin || state.isPlaying || !Array.isArray(state.frames)) return;
  const cfg = state.onionSkinConfig || { prevCount: 1, nextCount: 0, opacity: 0.3, mode: "normal" };
  const baseAlpha = Math.max(0.05, Math.min(0.9, Number(cfg.opacity) || 0.3));
  const isRedBlue = cfg.mode === "redblue";

  const prevCount = Math.max(0, Math.min(3, Number(cfg.prevCount) ?? 1));
  for (let d = prevCount; d >= 1; d--) {
    const idx = state.activeFrameIndex - d;
    if (idx < 0) continue;
    const frame = state.frames[idx];
    if (!frame?.layers) continue;
    const alpha = baseAlpha * Math.pow(0.65, d - 1);
    drawOnionSkinLayer(targetCtx, frame.layers, drawLayersStack, baseW, baseH, alpha, isRedBlue ? "#ef4444" : null);
  }

  const nextCount = Math.max(0, Math.min(2, Number(cfg.nextCount) ?? 0));
  for (let d = nextCount; d >= 1; d--) {
    const idx = state.activeFrameIndex + d;
    if (idx >= state.frames.length) continue;
    const frame = state.frames[idx];
    if (!frame?.layers) continue;
    const alpha = baseAlpha * Math.pow(0.65, d - 1);
    drawOnionSkinLayer(targetCtx, frame.layers, drawLayersStack, baseW, baseH, alpha, isRedBlue ? "#3b82f6" : null);
  }
}


import {
  computeCanvasBasePx,
  computeTiledDimensions,
  computeFloatGridCoords,
  computeGridCoords,
  computeFitZoom,
  clampZoomFactor,
  computeRelativePointer,
  computeZoomScrollAdjustment,
} from "./viewportMathCore.js";

export {
  computeCanvasBasePx,
  computeTiledDimensions,
  computeFloatGridCoords,
  computeGridCoords,
  computeFitZoom,
  clampZoomFactor,
} from "./viewportMathCore.js";

// --- DIMENSIONES, INICIALIZACIÓN Y CONTRASTE ADAPTATIVO ---
/**
 * Calcula las dimensiones base del lienzo en píxeles de pantalla y el tamaño de celda.
 * @returns {{w: number, h: number, cellSize: number, baseW: number, baseH: number}}
 */
export function getCanvasBasePx() {
  const { w, h } = getGridDims();
  return computeCanvasBasePx(w, h, CANVAS_PX);
}


/**
 * Devuelve la cantidad de tiles visibles en X e Y según state.tiledMode.
 * @returns {{tilesX: number, tilesY: number, centerTx: number, centerTy: number}}
 */
export function getTiledDimensions() {
  return computeTiledDimensions(state.tiledMode || "none");
}

let layerBufferCanvas = null;
let layerBufferCtx = null;
let layerBufferImageData = null;
let layerBufferU32 = null;
let composedLayersCanvas = null;
let composedLayersCtx = null;
let composedMeta = null;
let belowActiveCanvas = null;
let belowActiveCtx = null;
let aboveActiveCanvas = null;
let aboveActiveCtx = null;
let lastStackSig = "";
let belowStackSig = "";
let aboveStackSig = "";
let canUseAboveCached = false;
const mipCanvases = [null, null, null, null];
const mipCtxs = [null, null, null, null];
const mipValid = [false, false, false, false];
let cachedCanvasRect = null;
let cachedCanvasRectEl = null;
let cachedCanvasRectAt = 0;
const CANVAS_RECT_TTL_MS = 120;

let isPointerDrawing = false;
let lastPreviewRenderAt = 0;
let previewDirtyDuringStroke = false;
let lastPreviewAspectKey = "";
const PREVIEW_THROTTLE_MS = 64;

let strokeBoundsActive = false;
let strokeMinX = Infinity;
let strokeMinY = Infinity;
let strokeMaxX = -Infinity;
let strokeMaxY = -Infinity;

/** Reinicia el acumulador de bounding box del trazo actual para compactación O(área) de `PixelDelta`. */
export function resetStrokeHistoryBounds() {
  strokeBoundsActive = false;
  strokeMinX = Infinity;
  strokeMinY = Infinity;
  strokeMaxX = -Infinity;
  strokeMaxY = -Infinity;
}

/** Consume y devuelve el bounding box acumulado del trazo actual (`{ minX, minY, maxX, maxY }` o `null`). */
export function consumeStrokeHistoryBounds() {
  if (!strokeBoundsActive || strokeMaxX < strokeMinX || strokeMaxY < strokeMinY) {
    resetStrokeHistoryBounds();
    return null;
  }
  const out = { minX: strokeMinX, minY: strokeMinY, maxX: strokeMaxX, maxY: strokeMaxY };
  resetStrokeHistoryBounds();
  return out;
}

/** Activa/desactiva el modo trazo continuo para throttlear `renderPreview()` durante el drag. */
export function setPointerDrawingActive(active) {
  isPointerDrawing = Boolean(active);
  if (!isPointerDrawing && previewDirtyDuringStroke) {
    previewDirtyDuringStroke = false;
    renderPreview();
  }
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

/** Invalida la caché del rectángulo de pantalla del lienzo (zoom/resize/scroll). */
export function invalidateCanvasRectCache() {
  cachedCanvasRect = null;
  cachedCanvasRectAt = 0;
}

function getCachedCanvasRect(canvasElement) {
  if (!canvasElement) return null;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (cachedCanvasRect && cachedCanvasRectEl === canvasElement && now - cachedCanvasRectAt < CANVAS_RECT_TTL_MS) {
    return cachedCanvasRect;
  }
  cachedCanvasRectEl = canvasElement;
  cachedCanvasRect = canvasElement.getBoundingClientRect();
  cachedCanvasRectAt = now;
  return cachedCanvasRect;
}

function ensureLayerBuffer(w, h) {
  if (!layerBufferCanvas) {
    layerBufferCanvas = document.createElement("canvas");
    layerBufferCtx = layerBufferCanvas.getContext("2d");
  }
  if (layerBufferCanvas.width !== w || layerBufferCanvas.height !== h) {
    layerBufferCanvas.width = w;
    layerBufferCanvas.height = h;
    layerBufferImageData = layerBufferCtx.createImageData(w, h);
    layerBufferU32 = new Uint32Array(layerBufferImageData.data.buffer);
  } else if (!layerBufferImageData) {
    layerBufferImageData = layerBufferCtx.createImageData(w, h);
    layerBufferU32 = new Uint32Array(layerBufferImageData.data.buffer);
  }
  return { canvas: layerBufferCanvas, ctx: layerBufferCtx, imageData: layerBufferImageData, u32: layerBufferU32 };
}

function buildPaletteRgbaLut() {
  let maxIdx = 0;
  const entries = Object.entries(state.paletteMap || {});
  for (let i = 0; i < entries.length; i++) {
    const idx = Number(entries[i][0]);
    if (idx > maxIdx && Number.isFinite(idx)) maxIdx = idx;
  }
  const lut = new Uint32Array(maxIdx + 1);
  for (let i = 0; i < entries.length; i++) {
    const idx = Number(entries[i][0]);
    const colorStr = entries[i][1];
    if (idx > 0 && colorStr) {
      const rgba = parseColorToRgba(colorStr);
      if (rgba) {
        lut[idx] = IS_LITTLE_ENDIAN
          ? ((rgba[3] << 24) | (rgba[2] << 16) | (rgba[1] << 8) | rgba[0]) >>> 0
          : ((rgba[0] << 24) | (rgba[1] << 16) | (rgba[2] << 8) | rgba[3]) >>> 0;
      }
    }
  }
  return lut;
}

let cachedPaletteLut = null;
let cachedPaletteSig = "";
let paletteVersion = 1;
let layerRenderCache = new WeakMap();
const activeLayerDirtyTracker = createDirtyTracker();
let hasExplicitDirtyReport = false;
let dirtyTargetGridRef = null;

function syncDirtyTrackerGridTarget() {
  const g = state.layers?.[state.activeLayerIndex]?.grid || state.grid;
  if (dirtyTargetGridRef && dirtyTargetGridRef !== g) {
    const prevEntry = layerRenderCache.get(dirtyTargetGridRef);
    if (prevEntry) prevEntry.dirtyFull = true;
    consumeDirtyRect(activeLayerDirtyTracker, 0, 0);
  }
  dirtyTargetGridRef = g;
}

/**
 * Marca un píxel `(x, y)` de la capa activa como sucio para rasterización incremental.
 * @param {number} x
 * @param {number} y
 */
export function markActiveLayerDirtyPixel(x, y) {
  syncDirtyTrackerGridTarget();
  hasExplicitDirtyReport = true;
  markDirtyPixel(activeLayerDirtyTracker, x, y);
  strokeBoundsActive = true;
  if (x < strokeMinX) strokeMinX = x;
  if (x > strokeMaxX) strokeMaxX = x;
  if (y < strokeMinY) strokeMinY = y;
  if (y > strokeMaxY) strokeMaxY = y;
}

/**
 * Marca un rectángulo `[x0..x1] × [y0..y1]` de la capa activa como sucio.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 */
export function markActiveLayerDirtyRect(x0, y0, x1, y1) {
  syncDirtyTrackerGridTarget();
  hasExplicitDirtyReport = true;
  markDirtyRect(activeLayerDirtyTracker, x0, y0, x1, y1);
  const lx = x0 <= x1 ? x0 : x1;
  const rx = x0 <= x1 ? x1 : x0;
  const ty = y0 <= y1 ? y0 : y1;
  const by = y0 <= y1 ? y1 : y0;
  strokeBoundsActive = true;
  if (lx < strokeMinX) strokeMinX = lx;
  if (rx > strokeMaxX) strokeMaxX = rx;
  if (ty < strokeMinY) strokeMinY = ty;
  if (by > strokeMaxY) strokeMaxY = by;
}

/**
 * Marca toda la capa activa como sucia para el próximo renderizado.
 */
export function markActiveLayerDirtyFull() {
  syncDirtyTrackerGridTarget();
  hasExplicitDirtyReport = true;
  markDirtyFull(activeLayerDirtyTracker);
  resetStrokeHistoryBounds();
}

/**
 * Invalida la caché offscreen de todas las capas (cambio de paleta, undo/redo o carga de proyecto).
 */
export function invalidateAllLayerCaches() {
  layerRenderCache = new WeakMap();
  hasExplicitDirtyReport = false;
  dirtyTargetGridRef = null;
  lastStackSig = "";
  belowStackSig = "";
  aboveStackSig = "";
  mipValid[0] = mipValid[1] = mipValid[2] = mipValid[3] = false;
  resetStrokeHistoryBounds();
  markDirtyFull(activeLayerDirtyTracker);
}

function getCachedPaletteRgbaLut() {
  const map = state.paletteMap || {};
  const keys = Object.keys(map);
  let sig = String(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = map[k];
    if (v) sig += `|${k}:${v}`;
  }
  if (cachedPaletteLut && sig === cachedPaletteSig) {
    return { lut: cachedPaletteLut, version: paletteVersion };
  }
  cachedPaletteSig = sig;
  paletteVersion++;
  cachedPaletteLut = buildPaletteRgbaLut();
  return { lut: cachedPaletteLut, version: paletteVersion };
}

function rasterizeGridIntoCacheEntry(entry, grid, w, h, rgbaLut, rect) {
  const { ctx: bCtx, imageData, u32 } = entry;
  const lutLen = rgbaLut.length;
  if (!rect || rect.full) {
    u32.fill(0);
    for (let y = 0; y < h; y++) {
      const row = grid[y];
      if (!row) continue;
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const colorIdx = row[x];
        if (colorIdx > 0 && colorIdx < lutLen) {
          u32[rowOffset + x] = rgbaLut[colorIdx];
        }
      }
    }
    bCtx.putImageData(imageData, 0, 0);
    return;
  }

  const rectList = Array.isArray(rect.rects) ? rect.rects : [rect];
  for (let ri = 0; ri < rectList.length; ri++) {
    const r = rectList[ri];
    const x0 = r.x;
    const y0 = r.y;
    const x1 = x0 + r.w;
    const y1 = y0 + r.h;
    for (let y = y0; y < y1; y++) {
      const row = grid[y];
      const rowOffset = y * w;
      if (!row) {
        u32.fill(0, rowOffset + x0, rowOffset + x1);
        continue;
      }
      for (let x = x0; x < x1; x++) {
        const colorIdx = row[x];
        u32[rowOffset + x] = colorIdx > 0 && colorIdx < lutLen ? rgbaLut[colorIdx] : 0;
      }
    }
    bCtx.putImageData(imageData, 0, 0, x0, y0, r.w, r.h);
  }
}

function rasterizeCachedLayer(grid, w, h, rgbaLut, palVer, isActiveLayer, activeDirtyRect) {
  let entry = layerRenderCache.get(grid);
  let needsFull = false;
  if (!entry) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const cCtx = c.getContext("2d");
    const img = cCtx.createImageData(w, h);
    entry = {
      canvas: c,
      ctx: cCtx,
      imageData: img,
      u32: new Uint32Array(img.data.buffer),
      w,
      h,
      paletteVersion: -1,
    };
    layerRenderCache.set(grid, entry);
    needsFull = true;
  } else if (entry.w !== w || entry.h !== h) {
    entry.canvas.width = w;
    entry.canvas.height = h;
    entry.imageData = entry.ctx.createImageData(w, h);
    entry.u32 = new Uint32Array(entry.imageData.data.buffer);
    entry.w = w;
    entry.h = h;
    needsFull = true;
  } else if (entry.paletteVersion !== palVer || entry.dirtyFull) {
    needsFull = true;
  }

  if (needsFull) {
    rasterizeGridIntoCacheEntry(entry, grid, w, h, rgbaLut, null);
    entry.paletteVersion = palVer;
    entry.dirtyFull = false;
    return entry.canvas;
  }

  if (isActiveLayer) {
    if (!hasExplicitDirtyReport || dirtyTargetGridRef !== grid || activeDirtyRect?.full) {
      rasterizeGridIntoCacheEntry(entry, grid, w, h, rgbaLut, null);
    } else if (activeDirtyRect) {
      rasterizeGridIntoCacheEntry(entry, grid, w, h, rgbaLut, activeDirtyRect);
    }
  }
  return entry.canvas;
}

function rasterizeLayerGridToBuffer(grid, w, h, rgbaLut) {
  const { canvas, ctx: bCtx, imageData, u32 } = ensureLayerBuffer(w, h);
  u32.fill(0);
  const lutLen = rgbaLut.length;

  for (let y = 0; y < h; y++) {
    const row = grid[y];
    if (!row) continue;
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const colorIdx = row[x];
      if (colorIdx > 0 && colorIdx < lutLen) {
        u32[rowOffset + x] = rgbaLut[colorIdx];
      }
    }
  }
  bCtx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Inicializa el contexto 2D del lienzo principal y realiza el primer renderizado.
 * @param {HTMLCanvasElement} canvasElement
 */
function syncOverlayCanvasSize(totalW, totalH) {
  if (!overlayCtx) return;
  const ov = overlayCtx.canvas;
  if (ov.width !== totalW || ov.height !== totalH) {
    ov.width = totalW;
    ov.height = totalH;
  }
  const paintEl = ctx?.canvas;
  if (paintEl?.style?.width && ov.style.width !== paintEl.style.width) {
    ov.style.width = paintEl.style.width;
  }
  if (paintEl?.style?.height && ov.style.height !== paintEl.style.height) {
    ov.style.height = paintEl.style.height;
  }
}

/**
 * Inicializa el contexto 2D del lienzo principal y del overlay y realiza el primer renderizado.
 * @param {HTMLCanvasElement} canvasElement
 */
export function initCanvas(canvasElement) {
  ctx = canvasElement.getContext("2d", { alpha: true });
  const ovEl = typeof document !== "undefined" ? document.getElementById("overlayCanvas") : null;
  overlayCtx = ovEl && typeof ovEl.getContext === "function" ? ovEl.getContext("2d", { alpha: true }) : null;
  renderAll();
}

let lastCheckerSizeKey = "";

function syncCheckerboardToGrid(screenPixelSize) {
  const canvasEl = ctx?.canvas;
  if (!canvasEl) return;

  let tilePxX = screenPixelSize;
  let tilePxY = screenPixelSize;
  if (state.baseGridConfig?.mode === "fixed") {
    const fixedStepX = Math.max(1, Math.min(128, Math.round(Number(state.baseGridConfig?.stepX ?? state.baseGridConfig?.step) || 8)));
    const fixedStepY = Math.max(1, Math.min(128, Math.round(Number(state.baseGridConfig?.stepY ?? state.baseGridConfig?.step) || 8)));
    tilePxX = screenPixelSize * fixedStepX;
    tilePxY = screenPixelSize * fixedStepY;
  } else {
    let mult = 1;
    if (screenPixelSize < 3) mult = 16;
    else if (screenPixelSize < 5) mult = 8;
    else if (screenPixelSize < 8) mult = 4;
    tilePxX = screenPixelSize * mult;
    tilePxY = screenPixelSize * mult;
  }

  const patternW = Math.max(4, tilePxX * 2);
  const patternH = Math.max(4, tilePxY * 2);
  const sizeKey = `${patternW}px ${patternH}px`;
  if (sizeKey === lastCheckerSizeKey) return;
  lastCheckerSizeKey = sizeKey;
  canvasEl.style.backgroundSize = sizeKey;
  canvasEl.style.backgroundPosition = "0 0";
}


// --- RENDER PRINCIPAL (COMPOSICIÓN, TILED MODE Y OVERLAYS) ---
/**
 * Redibuja el lienzo completo: capas visibles, onion skin, grilla adaptativa, ejes, selección y reglas.
 */
// --- RENDER PRINCIPAL (COMPOSICIÓN, TILED MODE Y OVERLAYS) ---
/** Redibuja el lienzo completo: capas visibles, onion skin, grilla adaptativa, ejes, selección y reglas. */
function ensureOffscreenCanvas(existingCanvas, w, h) {
  let c = existingCanvas;
  if (!c) c = document.createElement("canvas");
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function updateMipLevelFromSource(srcCanvas, level, baseW, baseH, dirtyRects) {
  const step = 1 << level;
  const mipW = Math.max(1, Math.floor(baseW / step));
  const mipH = Math.max(1, Math.floor(baseH / step));
  let c = mipCanvases[level];
  let mCtx = mipCtxs[level];
  const sizeChanged = !c || c.width !== mipW || c.height !== mipH;
  if (!c) {
    c = document.createElement("canvas");
    mCtx = c.getContext("2d");
    mipCanvases[level] = c;
    mipCtxs[level] = mCtx;
  }
  if (sizeChanged) {
    c.width = mipW;
    c.height = mipH;
    mipValid[level] = false;
  }

  mCtx.save();
  mCtx.imageSmoothingEnabled = true;
  mCtx.imageSmoothingQuality = "high";

  if (!mipValid[level] || !Array.isArray(dirtyRects) || dirtyRects.length === 0) {
    mCtx.clearRect(0, 0, mipW, mipH);
    mCtx.drawImage(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height, 0, 0, mipW, mipH);
    mipValid[level] = true;
  } else {
    const stepRects = projectDirtyRectsToMipLevel(dirtyRects, 1, srcCanvas.width, srcCanvas.height);
    for (let i = 0; i < stepRects.length; i++) {
      const r = stepRects[i];
      mCtx.clearRect(r.dx, r.dy, r.dw, r.dh);
      mCtx.drawImage(srcCanvas, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
    }
  }
  mCtx.restore();
  return c;
}

function presentComposedToMainCanvas(targetCtx, cellSize, totalW, totalH, zoom, dirtyCanvasRects) {
  const pres = resolveDownscalePresentation(cellSize, zoom);
  if (targetCtx.canvas?.classList) {
    targetCtx.canvas.classList.toggle("canvas-downscale", pres.cssImageRendering === "auto");
  }

  if (!pres.useMipmap || pres.mipLevel === 0) {
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = false;
    if (dirtyCanvasRects && dirtyCanvasRects.length > 0) {
      for (let i = 0; i < dirtyCanvasRects.length; i++) {
        const r = dirtyCanvasRects[i];
        targetCtx.clearRect(r.x, r.y, r.w, r.h);
        targetCtx.drawImage(composedLayersCanvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      }
    } else {
      targetCtx.clearRect(0, 0, totalW, totalH);
      targetCtx.drawImage(composedLayersCanvas, 0, 0);
    }
    targetCtx.restore();
    return;
  }

  // Pirámide incremental desde nivel 0 -> 1 -> ... -> mipLevel
  let prevSrc = composedLayersCanvas;
  let curRects = dirtyCanvasRects;
  for (let lv = 1; lv <= pres.mipLevel; lv++) {
    const prevWasValid = mipValid[lv];
    prevSrc = updateMipLevelFromSource(prevSrc, lv, totalW, totalH, curRects);
    if (lv < pres.mipLevel && curRects && curRects.length > 0 && prevWasValid) {
      const nextStep = projectDirtyRectsToMipLevel(curRects, 1, prevSrc.width * 2, prevSrc.height * 2);
      curRects = nextStep.map((r) => ({ x: r.dx, y: r.dy, w: r.dw, h: r.dh }));
    } else {
      curRects = null;
    }
  }

  targetCtx.save();
  targetCtx.imageSmoothingEnabled = false;
  if (dirtyCanvasRects && dirtyCanvasRects.length > 0) {
    const step = 1 << pres.mipLevel;
    const mipW = prevSrc.width;
    const mipH = prevSrc.height;
    const proj = projectDirtyRectsToMipLevel(dirtyCanvasRects, pres.mipLevel, totalW, totalH);
    for (let i = 0; i < proj.length; i++) {
      const r = proj[i];
      const dx = r.dx * step;
      const dy = r.dy * step;
      const dw = Math.min(totalW - dx, r.dw * step);
      const dh = Math.min(totalH - dy, r.dh * step);
      const sw = Math.min(mipW - r.dx, r.dw);
      const sh = Math.min(mipH - r.dy, r.dh);
      if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) continue;
      targetCtx.clearRect(dx, dy, dw, dh);
      targetCtx.drawImage(prevSrc, r.dx, r.dy, sw, sh, dx, dy, dw, dh);
    }
  } else {
    targetCtx.clearRect(0, 0, totalW, totalH);
    targetCtx.drawImage(prevSrc, 0, 0, prevSrc.width, prevSrc.height, 0, 0, totalW, totalH);
  }
  targetCtx.restore();
}

export function renderAll() {
  if (!ctx) return;

  const { w, h, cellSize, baseW, baseH } = getCanvasBasePx();
  const { tilesX, tilesY, centerTx, centerTy } = getTiledDimensions();
  const totalW = baseW * tilesX;
  const totalH = baseH * tilesY;
  const sizeReset = ctx.canvas.width !== totalW || ctx.canvas.height !== totalH;
  if (sizeReset) {
    ctx.canvas.width = totalW;
    ctx.canvas.height = totalH;
  }

  const { lut: rgbaLut, version: palVer } = getCachedPaletteRgbaLut();
  const activeDirtyRect = hasExplicitDirtyReport ? consumeDirtyRects(activeLayerDirtyTracker, w, h) : null;
  const activeIdx = state.layers && state.layers.length > 0 ? Math.max(0, Math.min(state.layers.length - 1, state.activeLayerIndex || 0)) : 0;
  const activeGridRef = state.layers?.[activeIdx]?.grid || state.grid;

  const layersToDraw =
    state.layers && state.layers.length > 0
      ? state.layers
      : [{ visible: true, grid: state.grid }];

  const isTiled = tilesX > 1 || tilesY > 1;
  composedLayersCanvas = ensureOffscreenCanvas(composedLayersCanvas, totalW, totalH);
  if (!composedLayersCtx) composedLayersCtx = composedLayersCanvas.getContext("2d");

  const onionKey = state.onionSkin && !state.isPlaying ? `1:${state.activeFrameIndex}:${JSON.stringify(state.onionSkinConfig || {})}` : "0";
  const stackSig = computeLayerStackSignature(layersToDraw, activeIdx, palVer, w, h, onionKey);

  const folderById = new Map();
  for (let i = 0; i < layersToDraw.length; i++) {
    const l = layersToDraw[i];
    if (l?.type === "folder" && l.id) folderById.set(l.id, l);
  }

  const getEffectiveLayerAlpha = (layer, baseAlpha = 1) => {
    if (!layer || !layer.visible || !layer.grid || layer.type === "folder") return 0;
    let folderAlpha = 1;
    if (layer.folderId) {
      const parent = folderById.get(layer.folderId);
      if (parent) {
        if (!parent.visible) return 0;
        folderAlpha = parent.opacity ?? 1;
      }
    }
    return baseAlpha * (layer.opacity ?? 1) * folderAlpha;
  };

  const drawLayersStack = (targetCtx, layersStack, baseAlpha = 1, isMainStack = false) => {
    const fMap = isMainStack ? folderById : new Map();
    if (!isMainStack) {
      for (const l of layersStack) {
        if (l?.type === "folder" && l.id) fMap.set(l.id, l);
      }
    }
    for (const layer of layersStack) {
      if (!layer.visible || !layer.grid || layer.type === "folder") continue;
      let folderAlpha = 1;
      if (layer.folderId) {
        const parent = fMap.get(layer.folderId);
        if (parent) {
          if (!parent.visible) continue;
          folderAlpha = parent.opacity ?? 1;
        }
      }
      const layerAlpha = baseAlpha * (layer.opacity ?? 1) * folderAlpha;
      if (layerAlpha <= 0) continue;
      const buf = isMainStack
        ? rasterizeCachedLayer(layer.grid, w, h, rgbaLut, palVer, layer.grid === activeGridRef, activeDirtyRect)
        : rasterizeLayerGridToBuffer(layer.grid, w, h, rgbaLut);
      targetCtx.save();
      targetCtx.imageSmoothingEnabled = false;
      targetCtx.globalAlpha = layerAlpha;
      targetCtx.globalCompositeOperation = layer.blendMode || "source-over";
      targetCtx.drawImage(buf, 0, 0, baseW, baseH);
      targetCtx.globalCompositeOperation = "source-over";
      targetCtx.restore();
    }
  };

  const canIncremental =
    !isTiled &&
    !sizeReset &&
    stackSig === lastStackSig &&
    onionKey === "0" &&
    composedMeta?.w === w &&
    composedMeta?.h === h &&
    composedMeta?.baseW === baseW &&
    composedMeta?.baseH === baseH &&
    activeDirtyRect &&
    !activeDirtyRect.full &&
    Array.isArray(activeDirtyRect.rects) &&
    activeDirtyRect.rects.length > 0;

  let presentedDirtyRects = null;

  if (canIncremental) {
    // 1. Asegurar cachés sandwich (Below + Above asociativa)
    if (belowStackSig !== stackSig) {
      belowActiveCanvas = ensureOffscreenCanvas(belowActiveCanvas, baseW, baseH);
      if (!belowActiveCtx) belowActiveCtx = belowActiveCanvas.getContext("2d");
      belowActiveCtx.clearRect(0, 0, baseW, baseH);
      for (let i = 0; i < activeIdx; i++) {
        const layer = layersToDraw[i];
        const alpha = getEffectiveLayerAlpha(layer, 1);
        if (alpha <= 0) continue;
        const buf = rasterizeCachedLayer(layer.grid, w, h, rgbaLut, palVer, false, null);
        belowActiveCtx.save();
        belowActiveCtx.imageSmoothingEnabled = false;
        belowActiveCtx.globalAlpha = alpha;
        belowActiveCtx.globalCompositeOperation = layer.blendMode || "source-over";
        belowActiveCtx.drawImage(buf, 0, 0, baseW, baseH);
        belowActiveCtx.restore();
      }
      belowStackSig = stackSig;
    }

    canUseAboveCached = canUseAboveStackCache(layersToDraw, activeIdx);
    if (canUseAboveCached && aboveStackSig !== stackSig) {
      aboveActiveCanvas = ensureOffscreenCanvas(aboveActiveCanvas, baseW, baseH);
      if (!aboveActiveCtx) aboveActiveCtx = aboveActiveCanvas.getContext("2d");
      aboveActiveCtx.clearRect(0, 0, baseW, baseH);
      for (let i = activeIdx + 1; i < layersToDraw.length; i++) {
        const layer = layersToDraw[i];
        const alpha = getEffectiveLayerAlpha(layer, 1);
        if (alpha <= 0) continue;
        const buf = rasterizeCachedLayer(layer.grid, w, h, rgbaLut, palVer, false, null);
        aboveActiveCtx.save();
        aboveActiveCtx.imageSmoothingEnabled = false;
        aboveActiveCtx.globalAlpha = alpha;
        aboveActiveCtx.globalCompositeOperation = "source-over";
        aboveActiveCtx.drawImage(buf, 0, 0, baseW, baseH);
        aboveActiveCtx.restore();
      }
      aboveStackSig = stackSig;
    }

    // 2. Rasterizar SOLO las regiones sucias de la capa activa
    const activeLayer = layersToDraw[activeIdx];
    const activeAlpha = getEffectiveLayerAlpha(activeLayer, 1);
    const activeBuf = activeLayer?.grid
      ? rasterizeCachedLayer(activeLayer.grid, w, h, rgbaLut, palVer, true, activeDirtyRect)
      : null;

    // 3. Re-componer estrictamente dentro de los dirty rects con 9-arg drawImage
    const scaledRects = scaleDirtyRectsToCanvas(activeDirtyRect.rects, cellSize, baseW, baseH);
    const hasBelow = activeIdx > 0;
    const hasAbove = activeIdx < layersToDraw.length - 1;

    for (let ri = 0; ri < scaledRects.length; ri++) {
      const r = scaledRects[ri];
      composedLayersCtx.clearRect(r.x, r.y, r.w, r.h);

      if (hasBelow && belowActiveCanvas) {
        composedLayersCtx.save();
        composedLayersCtx.imageSmoothingEnabled = false;
        composedLayersCtx.globalCompositeOperation = "source-over";
        composedLayersCtx.drawImage(belowActiveCanvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
        composedLayersCtx.restore();
      }

      if (activeBuf && activeAlpha > 0) {
        composedLayersCtx.save();
        composedLayersCtx.imageSmoothingEnabled = false;
        composedLayersCtx.globalAlpha = activeAlpha;
        composedLayersCtx.globalCompositeOperation = activeLayer.blendMode || "source-over";
        composedLayersCtx.drawImage(activeBuf, r.gx, r.gy, r.gw, r.gh, r.x, r.y, r.w, r.h);
        composedLayersCtx.restore();
      }

      if (hasAbove) {
        if (canUseAboveCached && aboveActiveCanvas) {
          composedLayersCtx.save();
          composedLayersCtx.imageSmoothingEnabled = false;
          composedLayersCtx.globalCompositeOperation = "source-over";
          composedLayersCtx.drawImage(aboveActiveCanvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
          composedLayersCtx.restore();
        } else {
          for (let i = activeIdx + 1; i < layersToDraw.length; i++) {
            const layer = layersToDraw[i];
            const alpha = getEffectiveLayerAlpha(layer, 1);
            if (alpha <= 0) continue;
            const buf = rasterizeCachedLayer(layer.grid, w, h, rgbaLut, palVer, false, null);
            composedLayersCtx.save();
            composedLayersCtx.imageSmoothingEnabled = false;
            composedLayersCtx.globalAlpha = alpha;
            composedLayersCtx.globalCompositeOperation = layer.blendMode || "source-over";
            composedLayersCtx.drawImage(buf, r.gx, r.gy, r.gw, r.gh, r.x, r.y, r.w, r.h);
            composedLayersCtx.restore();
          }
        }
      }
    }
    presentedDirtyRects = scaledRects;
  } else {
    composedLayersCtx.clearRect(0, 0, totalW, totalH);
    if (!isTiled) {
      drawOnionSkinOverlays(composedLayersCtx, drawLayersStack, baseW, baseH);
      drawLayersStack(composedLayersCtx, layersToDraw, 1, true);
    } else {
      tiledFrameBuffer = ensureOffscreenCanvas(tiledFrameBuffer, baseW, baseH);
      const bCtx = tiledFrameBuffer.getContext("2d");
      bCtx.clearRect(0, 0, baseW, baseH);
      drawOnionSkinOverlays(bCtx, drawLayersStack, baseW, baseH);
      drawLayersStack(bCtx, layersToDraw, 1, true);

      for (let ty = 0; ty < tilesY; ty++) {
        for (let tx = 0; tx < tilesX; tx++) {
          composedLayersCtx.save();
          composedLayersCtx.globalAlpha = tx === centerTx && ty === centerTy ? 1 : 0.85;
          composedLayersCtx.drawImage(tiledFrameBuffer, tx * baseW, ty * baseH);
          composedLayersCtx.restore();
        }
      }
    }
    lastStackSig = stackSig;
    belowStackSig = "";
    aboveStackSig = "";
    mipValid[0] = mipValid[1] = mipValid[2] = mipValid[3] = false;
  }

  hasExplicitDirtyReport = false;
  dirtyTargetGridRef = null;
  composedMeta = { w, h, cellSize, baseW, baseH, tilesX, tilesY, centerTx, centerTy, totalW, totalH, isTiled };

  const zoom = state.zoom || 1;
  presentComposedToMainCanvas(ctx, cellSize, totalW, totalH, zoom, presentedDirtyRects);

  // 2. Grilla LOD progresiva + contraste adaptativo a la luminancia del fondo + checkerboard sincronizado
  const screenPixelSize = cellSize * zoom;
  syncCheckerboardToGrid(screenPixelSize);


  const tileOriginX = centerTx * baseW;
  const tileOriginY = centerTy * baseH;

  drawAdaptivePixelGrid(ctx, layersToDraw, w, h, cellSize, tilesX, tilesY, totalW, totalH, zoom);

  const ovCtx = overlayCtx || ctx;
  if (overlayCtx) {
    syncOverlayCanvasSize(totalW, totalH);
    overlayCtx.clearRect(0, 0, totalW, totalH);
  }
  drawCanvasCenterGuides(ovCtx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom);
  drawRulerGuides(ovCtx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom);

  runCanvasOverlays(ovCtx, cellSize, tileOriginX, tileOriginY, baseW, baseH, zoom);
  drawSymmetryAxes(ovCtx, tileOriginX, tileOriginY, baseW, baseH, zoom);
  if (isTiled) {
    drawTiledCenterBorder(ovCtx, isTiled, tileOriginX, tileOriginY, baseW, baseH, zoom);
  }
  drawSelectionAndGizmosOverlay(ovCtx, cellSize, tileOriginX, tileOriginY, baseW, baseH, zoom, renderOverlaysOnly);

  // 5. Miniatura en vivo, reglas y coordenadas de cuadrícula
  syncPreviewPlayButton();
  renderPreview();
  renderRulers();
  renderGridCoordsOverlay();
  renderDistanceMeasureOverlay();
  notify("canvas:rendered");
}

/**
 * Redibuja únicamente `#overlayCanvas` (o el fallback sobre `#paintCanvas`) con guías, selección y cursor
 * sin re-rasterizar ni re-blittear las capas del sprite (ideal para hover a 60 Hz y Marching Ants).
 */
export function renderOverlaysOnly() {
  if (!ctx) return;
  if (!composedLayersCanvas || !composedMeta) {
    renderAll();
    return;
  }
  const { w, h, cellSize, baseW, baseH, tilesX, tilesY, centerTx, centerTy, totalW, totalH, isTiled } = composedMeta;
  const curDims = getGridDims();
  const curTiled = getTiledDimensions();
  if (curDims.w !== w || curDims.h !== h || curTiled.tilesX !== tilesX || curTiled.tilesY !== tilesY) {
    renderAll();
    return;
  }

  const ovCtx = overlayCtx || ctx;
  if (overlayCtx) {
    syncOverlayCanvasSize(totalW, totalH);
    overlayCtx.clearRect(0, 0, totalW, totalH);
  } else {
    if (ctx.canvas.width !== totalW || ctx.canvas.height !== totalH) {
      ctx.canvas.width = totalW;
      ctx.canvas.height = totalH;
    }
    ctx.clearRect(0, 0, totalW, totalH);
    ctx.drawImage(composedLayersCanvas, 0, 0);
  }

  const zoom = state.zoom || 1;
  const tileOriginX = centerTx * baseW;
  const tileOriginY = centerTy * baseH;

  drawCanvasCenterGuides(ovCtx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom);
  drawRulerGuides(ovCtx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom);
  runCanvasOverlays(ovCtx, cellSize, tileOriginX, tileOriginY, baseW, baseH, zoom);
  drawSymmetryAxes(ovCtx, tileOriginX, tileOriginY, baseW, baseH, zoom);
  if (isTiled) {
    drawTiledCenterBorder(ovCtx, isTiled, tileOriginX, tileOriginY, baseW, baseH, zoom);
  }
  drawSelectionAndGizmosOverlay(ovCtx, cellSize, tileOriginX, tileOriginY, baseW, baseH, zoom, renderOverlaysOnly);
  renderRulers();
  renderGridCoordsOverlay();
  renderDistanceMeasureOverlay();
}

// --- COORDENADAS, ZOOM, PREVIEW 1:1 Y GRILLA ---
/**
 * Convierte coordenadas de evento de mouse a coordenadas continuas (sin redondear) en la grilla.
 * @param {MouseEvent} e
 * @param {HTMLCanvasElement} canvasElement
 * @returns {{rawX: number, rawY: number}}
 */
export function getFloatGridCoordinates(e, canvasElement) {
  const rect = getCachedCanvasRect(canvasElement);
  const { w, h } = getGridDims();
  return computeFloatGridCoords({
    clientX: e.clientX,
    clientY: e.clientY,
    rect,
    w,
    h,
    canvasPx: CANVAS_PX,
    tiledMode: state.tiledMode || "none",
  });
}


/**
 * Convierte un evento de puntero a coordenadas discretas (x, y) de la grilla de píxeles.
 * @param {MouseEvent} e
 * @param {HTMLCanvasElement} canvasElement
 * @param {{unclampedTiled?: boolean, unclamped?: boolean}} [options]
 * @returns {{x: number, y: number}}
 */
export function getGridCoordinates(e, canvasElement, { unclampedTiled = false, unclamped = false } = {}) {
  const rect = getCachedCanvasRect(canvasElement);
  const { w, h } = getGridDims();
  return computeGridCoords({
    clientX: e.clientX,
    clientY: e.clientY,
    rect,
    w,
    h,
    canvasPx: CANVAS_PX,
    tiledMode: state.tiledMode || "none",
    brushSize: state.brushSize,
    currentTool: state.currentTool,
    activeCustomBrushId: state.activeCustomBrushId,
    unclampedTiled,
    unclamped,
  });
}

/**
 * Ajusta el zoom del lienzo para que entre completo y centrado dentro del contenedor visible.
 */
export function fitZoomToViewport() {
  const container = document.getElementById("canvasContainer");
  if (!container || container.clientWidth <= 0 || container.clientHeight <= 0) return;
  const { baseW, baseH } = getCanvasBasePx();
  applyZoom(computeFitZoom({ viewportW: container.clientWidth, viewportH: container.clientHeight, baseW, baseH }));
}

let lastPointerClient = null;

/** Registra la última posición del puntero dentro del visor del lienzo para hacer zoom al cursor. */
export function trackCanvasPointer(clientX, clientY) {
  if (typeof clientX === "number" && typeof clientY === "number") {
    lastPointerClient = { x: clientX, y: clientY };
  } else {
    lastPointerClient = null;
  }
}

/**
 * Aplica `newZoom` manteniendo fijo en pantalla el píxel bajo `(clientX, clientY)`.
 * @param {number} newZoom
 * @param {number|null} [clientX=null]
 * @param {number|null} [clientY=null]
 */
export function zoomAtClientPoint(newZoom, clientX = null, clientY = null) {
  if (typeof document === "undefined" || clientX === null || clientY === null) {
    applyZoom(newZoom);
    return;
  }
  const canvas = document.getElementById("paintCanvas");
  const container = document.getElementById("canvasContainer");
  if (!canvas || !container) {
    applyZoom(newZoom);
    return;
  }
  const cRect = container.getBoundingClientRect();
  const insideContainer = clientX >= cRect.left && clientX <= cRect.right && clientY >= cRect.top && clientY <= cRect.bottom;
  if (!insideContainer) {
    applyZoom(newZoom);
    return;
  }
  const prevZoom = state.zoom || 1;
  const { relX, relY } = computeRelativePointer(clientX, clientY, canvas.getBoundingClientRect());
  applyZoom(newZoom);
  if (state.zoom !== prevZoom) {
    const adj = computeZoomScrollAdjustment({
      clientX,
      clientY,
      relX,
      relY,
      rectAfter: canvas.getBoundingClientRect(),
      containerRect: cRect,
    });
    container.scrollLeft += adj.deltaX;
    container.scrollTop += adj.deltaY;
    if (adj.resetX) container.scrollLeft = 0;
    if (adj.resetY) container.scrollTop = 0;
  }
}

/** Aplica `newZoom` hacia la última posición del ratón registrada en el lienzo. */
export function zoomAtLastPointer(newZoom) {
  zoomAtClientPoint(newZoom, lastPointerClient?.x ?? null, lastPointerClient?.y ?? null);
}

/**
 * Aplica un factor de zoom (`0.25–16`), redimensionando el canvas y actualizando reglas/overlays.
 * @param {number} newZoom
 */
export function applyZoom(newZoom) {
  state.zoom = clampZoomFactor(newZoom);

  if (typeof document === "undefined") return;
  const canvas = document.getElementById("paintCanvas");
  const container = document.getElementById("canvasContainer");
  if (!canvas) return;

  const { w, h, cellSize, baseW, baseH } = getCanvasBasePx();
  const { tilesX, tilesY } = getTiledDimensions();
  const internalW = baseW * tilesX;
  const internalH = baseH * tilesY;
  if (canvas.width !== internalW || canvas.height !== internalH) {
    canvas.width = internalW;
    canvas.height = internalH;
  }

  const scaledW = Math.round(baseW * tilesX * state.zoom);
  const scaledH = Math.round(baseH * tilesY * state.zoom);

  canvas.style.width = `${scaledW}px`;
  canvas.style.height = `${scaledH}px`;
  const downscalePres = resolveDownscalePresentation(cellSize, state.zoom);
  canvas.classList?.toggle("canvas-downscale", downscalePres.cssImageRendering === "auto");
  const ovCanvas = document.getElementById("overlayCanvas");
  if (ovCanvas) {
    if (ovCanvas.width !== internalW || ovCanvas.height !== internalH) {
      ovCanvas.width = internalW;
      ovCanvas.height = internalH;
    }
    ovCanvas.style.width = `${scaledW}px`;
    ovCanvas.style.height = `${scaledH}px`;
  }
  invalidateCanvasRectCache();

  if (container) {
    container.style.placeItems =
      scaledW > container.clientWidth || scaledH > container.clientHeight
        ? "start"
        : "center";
  }

  const pct = Math.round(state.zoom * 100);
  const zoomText = document.getElementById("zoomLevelText");
  if (zoomText) {
    zoomText.textContent = `${pct}%`;
  }
  const zoomSlider = document.getElementById("zoomSlider");
  if (zoomSlider && Number(zoomSlider.value) !== pct) {
    zoomSlider.value = String(pct);
  }
  renderAll();
}

if (typeof window !== "undefined") {
  window.addEventListener("resize", () => {
    invalidateCanvasRectCache();
    const canvas = document.getElementById("paintCanvas");
    const container = document.getElementById("canvasContainer");
    if (!canvas || !container) return;
    const scaledW = canvas.offsetWidth;
    const scaledH = canvas.offsetHeight;
    container.style.placeItems =
      scaledW > container.clientWidth || scaledH > container.clientHeight
        ? "start"
        : "center";
  });
}
let previewTileBuffer = null;

/**
 * Renderiza la vista previa 1:1 (o mosaico 3×3 / 3×1 / 1×3 en Tiled Mode) componiendo todas las capas visibles.
 */
let previewAnimPlaying = false;
let previewAnimTimer = null;
let previewAnimIndex = 0;

function stopPreviewLoopInternal() {
  if (previewAnimTimer !== null) {
    clearTimeout(previewAnimTimer);
    previewAnimTimer = null;
  }
  previewAnimPlaying = false;
}

/** Sincroniza visibilidad y estado activo del botón Play en la Vista 1:1. */
export function syncPreviewPlayButton() {
  if (typeof document === "undefined") return;
  const btn = document.getElementById("btnPreviewPlay");
  if (!btn) return;
  const multiFrame = (state.frames?.length || 0) > 1;
  btn.style.display = multiFrame ? "inline-flex" : "none";
  if (!multiFrame && previewAnimPlaying) stopPreviewLoopInternal();
  const active = previewAnimPlaying && !state.isPlaying;
  btn.classList.toggle("active", active);
  const icon = btn.querySelector("i, svg");
  const targetIcon = active ? "pause" : "play";
  if (icon && icon.getAttribute("data-lucide") !== targetIcon) {
    btn.innerHTML = `<i data-lucide="${targetIcon}" class="ui-icon-sm"></i>`;
  }
}

/** Alterna la reproducción independiente del loop de frames dentro de la Vista 1:1. */
export function togglePreviewPlayback() {
  const frames = state.frames || [];
  if (frames.length <= 1) {
    stopPreviewLoopInternal();
    syncPreviewPlayButton();
    renderPreview();
    return false;
  }
  if (previewAnimPlaying) {
    stopPreviewLoopInternal();
    syncPreviewPlayButton();
    renderPreview();
    return false;
  }
  previewAnimPlaying = true;
  previewAnimIndex = state.activeFrameIndex || 0;
  syncPreviewPlayButton();

  const tick = () => {
    if (!previewAnimPlaying) return;
    const total = state.frames?.length || 1;
    if (total <= 1) {
      stopPreviewLoopInternal();
      syncPreviewPlayButton();
      renderPreview();
      return;
    }
    previewAnimIndex = (previewAnimIndex + 1) % total;
    if (!state.isPlaying) renderPreview();
    const frameDuration = state.frames[previewAnimIndex]?.duration || 0;
    const fps = Math.max(1, Math.min(60, Number(state.fps || document.getElementById("animFpsInput")?.value || 8)));
    const delayMs = frameDuration > 0 ? frameDuration : Math.round(1000 / fps);
    previewAnimTimer = setTimeout(tick, delayMs);
  };
  const fps = Math.max(1, Math.min(60, Number(state.fps || document.getElementById("animFpsInput")?.value || 8)));
  previewAnimTimer = setTimeout(tick, Math.round(1000 / fps));
  renderPreview();
  return true;
}

/**
 * Renderiza la vista previa 1:1 del lienzo activo en `#previewCanvas` (incluyendo modo tiled si aplica).
 */
export function renderPreview() {
  const preview = document.getElementById("previewCanvas");
  if (!preview) return;

  if (isPointerDrawing) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastPreviewRenderAt < PREVIEW_THROTTLE_MS) {
      previewDirtyDuringStroke = true;
      return;
    }
    lastPreviewRenderAt = now;
    previewDirtyDuringStroke = false;
  }

  const pCtx = preview.getContext("2d");
  const { w, h } = getGridDims();
  const mode = state.tiledMode || "none";
  const tilesX = mode === "x" || mode === "both" ? 3 : 1;
  const tilesY = mode === "y" || mode === "both" ? 3 : 1;
  const targetW = w * tilesX;
  const targetH = h * tilesY;

  if (preview.width !== targetW || preview.height !== targetH) {
    preview.width = targetW;
    preview.height = targetH;
  }
  const aspectKey = `${targetW}/${targetH}`;
  if (aspectKey !== lastPreviewAspectKey) {
    lastPreviewAspectKey = aspectKey;
    preview.style.aspectRatio = `${targetW} / ${targetH}`;
    preview.style.setProperty("--preview-ar", String(targetW / targetH));
  }

  pCtx.clearRect(0, 0, targetW, targetH);

  let layersToDraw =
    state.layers && state.layers.length > 0
      ? state.layers
      : [{ visible: true, grid: state.grid }];
  let showingOtherFrame = false;
  if (previewAnimPlaying && !state.isPlaying && (state.frames?.length || 0) > 1) {
    const idx = previewAnimIndex % state.frames.length;
    if (idx !== state.activeFrameIndex && state.frames[idx]?.layers?.length) {
      layersToDraw = state.frames[idx].layers;
      showingOtherFrame = true;
    }
  }

  if (
    !showingOtherFrame &&
    composedLayersCanvas &&
    composedMeta &&
    composedMeta.w === w &&
    composedMeta.h === h &&
    composedMeta.tilesX === tilesX &&
    composedMeta.tilesY === tilesY
  ) {
    pCtx.save();
    const previewDispW = preview.clientWidth || 96;
    const previewDispH = preview.clientHeight || 96;
    const isPreviewDownscaled = targetW > previewDispW || targetH > previewDispH;
    pCtx.imageSmoothingEnabled = isPreviewDownscaled;
    if (isPreviewDownscaled) pCtx.imageSmoothingQuality = "high";
    if (tilesX === 1 && tilesY === 1) {
      pCtx.drawImage(composedLayersCanvas, 0, 0, composedMeta.baseW, composedMeta.baseH, 0, 0, w, h);
    } else {
      const srcX = composedMeta.centerTx * composedMeta.baseW;
      const srcY = composedMeta.centerTy * composedMeta.baseH;
      if (!previewTileBuffer) previewTileBuffer = document.createElement("canvas");
      if (previewTileBuffer.width !== w || previewTileBuffer.height !== h) {
        previewTileBuffer.width = w;
        previewTileBuffer.height = h;
      }
      const bCtx = previewTileBuffer.getContext("2d");
      bCtx.clearRect(0, 0, w, h);
      bCtx.imageSmoothingEnabled = false;
      bCtx.drawImage(composedLayersCanvas, srcX, srcY, composedMeta.baseW, composedMeta.baseH, 0, 0, w, h);
      for (let ty = 0; ty < tilesY; ty++) {
        for (let tx = 0; tx < tilesX; tx++) {
          pCtx.globalAlpha = tx === 1 && ty === 1 ? 1 : 0.85;
          pCtx.drawImage(previewTileBuffer, tx * w, ty * h);
        }
      }
    }
    pCtx.restore();
    return;
  }

  const { lut: previewRgbaLut } = getCachedPaletteRgbaLut();
  const drawSingleTile = (targetCtx) => {
    for (const layer of layersToDraw) {
      if (!layer.visible || !layer.grid) continue;
      const layerAlpha = layer.opacity ?? 1;
      if (layerAlpha <= 0) continue;
      const buf = rasterizeLayerGridToBuffer(layer.grid, w, h, previewRgbaLut);
      targetCtx.save();
      targetCtx.imageSmoothingEnabled = false;
      targetCtx.globalAlpha = layerAlpha;
      targetCtx.globalCompositeOperation = layer.blendMode || "source-over";
      targetCtx.drawImage(buf, 0, 0, w, h);
      targetCtx.globalCompositeOperation = "source-over";
      targetCtx.restore();
    }
  };

  if (tilesX === 1 && tilesY === 1) {
    drawSingleTile(pCtx);
    return;
  }

  if (!previewTileBuffer) {
    previewTileBuffer = document.createElement("canvas");
  }
  if (previewTileBuffer.width !== w || previewTileBuffer.height !== h) {
    previewTileBuffer.width = w;
    previewTileBuffer.height = h;
  }
  const bCtx = previewTileBuffer.getContext("2d");
  bCtx.clearRect(0, 0, w, h);
  drawSingleTile(bCtx);

  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      pCtx.drawImage(previewTileBuffer, tx * w, ty * h);
    }
  }

  // Resalta el tile central para distinguir las uniones
  const cx = tilesX === 3 ? w : 0;
  const cy = tilesY === 3 ? h : 0;
  pCtx.save();
  pCtx.strokeStyle = "rgba(16, 185, 129, 0.75)";
  pCtx.lineWidth = Math.max(1, Math.round(Math.max(w, h) / 32));
  pCtx.strokeRect(cx + 0.5, cy + 0.5, w - 1, h - 1);
  pCtx.restore();
}

// Dibuja las líneas divisorias entre cada píxel del sprite
function drawPixelGrid(ctx, cellSize) {
  // Solo mostrar la cuadrícula si cada celda mide al menos 6px en pantalla
  // (evita que se vuelva un manchón gris cuando estás alejado)
  if (cellSize < 6) return;

  const size = state.gridSize || 64;
  const totalPx = size * cellSize;

  ctx.save();
  ctx.beginPath();
  ctx.lineWidth = 1;
  // Línea semitransparente para que no tape los colores del sprite
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";

  for (let i = 0; i <= size; i++) {
    const pos = Math.round(i * cellSize) + 0.5;

    // Líneas verticales
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, totalPx);

    // Líneas horizontales
    ctx.moveTo(0, pos);
    ctx.lineTo(totalPx, pos);
  }

  ctx.stroke();

  // Subdivisión cada 8 o 16 píxeles un poco más marcada
  const blockSize = 8;
  ctx.beginPath();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";

  for (let i = 0; i <= size; i += blockSize) {
    const pos = Math.round(i * cellSize) + 0.5;
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, totalPx);
    ctx.moveTo(0, pos);
    ctx.lineTo(totalPx, pos);
  }
  ctx.stroke();

  ctx.restore();
}

