// @ts-check
/**
 * tilemapExporter.js: Exportadores puros de Tileset PNG y Tilemap JSON (formato compatible con Tiled).
 * Separado de tilemap.js para mantener cohesión (SRP) y grafo de dependencias acíclico.
 */

import { state, notify } from "../core/state.js";
import { parseColorToRgba } from "../core/color.js";
import {
  getTilesetById,
  getActiveTileset,
  getActiveTilemapLayer,
  getTileGridDims,
  ensureLayerTileGridDimensions,
} from "../state/TilemapModel.js";
import {
  computeTilesetExportGrid,
  sanitizeExportSlug,
  buildTilemapJsonPayload,
} from "./tilemapExportCore.js";

export {
  computeTilesetExportGrid,
  sanitizeExportSlug,
  buildTilemapJsonPayload,
} from "./tilemapExportCore.js";

/**
 * Exporta el Tileset activo como una hoja PNG empaquetada en grilla.
 */
export function exportActiveTilesetPng() {
  const ts = getActiveTileset();
  if (!ts || ts.tiles.length <= 1) {
    notify("status:show", { message: { key: "log.tm_no_tiles" }, isError: true });
    return;
  }
  const tileCount = ts.tiles.length - 1;
  const { cols, rows } = computeTilesetExportGrid(tileCount);
  const canvas = document.createElement("canvas");
  canvas.width = cols * ts.tileWidth;
  canvas.height = rows * ts.tileHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const imgData = ctx.createImageData(canvas.width, canvas.height);

  for (let i = 1; i <= tileCount; i++) {
    const tObj = ts.tiles[i];
    if (!tObj?.grid) continue;
    const tx = (i - 1) % cols;
    const ty = Math.floor((i - 1) / cols);
    const ox = tx * ts.tileWidth;
    const oy = ty * ts.tileHeight;
    for (let py = 0; py < ts.tileHeight; py++) {
      for (let px = 0; px < ts.tileWidth; px++) {
        const cIdx = tObj.grid[py]?.[px] || 0;
        if (!cIdx) continue;
        const rgba = parseColorToRgba(state.paletteMap?.[cIdx]);
        if (!rgba) continue;
        const off = ((oy + py) * canvas.width + (ox + px)) * 4;
        imgData.data[off] = rgba[0];
        imgData.data[off + 1] = rgba[1];
        imgData.data[off + 2] = rgba[2];
        imgData.data[off + 3] = rgba[3];
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const assetEl = /** @type {HTMLInputElement|null} */ (document.getElementById("assetName"));
  const proj = assetEl?.value.trim() || "spritium";
  const safeTs = sanitizeExportSlug(ts.name, "tileset");
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${proj}_${safeTs}_tileset.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("status:show", { message: { key: "log.tm_ts_exported", params: { count: tileCount, w: canvas.width, h: canvas.height } } });
  }, "image/png");
}

/**
 * Exporta la capa Tilemap activa en formato JSON estructurado (con arreglo lineal y matriz detallada).
 */
export function exportActiveTilemapJson() {
  const layer = getActiveTilemapLayer();
  if (!layer) {
    notify("status:show", { message: { key: "log.tm_need_layer" }, isError: true });
    return;
  }
  const ts = getTilesetById(layer.tilesetId);
  const { cols, rows, tileW, tileH } = getTileGridDims(layer);
  ensureLayerTileGridDimensions(layer);

  const payload = buildTilemapJsonPayload({ layer, tileset: ts, cols, rows, tileW, tileH });

  const assetEl = /** @type {HTMLInputElement|null} */ (document.getElementById("assetName"));
  const proj = assetEl?.value.trim() || "spritium";
  const safeLayer = sanitizeExportSlug(layer.name, "tilemap");
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${proj}_${safeLayer}_tilemap.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("status:show", { message: { key: "log.tm_json_exported", params: { cols, rows } } });
}
