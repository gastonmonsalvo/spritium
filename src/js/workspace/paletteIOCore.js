// @ts-check
/**
 * paletteIOCore.js: Lógica pura de normalización de nombres/claves de paletas, extracción de colores usados
 * y parsing de entradas HEX/RGBA del mezclador de color sin dependencias del DOM.
 */

/**
 * Convierte un nombre arbitrario de paleta en un slug seguro para nombre de archivo.
 * @param {string} name
 * @param {string} [fallback="palette"]
 * @returns {string}
 */
export function buildPaletteSlug(name, fallback = "palette") {
  const slug = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || fallback;
}

/**
 * Genera una clave única para el catálogo de paletas del usuario (`prefix_slug_suffix`).
 * @param {string} prefix
 * @param {string} name
 * @param {string} suffix
 * @returns {string}
 */
export function buildPaletteCatalogKey(prefix, name, suffix) {
  const safePrefix = String(prefix || "custom").replace(/[^a-z0-9_]/gi, "");
  const slug = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
  const safeSuffix = String(suffix || "0000");
  return `${safePrefix}_${slug}_${safeSuffix}`;
}

/**
 * Construye un `paletteMap` (`{ 0: null, 1: "#...", ... }`) sembrado únicamente con los colores
 * efectivamente pintados en las capas entregadas, preservando orden de aparición sin duplicados.
 * @param {Array<{ grid?: number[][] }>} layers
 * @param {Record<number, string | null>} paletteMap
 * @returns {Record<number, string | null>}
 */
export function extractUsedColorsPaletteMap(layers, paletteMap) {
  /** @type {Record<number, string | null>} */
  const colors = { 0: null };
  if (!Array.isArray(layers) || !paletteMap) return colors;

  const seen = new Set();
  let nextIdx = 1;
  for (let li = 0; li < layers.length; li++) {
    const grid = layers[li]?.grid;
    if (!Array.isArray(grid)) continue;
    for (let y = 0; y < grid.length; y++) {
      const row = grid[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x++) {
        const v = row[x];
        if (!v || v === 0) continue;
        const rawHex = paletteMap[v];
        if (!rawHex) continue;
        const hex = String(rawHex).toLowerCase();
        if (!seen.has(hex)) {
          seen.add(hex);
          colors[nextIdx++] = hex;
        }
      }
    }
  }
  return colors;
}

/**
 * Parsea una cadena de entrada HEX (`#RRGGBB`, `RRGGBB`, `#RRGGBBAA` o `RRGGBBAA`) del mezclador de color.
 * Devuelve `{ rgbHex, alpha }` o `null` si el formato es inválido.
 * @param {string} raw
 * @returns {{ rgbHex: string, alpha: number } | null}
 */
export function parseHexMixerInput(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  const norm = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (/^#[0-9a-fA-F]{6}$/.test(norm)) {
    return { rgbHex: norm.toLowerCase(), alpha: 255 };
  }
  if (/^#[0-9a-fA-F]{8}$/.test(norm)) {
    return {
      rgbHex: norm.slice(0, 7).toLowerCase(),
      alpha: parseInt(norm.slice(7, 9), 16),
    };
  }
  return null;
}
