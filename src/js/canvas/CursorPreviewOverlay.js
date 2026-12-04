// @ts-check
/**
 * CursorPreviewOverlay.js: Vista previa precisa del cursor, huella de pincel,
 * previsualización de inundación (Balde/Varita) y badge de Gotero.
 */

import { state, getGridDims, isSymmetryActive, getSymmetryPoints } from "../core/state.js";
import { parseColorToRgb } from "../core/color.js";
import { getBrushShapeOffsets, matchesBrushPattern } from "../tools/customBrushCore.js";
import { SOLID_SHAPE_ONLY_TOOLS } from "../tools/toolStateCore.js";

const PIXEL_CURSOR_SKIP_TOOLS = new Set(["pan", "zoom"]);
const BRUSH_FOOTPRINT_TOOLS = new Set(["pencil", "eraser", "shading", "blur", "jumble", "noise", "spray"]);
const NON_COLOR_BRUSH_TOOLS = new Set(["shading", "blur", "jumble", "noise"]);
const REGION_PREVIEW_TOOLS = new Set(["bucket", "fill", "backgroundEraser", "magicSelect"]);
const MIRROR_CURSOR_TOOLS = new Set(["pencil", "eraser", "shading", "blur", "jumble", "noise", "line", "rect", "circle", "triangle", "fill", "spray"]);

let fillPreviewCache = null;

/** Limpia la caché espacial de previsualización de inundación. */
export function clearFillPreviewCache() {
  fillPreviewCache = null;
}

const customFootprintCache = new Map();
const MAX_CUSTOM_FOOTPRINT_CACHE = 32;
const footprintGeomCache = new WeakMap();
const footprintPathCache = new WeakMap();
const colorSpriteCache = new WeakMap();
const patternTileCache = new Map();
const MAX_PATTERN_TILE_CACHE = 32;

function getHoverPatternTile(ctx, activePat, brushSize, cellSize, strokeColor, fillColor) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
  const period = activePat === "diag" || activePat === "diag2" ? 3 : 2;
  const tileCell = Math.max(1, Math.round(cellSize));
  const tilePx = period * tileCell;
  const key = `${activePat}:${activePat === "diag" ? brushSize : 0}:${tileCell}:${fillColor}:${strokeColor}`;
  const cached = patternTileCache.get(key);
  if (cached) return cached;

  const tile = document.createElement("canvas");
  tile.width = tilePx;
  tile.height = tilePx;
  const tCtx = tile.getContext?.("2d");
  if (!tCtx) return null;
  tCtx.fillStyle = fillColor;
  for (let py = 0; py < period; py++) {
    for (let px = 0; px < period; px++) {
      if (matchesBrushPattern(px, py, activePat, 0, 0, brushSize)) {
        tCtx.fillRect(px * tileCell, py * tileCell, tileCell, tileCell);
      }
    }
  }
  const pat = typeof ctx.createPattern === "function" ? ctx.createPattern(tile, "repeat") : null;
  if (!pat) return null;
  const entry = { pat, tileCell };
  if (patternTileCache.size >= MAX_PATTERN_TILE_CACHE) patternTileCache.clear();
  patternTileCache.set(key, entry);
  return entry;
}

function getCustomBrushFootprintOffsets(brush, brushSize) {
  const pixels = brush?.pixels || [];
  if (!pixels.length) return [{ dx: 0, dy: 0 }];
  const bw = Math.max(1, Number(brush.w) || 1);
  const bh = Math.max(1, Number(brush.h) || 1);
  const nativeSize = Math.max(bw, bh);
  const targetSize = Math.max(1, Math.round(Number(brushSize) || nativeSize));
  const key = `${brush.id || ""}:${bw}x${bh}:${pixels.length}:${targetSize}`;
  const cached = customFootprintCache.get(key);
  if (cached) return cached;

  let out;
  if (targetSize === nativeSize) {
    out = pixels.map((p) => ({ dx: p.dx, dy: p.dy, hex: p.hex }));
  } else {
    const halfSrcW = Math.floor(bw / 2);
    const halfSrcH = Math.floor(bh / 2);
    const srcGrid = new Array(bw * bh).fill(null);
    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i];
      const sx = p.dx + halfSrcW;
      const sy = p.dy + halfSrcH;
      if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) {
        srcGrid[sy * bw + sx] = p.hex;
      }
    }
    const scale = targetSize / nativeSize;
    const dstW = Math.max(1, Math.round(bw * scale));
    const dstH = Math.max(1, Math.round(bh * scale));
    const halfDstW = Math.floor(dstW / 2);
    const halfDstH = Math.floor(dstH / 2);
    out = [];
    for (let dy = 0; dy < dstH; dy++) {
      const sy = Math.min(bh - 1, Math.floor((dy / dstH) * bh));
      for (let dx = 0; dx < dstW; dx++) {
        const sx = Math.min(bw - 1, Math.floor((dx / dstW) * bw));
        const hex = srcGrid[sy * bw + sx];
        if (hex !== null) out.push({ dx: dx - halfDstW, dy: dy - halfDstH, hex });
      }
    }
    if (!out.length) out = [{ dx: 0, dy: 0 }];
  }

  let firstHex = out[0]?.hex || null;
  if (firstHex) {
    for (let i = 1; i < out.length; i++) {
      if (out[i].hex !== firstHex) {
        firstHex = null;
        break;
      }
    }
  }
  out._uniformHex = firstHex;

  if (customFootprintCache.size >= MAX_CUSTOM_FOOTPRINT_CACHE) customFootprintCache.clear();
  customFootprintCache.set(key, out);
  return out;
}

function getFootprintGeometry(offsets) {
  let geom = footprintGeomCache.get(offsets);
  if (geom) return geom;

  let minDx = 32767;
  let maxDx = -32768;
  let minDy = 32767;
  let maxDy = -32768;
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o.dx < minDx) minDx = o.dx;
    if (o.dx > maxDx) maxDx = o.dx;
    if (o.dy < minDy) minDy = o.dy;
    if (o.dy > maxDy) maxDy = o.dy;
  }
  const w = Math.max(1, maxDx - minDx + 1);
  const h = Math.max(1, maxDy - minDy + 1);
  const grid = new Uint8Array(w * h);
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    grid[(o.dy - minDy) * w + (o.dx - minDx)] = 1;
  }

  // Runs horizontales para fillRect O(H) y aristas colapsadas O(perímetro)
  const rowRuns = [];
  const hEdges = [];
  for (let r = 0; r < h; r++) {
    const rowOff = r * w;
    const dy = minDy + r;
    let c = 0;
    while (c < w) {
      if (grid[rowOff + c] !== 1) { c++; continue; }
      const sc = c;
      while (c < w && grid[rowOff + c] === 1) c++;
      rowRuns.push(dy, minDx + sc, minDx + c);
    }
    // Borde superior
    c = 0;
    while (c < w) {
      const hasTop = grid[rowOff + c] === 1 && (r === 0 || grid[rowOff - w + c] !== 1);
      if (!hasTop) { c++; continue; }
      const sc = c;
      while (c < w && grid[rowOff + c] === 1 && (r === 0 || grid[rowOff - w + c] !== 1)) c++;
      hEdges.push(dy, minDx + sc, minDx + c, 0);
    }
    // Borde inferior
    c = 0;
    while (c < w) {
      const hasBot = grid[rowOff + c] === 1 && (r === h - 1 || grid[rowOff + w + c] !== 1);
      if (!hasBot) { c++; continue; }
      const sc = c;
      while (c < w && grid[rowOff + c] === 1 && (r === h - 1 || grid[rowOff + w + c] !== 1)) c++;
      hEdges.push(dy + 1, minDx + sc, minDx + c, 1);
    }
  }

  const vEdges = [];
  for (let c = 0; c < w; c++) {
    const dx = minDx + c;
    let r = 0;
    while (r < h) {
      const hasLeft = grid[r * w + c] === 1 && (c === 0 || grid[r * w + c - 1] !== 1);
      if (!hasLeft) { r++; continue; }
      const sr = r;
      while (r < h && grid[r * w + c] === 1 && (c === 0 || grid[r * w + c - 1] !== 1)) r++;
      vEdges.push(dx, minDy + sr, minDy + r, 0);
    }
    r = 0;
    while (r < h) {
      const hasRight = grid[r * w + c] === 1 && (c === w - 1 || grid[r * w + c + 1] !== 1);
      if (!hasRight) { r++; continue; }
      const sr = r;
      while (r < h && grid[r * w + c] === 1 && (c === w - 1 || grid[r * w + c + 1] !== 1)) r++;
      vEdges.push(dx + 1, minDy + sr, minDy + r, 1);
    }
  }

  geom = {
    minDx,
    maxDx,
    minDy,
    maxDy,
    w,
    h,
    rowRuns: Int16Array.from(rowRuns),
    hEdges: Int16Array.from(hEdges),
    vEdges: Int16Array.from(vEdges),
  };
  footprintGeomCache.set(offsets, geom);
  return geom;
}

function getColorFootprintSprite(offsets, geom, perCellAlpha, fallbackFillColor) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
  const alphaKey = Math.round(perCellAlpha * 100);
  let cached = colorSpriteCache.get(offsets);
  if (cached && cached.alphaKey === alphaKey && cached.fallbackFillColor === fallbackFillColor) {
    return cached.canvas;
  }
  const canvas = document.createElement("canvas");
  canvas.width = geom.w;
  canvas.height = geom.h;
  const sCtx = canvas.getContext?.("2d");
  if (!sCtx) return null;
  const rgbaMemo = new Map();
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    let fill = fallbackFillColor;
    if (o.hex) {
      fill = rgbaMemo.get(o.hex);
      if (!fill) {
        fill = hexToRgba(o.hex, perCellAlpha);
        rgbaMemo.set(o.hex, fill);
      }
    }
    sCtx.fillStyle = fill;
    sCtx.fillRect(o.dx - geom.minDx, o.dy - geom.minDy, 1, 1);
  }
  colorSpriteCache.set(offsets, { alphaKey, fallbackFillColor, canvas });
  return canvas;
}

function strokeCellsFootprint(ctx, cx, cy, offsets, cellSize, strokeColor, fillColor, outerShadow, lineW, dashed = false, perCellAlpha = 0) {
  const scale = ctx.getTransform().a || 1;
  const geom = getFootprintGeometry(offsets);
  const { rowRuns, hEdges, vEdges } = geom;

  if (typeof Path2D !== "undefined" && perCellAlpha <= 0 && offsets.length > 1 && Number.isInteger(cellSize)) {
    let cached = footprintPathCache.get(offsets);
    if (!cached || cached.cellSize !== cellSize) {
      const fillPath = new Path2D();
      for (let i = 0; i < rowRuns.length; i += 3) {
        const y0 = Math.floor(rowRuns[i] * cellSize);
        const y1 = Math.floor((rowRuns[i] + 1) * cellSize);
        const x0 = Math.floor(rowRuns[i + 1] * cellSize);
        const x1 = Math.floor(rowRuns[i + 2] * cellSize);
        fillPath.rect(x0, y0, x1 - x0, y1 - y0);
      }
      const edgePath = new Path2D();
      for (let i = 0; i < hEdges.length; i += 4) {
        const py = Math.floor(hEdges[i] * cellSize) + (hEdges[i + 3] ? -0.5 : 0.5);
        edgePath.moveTo(Math.floor(hEdges[i + 1] * cellSize), py);
        edgePath.lineTo(Math.floor(hEdges[i + 2] * cellSize), py);
      }
      for (let i = 0; i < vEdges.length; i += 4) {
        const px = Math.floor(vEdges[i] * cellSize) + (vEdges[i + 3] ? -0.5 : 0.5);
        edgePath.moveTo(px, Math.floor(vEdges[i + 1] * cellSize));
        edgePath.lineTo(px, Math.floor(vEdges[i + 2] * cellSize));
      }
      cached = { cellSize, fillPath, edgePath };
      footprintPathCache.set(offsets, cached);
    }
    const tx = Math.floor(cx * cellSize);
    const ty = Math.floor(cy * cellSize);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.fillStyle = fillColor;
    ctx.fill(cached.fillPath);
    if (dashed) ctx.setLineDash([Math.max(2, 4 / scale), Math.max(2, 3 / scale)]);
    ctx.strokeStyle = outerShadow;
    ctx.lineWidth = lineW + Math.max(0.5, 0.75 / scale);
    ctx.stroke(cached.edgePath);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineW;
    ctx.stroke(cached.edgePath);
    if (dashed) ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  if (perCellAlpha > 0) {
    const sprite = offsets.length > 1 ? getColorFootprintSprite(offsets, geom, perCellAlpha, fillColor) : null;
    if (sprite && typeof ctx.drawImage === "function") {
      const x0 = Math.floor((cx + geom.minDx) * cellSize);
      const y0 = Math.floor((cy + geom.minDy) * cellSize);
      const x1 = Math.floor((cx + geom.maxDx + 1) * cellSize);
      const y1 = Math.floor((cy + geom.maxDy + 1) * cellSize);
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      ctx.imageSmoothingEnabled = prevSmooth;

      const edgeCount = hEdges.length + vEdges.length;
      if (edgeCount > 4000) {
        ctx.strokeStyle = outerShadow;
        ctx.lineWidth = lineW + Math.max(0.5, 0.75 / scale);
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.max(1, x1 - x0 - 1), Math.max(1, y1 - y0 - 1));
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineW;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.max(1, x1 - x0 - 1), Math.max(1, y1 - y0 - 1));
        return;
      }
      if (typeof Path2D !== "undefined" && Number.isInteger(cellSize)) {
        let cached = footprintPathCache.get(offsets);
        if (!cached || cached.cellSize !== cellSize) {
          const fillPath = new Path2D();
          for (let i = 0; i < rowRuns.length; i += 3) {
            const ry0 = Math.floor(rowRuns[i] * cellSize);
            const ry1 = Math.floor((rowRuns[i] + 1) * cellSize);
            const rx0 = Math.floor(rowRuns[i + 1] * cellSize);
            const rx1 = Math.floor(rowRuns[i + 2] * cellSize);
            fillPath.rect(rx0, ry0, rx1 - rx0, ry1 - ry0);
          }
          const edgePath = new Path2D();
          for (let i = 0; i < hEdges.length; i += 4) {
            const py = Math.floor(hEdges[i] * cellSize) + (hEdges[i + 3] ? -0.5 : 0.5);
            edgePath.moveTo(Math.floor(hEdges[i + 1] * cellSize), py);
            edgePath.lineTo(Math.floor(hEdges[i + 2] * cellSize), py);
          }
          for (let i = 0; i < vEdges.length; i += 4) {
            const px = Math.floor(vEdges[i] * cellSize) + (vEdges[i + 3] ? -0.5 : 0.5);
            edgePath.moveTo(px, Math.floor(vEdges[i + 1] * cellSize));
            edgePath.lineTo(px, Math.floor(vEdges[i + 2] * cellSize));
          }
          cached = { cellSize, fillPath, edgePath };
          footprintPathCache.set(offsets, cached);
        }
        const tx = Math.floor(cx * cellSize);
        const ty = Math.floor(cy * cellSize);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.strokeStyle = outerShadow;
        ctx.lineWidth = lineW + Math.max(0.5, 0.75 / scale);
        ctx.stroke(cached.edgePath);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineW;
        ctx.stroke(cached.edgePath);
        ctx.restore();
        return;
      }
    } else {
      const rgbaMemo = new Map();
      for (let i = 0; i < offsets.length; i++) {
        const o = offsets[i];
        const px = Math.floor((cx + o.dx) * cellSize);
        const py = Math.floor((cy + o.dy) * cellSize);
        let fill = fillColor;
        if (o.hex) {
          fill = rgbaMemo.get(o.hex);
          if (!fill) {
            fill = hexToRgba(o.hex, perCellAlpha);
            rgbaMemo.set(o.hex, fill);
          }
        }
        ctx.fillStyle = fill;
        ctx.fillRect(px, py, Math.floor((cx + o.dx + 1) * cellSize) - px, Math.floor((cy + o.dy + 1) * cellSize) - py);
      }
    }
  } else {
    ctx.fillStyle = fillColor;
    for (let i = 0; i < rowRuns.length; i += 3) {
      const py = Math.floor((cy + rowRuns[i]) * cellSize);
      const py2 = Math.floor((cy + rowRuns[i] + 1) * cellSize);
      const px = Math.floor((cx + rowRuns[i + 1]) * cellSize);
      const px2 = Math.floor((cx + rowRuns[i + 2]) * cellSize);
      ctx.fillRect(px, py, px2 - px, py2 - py);
    }
  }
  ctx.beginPath();
  for (let i = 0; i < hEdges.length; i += 4) {
    const py = Math.floor((cy + hEdges[i]) * cellSize) + (hEdges[i + 3] ? -0.5 : 0.5);
    ctx.moveTo(Math.floor((cx + hEdges[i + 1]) * cellSize), py);
    ctx.lineTo(Math.floor((cx + hEdges[i + 2]) * cellSize), py);
  }
  for (let i = 0; i < vEdges.length; i += 4) {
    const px = Math.floor((cx + vEdges[i]) * cellSize) + (vEdges[i + 3] ? -0.5 : 0.5);
    ctx.moveTo(px, Math.floor((cy + vEdges[i + 1]) * cellSize));
    ctx.lineTo(px, Math.floor((cy + vEdges[i + 2]) * cellSize));
  }
  if (dashed) ctx.setLineDash([Math.max(2, 4 / scale), Math.max(2, 3 / scale)]);
  ctx.strokeStyle = outerShadow;
  ctx.lineWidth = lineW + Math.max(0.5, 0.75 / scale);
  ctx.stroke();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  ctx.stroke();
  if (dashed) ctx.setLineDash([]);
}

function hexToRgba(hex, alphaMultiplier = 1) {
  const clean = typeof hex === "string" ? hex.replace("#", "").trim() : "";
  if (clean.length !== 6 && clean.length !== 8) return `rgba(56, 189, 248, ${alphaMultiplier})`;
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const hexAlpha = clean.length === 8 ? (parseInt(clean.slice(6, 8), 16) ?? 255) / 255 : 1;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, hexAlpha * alphaMultiplier)).toFixed(3)})`;
}

function isPixelInActiveSelection(px, py) {
  const sel = state.selection;
  if (!sel) return true;
  if (px < sel.x || py < sel.y || px >= sel.x + sel.w || py >= sel.y + sel.h) return false;
  return sel.mask ? sel.mask[(py - sel.y) * sel.w + (px - sel.x)] === 1 : true;
}

function buildRegionMatchLut(targetVal, tolerance) {
  let maxIdx = targetVal;
  const palEntries = Object.entries(state.paletteMap || {});
  for (let i = 0; i < palEntries.length; i++) {
    const idx = Number(palEntries[i][0]);
    if (idx > maxIdx && Number.isFinite(idx)) maxIdx = idx;
  }
  const lut = new Uint8Array(maxIdx + 1);
  lut[targetVal] = 1;
  if (tolerance > 0 && targetVal !== 0) {
    const targetRgb = parseColorToRgb(state.paletteMap?.[targetVal]);
    if (targetRgb) {
      const tolSq = (tolerance * 2.2) ** 2;
      for (let i = 0; i < palEntries.length; i++) {
        const idx = Number(palEntries[i][0]);
        if (idx <= 0 || idx === targetVal) continue;
        const rgb = parseColorToRgb(palEntries[i][1]);
        if (!rgb) continue;
        const dr = rgb[0] - targetRgb[0], dg = rgb[1] - targetRgb[1], db = rgb[2] - targetRgb[2];
        if (dr * dr + dg * dg + db * db <= tolSq) lut[idx] = 1;
      }
    }
  }
  return { lut, len: lut.length };
}

function collectGlobalMatches(grid, w, h, matchLut, lutLen, respectSelection) {
  const mask = new Uint8Array(w * h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = grid[y];
    if (!row) continue;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row[x];
      if (idx !== undefined && idx < lutLen && matchLut[idx] && (!respectSelection || isPixelInActiveSelection(x, y))) {
        mask[rowOff + x] = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX >= minX ? { mask, minX, minY, maxX, maxY, w, h } : null;
}

function collectBfsMatches(grid, lx, ly, w, h, matchLut, lutLen, respectSelection) {
  const mask = new Uint8Array(w * h);
  const qx = new Int32Array(w * h), qy = new Int32Array(w * h);
  const tiledX = state.tiledMode === "x" || state.tiledMode === "both";
  const tiledY = state.tiledMode === "y" || state.tiledMode === "both";
  let head = 0, tail = 0;
  let minX = lx, maxX = lx, minY = ly, maxY = ly;
  qx[tail] = lx; qy[tail] = ly; tail++;
  mask[ly * w + lx] = 1;

  while (head < tail) {
    const x = qx[head], y = qy[head]; head++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    for (let dir = 0; dir < 4; dir++) {
      let nx = dir === 0 ? x + 1 : dir === 1 ? x - 1 : x;
      let ny = dir === 2 ? y + 1 : dir === 3 ? y - 1 : y;
      if (tiledX) nx = ((nx % w) + w) % w;
      if (tiledY) ny = ((ny % h) + h) % h;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const flat = ny * w + nx;
      if (mask[flat]) continue;
      const nIdx = grid[ny]?.[nx];
      if (nIdx === undefined || nIdx >= lutLen || !matchLut[nIdx]) continue;
      if (respectSelection && !isPixelInActiveSelection(nx, ny)) continue;
      mask[flat] = 1; qx[tail] = nx; qy[tail] = ny; tail++;
    }
  }
  return { mask, minX, minY, maxX, maxY, w, h };
}

const regionMaskPathCache = new WeakMap();

function drawRegionMaskOverlay(ctx, tileBaseX, tileBaseY, region, cellSize, strokeColor, fillColor, outerShadow, lineW) {
  const { mask, minX, minY, maxX, maxY, w } = region;
  const scale = ctx.getTransform().a || 1;
  ctx.save();
  ctx.translate(Math.floor(tileBaseX * cellSize), Math.floor(tileBaseY * cellSize));
  if (typeof Path2D !== "undefined") {
    let cached = regionMaskPathCache.get(mask);
    if (!cached || cached.cellSize !== cellSize) {
      const fillPath = new Path2D();
      const edgePath = new Path2D();
      for (let y = minY; y <= maxY; y++) {
        const rowOff = y * w;
        const y0 = Math.floor(y * cellSize);
        const y1 = Math.floor((y + 1) * cellSize);
        let x = minX;
        while (x <= maxX) {
          if (!mask[rowOff + x]) { x++; continue; }
          const sx = x;
          while (x <= maxX && mask[rowOff + x]) x++;
          const x0 = Math.floor(sx * cellSize);
          const x1 = Math.floor(x * cellSize);
          fillPath.rect(x0, y0, x1 - x0, y1 - y0);
        }
        // Horizontal edges
        const pyTop = y0 + 0.5;
        const pyBot = y1 - 0.5;
        x = minX;
        while (x <= maxX) {
          const top = mask[rowOff + x] && (y === 0 || !mask[(y - 1) * w + x]);
          if (!top) { x++; continue; }
          const sx = x;
          while (x <= maxX && mask[rowOff + x] && (y === 0 || !mask[(y - 1) * w + x])) x++;
          edgePath.moveTo(Math.floor(sx * cellSize), pyTop);
          edgePath.lineTo(Math.floor(x * cellSize), pyTop);
        }
        x = minX;
        while (x <= maxX) {
          const bot = mask[rowOff + x] && (y === region.h - 1 || !mask[(y + 1) * w + x]);
          if (!bot) { x++; continue; }
          const sx = x;
          while (x <= maxX && mask[rowOff + x] && (y === region.h - 1 || !mask[(y + 1) * w + x])) x++;
          edgePath.moveTo(Math.floor(sx * cellSize), pyBot);
          edgePath.lineTo(Math.floor(x * cellSize), pyBot);
        }
      }
      for (let x = minX; x <= maxX; x++) {
        const pxLeft = Math.floor(x * cellSize) + 0.5;
        const pxRight = Math.floor((x + 1) * cellSize) - 0.5;
        let y = minY;
        while (y <= maxY) {
          const left = mask[y * w + x] && (x === 0 || !mask[y * w + (x - 1)]);
          if (!left) { y++; continue; }
          const sy = y;
          while (y <= maxY && mask[y * w + x] && (x === 0 || !mask[y * w + (x - 1)])) y++;
          edgePath.moveTo(pxLeft, Math.floor(sy * cellSize));
          edgePath.lineTo(pxLeft, Math.floor(y * cellSize));
        }
        y = minY;
        while (y <= maxY) {
          const right = mask[y * w + x] && (x === w - 1 || !mask[y * w + (x + 1)]);
          if (!right) { y++; continue; }
          const sy = y;
          while (y <= maxY && mask[y * w + x] && (x === w - 1 || !mask[y * w + (x + 1)])) y++;
          edgePath.moveTo(pxRight, Math.floor(sy * cellSize));
          edgePath.lineTo(pxRight, Math.floor(y * cellSize));
        }
      }
      cached = { cellSize, fillPath, edgePath };
      regionMaskPathCache.set(mask, cached);
    }
    ctx.fillStyle = fillColor;
    ctx.fill(cached.fillPath);
    ctx.setLineDash([Math.max(2, 4 / scale), Math.max(2, 3 / scale)]);
    ctx.strokeStyle = outerShadow;
    ctx.lineWidth = lineW + Math.max(0.5, 0.75 / scale);
    ctx.stroke(cached.edgePath);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineW;
    ctx.stroke(cached.edgePath);
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  ctx.fillStyle = fillColor;
  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * w;
    const y0 = Math.floor(y * cellSize);
    const y1 = Math.floor((y + 1) * cellSize);
    let x = minX;
    while (x <= maxX) {
      if (!mask[rowOff + x]) { x++; continue; }
      const sx = x;
      while (x <= maxX && mask[rowOff + x]) x++;
      const x0 = Math.floor(sx * cellSize);
      const x1 = Math.floor(x * cellSize);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  ctx.restore();
}

function getFloodFillPreviewRegion(lx, ly, w, h, { respectSelection = true, ignoreTransparent = false, tolerance = 0, contiguous = true, skipCache = false } = {}) {
  const grid = state.grid;
  if (!grid || lx < 0 || lx >= w || ly < 0 || ly >= h) return null;
  if (respectSelection && !isPixelInActiveSelection(lx, ly)) return null;
  const targetVal = grid[ly]?.[lx];
  if (targetVal === undefined || (ignoreTransparent && targetVal === 0)) return null;

  const sel = respectSelection ? state.selection : null;
  const selKey = sel ? `${sel.x},${sel.y},${sel.w},${sel.h},${sel.mask ? sel.mask.length : 0}` : "none";
  const cacheKey = `${state.activeFrameIndex}:${state.activeLayerIndex}:${state.currentHistoryActionId}:${state.undoStack.length}:${w}x${h}:${selKey}:${state.tiledMode}:${respectSelection}:${ignoreTransparent}:${tolerance}:${contiguous}`;
  if (!skipCache && fillPreviewCache?.cacheKey === cacheKey && fillPreviewCache.gridRef === grid && fillPreviewCache.targetVal === targetVal && fillPreviewCache.region.mask[ly * w + lx]) {
    return fillPreviewCache.region;
  }

  const { lut, len } = buildRegionMatchLut(targetVal, tolerance);
  const region = contiguous
    ? collectBfsMatches(grid, lx, ly, w, h, lut, len, respectSelection)
    : collectGlobalMatches(grid, w, h, lut, len, respectSelection);
  if (!region) return null;
  if (!skipCache) fillPreviewCache = { cacheKey, gridRef: grid, targetVal, region };
  return region;
}

function drawEyedropperBadge(ctx, px, py, rx, ry, rw, rh, w, h, maxW, maxH, cellSize, zoom) {
  const lx = ((px % w) + w) % w, ly = ((py % h) + h) % h;
  const cIdx = state.grid?.[ly]?.[lx] ?? 0;
  const sampleHex = cIdx > 0 ? state.paletteMap?.[cIdx] : null;
  if (!sampleHex) return;
  const z = zoom || 1, badgeR = Math.max(5, 10 / z), margin = 5 / z;
  let bx = rx + rw + margin + badgeR, by = ry + rh + margin + badgeR;
  if (bx + badgeR + 2 > maxW * cellSize) bx = rx - margin - badgeR;
  if (by + badgeR + 2 > maxH * cellSize) by = ry - margin - badgeR;
  ctx.beginPath(); ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = sampleHex; ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2.5 / z); ctx.strokeStyle = "rgba(9, 9, 11, 0.88)"; ctx.stroke();
  ctx.lineWidth = Math.max(0.75, 1.25 / z); ctx.strokeStyle = "#ffffff"; ctx.stroke();
}

function tryDrawRegionPreview(ctx, cx, cy, w, h, cellSize, cfg, opacity, outerShadow, lineW) {
  const lx = ((cx % w) + w) % w, ly = ((cy % h) + h) % h;
  const isBgEraser = state.currentTool === "backgroundEraser", isMagic = state.currentTool === "magicSelect";
  const region = getFloodFillPreviewRegion(lx, ly, w, h, {
    respectSelection: !isBgEraser && !isMagic,
    ignoreTransparent: isBgEraser,
    tolerance: isMagic ? (Number(state.magicTolerance) || 0) : 0,
    contiguous: isMagic ? state.magicContiguous !== false : true,
  });
  if (!region) return false;
  const activeBucketHex =
    !isBgEraser && !isMagic && cfg.fillUseActiveColor !== false && state.currentColorIndex !== 0
      ? state.paletteMap?.[state.currentColorIndex] || null
      : null;
  const regionHex = isBgEraser
    ? (cfg.bgEraserPreviewColor || "#fb718544")
    : isMagic
      ? (cfg.magicPreviewColor || "#f472b644")
      : (activeBucketHex || cfg.fillPreviewColor || "#38bdf838");
  const activeFillAlpha = Math.max(0.1, Math.min(1, Number(cfg.activeColorAlpha ?? 0.75) || 0.75));
  const fillRgba = activeBucketHex ? hexToRgba(activeBucketHex, activeFillAlpha) : hexToRgba(regionHex, 1);
  const strokeRgba = hexToRgba(regionHex, Math.max(0.65, opacity));
  const tileBaseX = Math.floor(cx / w) * w;
  const tileBaseY = Math.floor(cy / h) * h;

  ctx.save();
  drawRegionMaskOverlay(ctx, tileBaseX, tileBaseY, region, cellSize, strokeRgba, fillRgba, outerShadow, lineW);
  if (!isBgEraser && !isMagic && isSymmetryActive()) {
    const symPts = getSymmetryPoints(lx, ly, w, h);
    const covered = [region.mask];
    ctx.globalAlpha = 0.65;
    for (let i = 1; i < symPts.length; i++) {
      const [sx, sy] = symPts[i];
      if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
      const flat = sy * w + sx;
      let alreadyCovered = false;
      for (let c = 0; c < covered.length; c++) {
        if (covered[c][flat]) { alreadyCovered = true; break; }
      }
      if (alreadyCovered) continue;
      const symRegion = getFloodFillPreviewRegion(sx, sy, w, h, { respectSelection: true, skipCache: true });
      if (!symRegion) continue;
      covered.push(symRegion.mask);
      drawRegionMaskOverlay(ctx, tileBaseX, tileBaseY, symRegion, cellSize, strokeRgba, fillRgba, outerShadow, lineW);
    }
  }
  ctx.restore();
  return true;
}

const shapeOffsetsCache = new Map();

function getCachedShapeOffsetsObj(brushSize, effectiveShape) {
  const key = `${brushSize}:${effectiveShape}`;
  let cached = shapeOffsetsCache.get(key);
  if (!cached) {
    cached = getBrushShapeOffsets(brushSize, effectiveShape).map(([dx, dy]) => ({ dx, dy }));
    if (shapeOffsetsCache.size > 64) shapeOffsetsCache.clear();
    shapeOffsetsCache.set(key, cached);
  }
  return cached;
}

/**
 * Dibuja la vista previa precisa del píxel o área de herramienta bajo el cursor (con soporte de simetría).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {number} zoom
 */
export function drawPixelCursorOverlay(ctx, cellSize, zoom) {
  if (!state.showPixelCursor || !state.cursorPos || state.freeTransform || state.isPlaying) {
    clearFillPreviewCache();
    return;
  }
  if (PIXEL_CURSOR_SKIP_TOOLS.has(state.currentTool)) return;
  const activeLayer = state.layers?.[state.activeLayerIndex];
  if (activeLayer?.type === "tilemap" && state.tilemapMode === "tiles") return;

  const cfg = state.pixelCursorConfig || {};
  const wantsRegionPreview = REGION_PREVIEW_TOOLS.has(state.currentTool) && cfg.fillPreview !== false;

  const { w, h } = getGridDims();
  const maxW = w * (state.tiledMode === "x" || state.tiledMode === "both" ? 3 : 1);
  const maxH = h * (state.tiledMode === "y" || state.tiledMode === "both" ? 3 : 1);
  const { x: cx, y: cy } = state.cursorPos;
  if (cx < 0 || cx >= maxW || cy < 0 || cy >= maxH) return;

  const opacity = Math.max(0.2, Math.min(1, Number(cfg.opacity ?? 0.75) || 0.75));
  const baseStrokePx = Math.max(0.75, Math.min(2.5, Number(cfg.lineWidth ?? 1) || 1));
  const isEraser = state.currentTool === "eraser" || state.currentTool === "backgroundEraser";
  const isFilterOrShade = NON_COLOR_BRUSH_TOOLS.has(state.currentTool);
  const activePaintHex =
    !isEraser && !isFilterOrShade && cfg.useActiveColor !== false && state.currentColorIndex !== 0
      ? state.paletteMap?.[state.currentColorIndex] || null
      : null;
  const baseHex = isEraser ? (cfg.eraserColor || "#f87171ee") : (activePaintHex || cfg.color || "#38bdf8ee");
  const strokeColor = hexToRgba(baseHex, opacity);
  const activeFillAlpha = Math.max(0.1, Math.min(1, Number(cfg.activeColorAlpha ?? 0.75) || 0.75));
  const fillAlpha = isEraser ? opacity * 0.14 : activePaintHex ? activeFillAlpha : opacity * 0.1;
  const fillColor = hexToRgba(baseHex, fillAlpha);
  const outerShadow = `rgba(9, 9, 11, ${(opacity * 0.45).toFixed(2)})`;
  const lineW = Math.max(0.5, baseStrokePx / (zoom || 1));
  const shadowPad = Math.max(0.5, 0.75 / (zoom || 1));

  if (wantsRegionPreview && tryDrawRegionPreview(ctx, cx, cy, w, h, cellSize, cfg, opacity, outerShadow, lineW)) return;

  const isBrushTool = BRUSH_FOOTPRINT_TOOLS.has(state.currentTool);
  const customBrush = state.currentTool === "pencil" && state.activeCustomBrushId ? (state.customBrushes || []).find((b) => b.id === state.activeCustomBrushId) : null;
  const customOffsets = customBrush?.pixels?.length ? getCustomBrushFootprintOffsets(customBrush, state.brushSize) : null;
  const brushSize = isBrushTool ? Math.max(1, Math.min(256, Math.round(Number(state.brushSize) || 1))) : 1;
  const brushStart = -Math.floor((brushSize - 1) / 2);
  const activePat =
    isBrushTool && !isEraser && !customOffsets && (state.currentTool === "pencil" || state.currentTool === "line")
      ? state.activeBrushPattern || "solid"
      : "solid";
  const effectiveShape =
    state.currentTool === "spray"
      ? "circle"
      : (state.currentTool === "pencil" && activePat === "solid") || SOLID_SHAPE_ONLY_TOOLS.has(state.currentTool)
        ? state.brushShape || "square"
        : "square";
  const shapeOffsets =
    !customOffsets && isBrushTool && brushSize > 1 && effectiveShape !== "square"
      ? getCachedShapeOffsetsObj(brushSize, effectiveShape)
      : null;
  const hasPattern = activePat !== "solid";
  const areaFillColor = hasPattern ? "transparent" : fillColor;
  const useCustomOriginalColors = Boolean(customOffsets && state.customBrushMode !== "tint");
  const customUniformHex = useCustomOriginalColors && customOffsets ? (customOffsets._uniformHex || null) : null;
  const customStrokeColor = useCustomOriginalColors
    ? hexToRgba(customUniformHex || cfg.color || "#f4f4f5", opacity)
    : strokeColor;

  const getPatternOffsetsAt = (px, py) => {
    const anchorX = state.patternAnchor ? state.patternAnchor.x : px + brushStart;
    const anchorY = state.patternAnchor ? state.patternAnchor.y : py + brushStart;
    const out = [];
    for (let dy = 0; dy < brushSize; dy++) {
      const oy = brushStart + dy;
      for (let dx = 0; dx < brushSize; dx++) {
        const ox = brushStart + dx;
        if (matchesBrushPattern(px + ox, py + oy, activePat, anchorX, anchorY, brushSize)) {
          out.push({ dx: ox, dy: oy });
        }
      }
    }
    return out;
  };

  const drawAt = (px, py, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (customOffsets || shapeOffsets) {
      const perCellAlpha = useCustomOriginalColors ? Math.max(0.75, opacity) : 0;
      const effStroke = customOffsets ? customStrokeColor : strokeColor;
      const effFill = state.currentTool === "spray" ? fillColor : areaFillColor;
      strokeCellsFootprint(ctx, px, py, customOffsets || shapeOffsets, cellSize, effStroke, effFill, outerShadow, lineW, false, perCellAlpha);
    } else if (hasPattern) {
      const rx = Math.floor((px + brushStart) * cellSize), ry = Math.floor((py + brushStart) * cellSize);
      const rw = Math.floor((px + brushStart + brushSize) * cellSize) - rx, rh = Math.floor((py + brushStart + brushSize) * cellSize) - ry;
      const anchorX = state.patternAnchor ? state.patternAnchor.x : px + brushStart;
      const anchorY = state.patternAnchor ? state.patternAnchor.y : py + brushStart;
      const patTile = getHoverPatternTile(ctx, activePat, brushSize, cellSize, strokeColor, fillColor);
      if (patTile) {
        const offX = Math.floor(anchorX * patTile.tileCell);
        const offY = Math.floor(anchorY * patTile.tileCell);
        ctx.save();
        ctx.translate(offX, offY);
        ctx.fillStyle = patTile.pat;
        ctx.fillRect(rx - offX, ry - offY, rw, rh);
        ctx.restore();
        ctx.strokeStyle = outerShadow;
        ctx.lineWidth = lineW + shadowPad;
        ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineW;
        ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
      } else {
        ctx.strokeStyle = hexToRgba(baseHex, opacity * 0.28);
        ctx.lineWidth = Math.max(0.5, lineW * 0.85);
        ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
        if (brushSize <= 32) {
          const patOffsets = getPatternOffsetsAt(px, py);
          if (patOffsets.length) {
            strokeCellsFootprint(ctx, px, py, patOffsets, cellSize, strokeColor, fillColor, outerShadow, lineW);
          }
        }
      }
    } else {
      const rx = Math.floor((px + brushStart) * cellSize), ry = Math.floor((py + brushStart) * cellSize);
      const rw = Math.floor((px + brushStart + brushSize) * cellSize) - rx, rh = Math.floor((py + brushStart + brushSize) * cellSize) - ry;
      ctx.fillStyle = fillColor;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = outerShadow; ctx.lineWidth = lineW + shadowPad; ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
      ctx.strokeStyle = strokeColor; ctx.lineWidth = lineW; ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
      if (brushSize > 1 && alpha === 1 && cfg.showCenterDot !== false) {
        const cx0 = Math.floor(px * cellSize), cy0 = Math.floor(py * cellSize);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(opacity * 0.55).toFixed(2)})`;
        ctx.lineWidth = Math.max(0.5, 0.75 / (zoom || 1));
        ctx.strokeRect(cx0 + 0.5, cy0 + 0.5, Math.max(1, Math.floor((px + 1) * cellSize) - cx0 - 1), Math.max(1, Math.floor((py + 1) * cellSize) - cy0 - 1));
      }
      if (state.currentTool === "eyedropper" && alpha === 1) drawEyedropperBadge(ctx, px, py, rx, ry, rw, rh, w, h, maxW, maxH, cellSize, zoom);
    }
    ctx.restore();
  };

  drawAt(cx, cy, 1);
  if (MIRROR_CURSOR_TOOLS.has(state.currentTool) && isSymmetryActive()) {
    const tileBaseX = Math.floor(cx / w) * w, tileBaseY = Math.floor(cy / h) * h;
    const localX = cx - tileBaseX, localY = cy - tileBaseY;
    const symPts = getSymmetryPoints(localX, localY, w, h);
    for (let i = 1; i < symPts.length; i++) {
      const [sx, sy] = symPts[i];
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        drawAt(tileBaseX + sx, tileBaseY + sy, 0.45);
      }
    }
  }
}
