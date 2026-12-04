// @ts-check
/**
 * tilemapExportCore.js: Cálculo puro de layout de hoja de tileset y construcción
 * del payload JSON estructurado de Tilemap sin dependencias del DOM ni Canvas 2D.
 */

import { unpackTileEntry } from "../state/TilemapModel.js";

/**
 * Calcula las columnas y filas ideales para empaquetar `tileCount` tiles en un PNG.
 * @param {number} tileCount
 * @returns {{ cols: number, rows: number }}
 */
export function computeTilesetExportGrid(tileCount) {
  const safeCount = Math.max(0, Math.floor(Number(tileCount) || 0));
  if (safeCount === 0) return { cols: 0, rows: 0 };
  const cols = safeCount <= 8 ? safeCount : Math.ceil(Math.sqrt(safeCount));
  const rows = Math.ceil(safeCount / cols);
  return { cols, rows };
}

/**
 * Sanitiza un nombre para construir nombres de archivo seguros.
 * @param {string | null | undefined} name
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeExportSlug(name, fallback) {
  return String(name || fallback).toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
}

/**
 * Construye el payload JSON estructurado (compatible con Tiled/Spritium) para una capa Tilemap.
 * @param {{
 *   layer: { name: string, tileGrid: any[][] },
 *   tileset?: { name?: string, tiles?: any[] } | null,
 *   cols: number,
 *   rows: number,
 *   tileW: number,
 *   tileH: number,
 * }} params
 */
export function buildTilemapJsonPayload({ layer, tileset, cols, rows, tileW, tileH }) {
  const linearData = [];
  const gridDetailed = [];
  for (let ty = 0; ty < rows; ty++) {
    const rowOut = [];
    for (let tx = 0; tx < cols; tx++) {
      const entry = layer.tileGrid[ty]?.[tx] || 0;
      const { tileIndex, flipH, flipV, rot } = unpackTileEntry(entry);
      // En formato Tiled: bits 31=FlipH, 30=FlipV, 29=AntiDiag
      linearData.push(tileIndex);
      rowOut.push({ id: tileIndex, flipH, flipV, rotDeg: rot * 90 });
    }
    gridDetailed.push(rowOut);
  }

  return {
    app: "Spritium",
    type: "tilemap",
    layerName: layer.name,
    tilesetName: tileset?.name || "Tileset",
    tileWidth: tileW,
    tileHeight: tileH,
    cols,
    rows,
    tileCount: tileset?.tiles ? Math.max(0, tileset.tiles.length - 1) : 0,
    data: linearData,
    grid: gridDetailed,
  };
}
