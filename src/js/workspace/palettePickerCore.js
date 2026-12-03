// @ts-check
/**
 * palettePickerCore.js: Lógica pura de clasificación (preset/custom), extracción de swatches
 * y filtrado de tarjetas para el selector visual de paletas. Sin dependencias de DOM.
 */

/**
 * Clasifica una paleta del catálogo en `"custom"` o `"preset"`.
 * @param {string} key
 * @param {Record<string, any> | null | undefined} [entry]
 * @returns {"preset" | "custom"}
 */
export function classifyPaletteEntry(key, entry = null) {
  const k = String(key || "");
  if (k === "original" || k.startsWith("user_") || Boolean(entry?.isCustom || entry?.custom)) {
    return "custom";
  }
  return "preset";
}

/**
 * Extrae los colores visibles de una paleta (excluyendo índice `0` y nulos),
 * ordenados por índice numérico ascendente y acotados a `maxSwatches`.
 * @param {Record<string|number, string|null> | null | undefined} colorsObj
 * @param {number} [maxSwatches=64]
 * @returns {{ swatches: string[], totalCount: number, overflowCount: number }}
 */
export function extractPalettePreviewSwatches(colorsObj, maxSwatches = 64) {
  const cap = Math.max(0, Math.floor(Number(maxSwatches) || 0));
  if (!colorsObj || typeof colorsObj !== "object") {
    return { swatches: [], totalCount: 0, overflowCount: 0 };
  }

  /** @type {Array<[number, string]>} */
  const entries = [];
  for (const [k, v] of Object.entries(colorsObj)) {
    const idx = Number(k);
    if (!Number.isFinite(idx) || idx <= 0) continue;
    if (typeof v !== "string") continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    entries.push([idx, trimmed]);
  }
  entries.sort((a, b) => a[0] - b[0]);

  const totalCount = entries.length;
  const limit = Math.min(totalCount, cap);
  const swatches = new Array(limit);
  for (let i = 0; i < limit; i++) {
    swatches[i] = entries[i][1];
  }
  return {
    swatches,
    totalCount,
    overflowCount: Math.max(0, totalCount - limit),
  };
}

/**
 * Construye los grupos `{ presets, customs }` de tarjetas para el selector visual de paletas,
 * aplicando filtrado opcional por consulta de texto.
 * @param {{
 *   themesCatalog: Record<string, any> | null | undefined,
 *   originalImport?: { paletteMap?: Record<string|number, string|null> } | null,
 *   query?: string,
 *   getName?: (key: string, entry?: any) => string,
 *   getDesc?: (key: string, entry?: any) => string,
 *   maxSwatches?: number,
 * }} params
 * @returns {{
 *   presets: Array<{ key: string, name: string, desc: string, swatches: string[], totalCount: number, overflowCount: number, group: "preset" | "custom" }>,
 *   customs: Array<{ key: string, name: string, desc: string, swatches: string[], totalCount: number, overflowCount: number, group: "preset" | "custom" }>,
 * }}
 */
export function buildPalettePickerGroups({
  themesCatalog,
  originalImport = null,
  query = "",
  getName = (k, e) => e?.name || k,
  getDesc = (_k, e) => e?.desc || "",
  maxSwatches = 64,
}) {
  const q = String(query || "").trim().toLowerCase();
  /** @type {Array<{ key: string, name: string, desc: string, swatches: string[], totalCount: number, overflowCount: number, group: "preset" | "custom" }>} */
  const presets = [];
  /** @type {Array<{ key: string, name: string, desc: string, swatches: string[], totalCount: number, overflowCount: number, group: "preset" | "custom" }>} */
  const customs = [];

  const matchesQuery = (key, name, desc) => {
    if (!q) return true;
    return (
      String(name || "").toLowerCase().includes(q) ||
      String(key || "").toLowerCase().includes(q) ||
      String(desc || "").toLowerCase().includes(q)
    );
  };

  if (originalImport?.paletteMap) {
    const name = getName("original", null);
    const desc = getDesc("original", null);
    if (matchesQuery("original", name, desc)) {
      const { swatches, totalCount, overflowCount } = extractPalettePreviewSwatches(
        originalImport.paletteMap,
        maxSwatches,
      );
      customs.push({
        key: "original",
        name,
        desc,
        swatches,
        totalCount,
        overflowCount,
        group: "custom",
      });
    }
  }

  for (const [key, entry] of Object.entries(themesCatalog || {})) {
    if (!entry || typeof entry !== "object") continue;
    const name = getName(key, entry);
    const desc = getDesc(key, entry);
    if (!matchesQuery(key, name, desc)) continue;
    const colors = entry.colors || entry.palette || {};
    const { swatches, totalCount, overflowCount } = extractPalettePreviewSwatches(colors, maxSwatches);
    const group = classifyPaletteEntry(key, entry);
    const card = { key, name, desc, swatches, totalCount, overflowCount, group };
    if (group === "custom") customs.push(card);
    else presets.push(card);
  }

  return { presets, customs };
}
