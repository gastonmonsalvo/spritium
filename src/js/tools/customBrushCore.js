/**
 * customBrushCore.js: Lógica pura de captura, normalización, selección, serialización y parseo de pinceles personalizados.
 */

export const CUSTOM_BRUSHES_KEY = "spritium_custom_brushes_v1";

export const BUILTIN_BRUSH_PATTERNS = [
  { id: "solid", labelKey: "brush.pat_solid", titleKey: "brush.pat_solid_title" },
  { id: "checker", labelKey: "brush.pat_checker", titleKey: "brush.pat_checker_title" },
  { id: "diag", labelKey: "brush.pat_diag", titleKey: "brush.pat_diag_title" },
  { id: "dots", labelKey: "brush.pat_dots", titleKey: "brush.pat_dots_title" },
];

export const VALID_BRUSH_SHAPES = Object.freeze(["square", "circle", "line", "lineV"]);

const BRUSH_SHAPE_OFFSETS_CACHE = new Map();
const SINGLE_PIXEL_OFFSET = Object.freeze([Object.freeze([0, 0])]);

/**
 * Calcula los offsets `[dx, dy]` de la punta del pincel estándar según tamaño y forma (`square`, `circle`, `line`, `lineV`).
 * El resultado se memoiza e inmuta para evitar reasignaciones en el loop caliente de dibujo y filtros.
 * @param {number} brushSize
 * @param {"square" | "circle" | "line" | "lineV" | string} [brushShape="square"]
 * @returns {ReadonlyArray<readonly [number, number]>}
 */
export function getBrushShapeOffsets(brushSize, brushShape = "square") {
  const size = Math.max(1, Math.min(256, Math.round(Number(brushSize) || 1)));
  if (size <= 1) return SINGLE_PIXEL_OFFSET;
  const shape =
    brushShape === "lineV" ? "lineV"
    : brushShape === "line" ? "line"
    : brushShape === "circle" ? "circle"
    : "square";
  const cacheKey = `${size}:${shape}`;
  const cached = BRUSH_SHAPE_OFFSETS_CACHE.get(cacheKey);
  if (cached) return cached;

  const start = -Math.floor((size - 1) / 2);
  const end = start + size - 1;
  /** @type {Array<readonly [number, number]>} */
  const out = [];

  if (shape === "line") {
    for (let dx = start; dx <= end; dx++) out.push(Object.freeze([dx, 0]));
  } else if (shape === "lineV") {
    for (let dy = start; dy <= end; dy++) out.push(Object.freeze([0, dy]));
  } else if (shape === "circle" && size >= 3) {
    const c = (start + end) / 2;
    const r = size / 2 - 0.22;
    const rSq = r * r;
    for (let dy = start; dy <= end; dy++) {
      for (let dx = start; dx <= end; dx++) {
        if ((dx - c) * (dx - c) + (dy - c) * (dy - c) <= rSq) {
          out.push(Object.freeze([dx, dy]));
        }
      }
    }
  } else {
    for (let dy = start; dy <= end; dy++) {
      for (let dx = start; dx <= end; dx++) out.push(Object.freeze([dx, dy]));
    }
  }

  const frozen = Object.freeze(out);
  BRUSH_SHAPE_OFFSETS_CACHE.set(cacheKey, frozen);
  return frozen;
}

/**
 * Determina si la coordenada de lienzo `(x, y)` pertenece al patrón de pincel activo.
 * Cuando se pasa `(anchorX, anchorY, brushSize)`, la fase queda anclada a la esquina
 * superior-izquierda del trazo inicial para evitar desfases al mover el cursor.
 * @param {number} x
 * @param {number} y
 * @param {string} [pattern]
 * @param {number} [anchorX=0]
 * @param {number} [anchorY=0]
 * @param {number} [brushSize=1]
 * @returns {boolean}
 */
export function matchesBrushPattern(x, y, pattern, anchorX = 0, anchorY = 0, brushSize = 1) {
  if (!pattern || pattern === "solid") return true;
  const ux = x - anchorX;
  const uy = y - anchorY;
  if (pattern === "checker") return ((ux + uy) & 1) === 0;
  if (pattern === "diag") {
    const shift = Math.max(0, Math.round(Number(brushSize) || 1) - 1);
    return (((ux + uy - shift) % 3) + 3) % 3 === 0;
  }
  if (pattern === "diag2") return (((ux - uy) % 3) + 3) % 3 === 0;
  if (pattern === "dots") return (ux & 1) === 0 && (uy & 1) === 0;
  return true;
}

/**
 * Normaliza la lista de pinceles persistida.
 * @param {any} parsed
 * @returns {any[]}
 */
export function normalizeCustomBrushesList(parsed) {
  return Array.isArray(parsed) ? parsed : [];
}

/**
 * Busca el pincel personalizado activo por ID dentro de la lista.
 * @param {Array<{ id: string }>} customBrushes
 * @param {string | null | undefined} activeCustomBrushId
 */
export function findActiveCustomBrush(customBrushes, activeCustomBrushId) {
  if (!activeCustomBrushId) return null;
  return (customBrushes || []).find((b) => b.id === activeCustomBrushId) || null;
}

/**
 * Alterna la selección de un pincel personalizado devolviendo el próximo estado de selección.
 * @param {string | null | undefined} activeCustomBrushId
 * @param {string} brushId
 */
export function toggleCustomBrushSelection(activeCustomBrushId, brushId) {
  if (activeCustomBrushId === brushId) {
    return { activeCustomBrushId: null };
  }
  return {
    activeCustomBrushId: brushId,
    activeBrushPattern: "solid",
    customBrushMode: "color",
  };
}

/**
 * Alterna el modo de color del pincel personalizado entre `"color"` y `"tint"`.
 * @param {string} currentMode
 * @returns {"color" | "tint"}
 */
export function toggleBrushColorModeValue(currentMode) {
  return currentMode === "color" ? "tint" : "color";
}

/**
 * Calcula el tamaño nativo 1:1 en px del pincel personalizado.
 * @param {{ w?: number, h?: number }|null|undefined} brush
 * @returns {number}
 */
export function getBrushNativeSize(brush) {
  return Math.max(1, Math.round(Math.max(brush?.w || 1, brush?.h || 1)));
}

/**
 * Captura píxeles opacos de una selección en `grid`, recorta el aire transparente y centra sus deltas.
 * @param {{
 *   grid: number[][],
 *   paletteMap: Record<number, string|null>,
 *   selection: { x: number, y: number, w: number, h: number },
 *   dims: { w: number, h: number },
 *   isInsideSelectionFn: (gx: number, gy: number) => boolean,
 *   name: string,
 *   id?: string,
 * }} params
 * @returns {{ id: string, name: string, w: number, h: number, pixels: Array<{ dx: number, dy: number, hex: string }> }|null}
 */
export function extractBrushFromGridSelection({
  grid,
  paletteMap,
  selection,
  dims,
  isInsideSelectionFn,
  name,
  id,
}) {
  if (!selection) return null;
  const { x, y, w, h } = selection;
  const { w: gw, h: gh } = dims;
  const captured = [];
  let minC = Infinity;
  let maxC = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;

  for (let r = 0; r < h; r++) {
    const gy = y + r;
    if (gy < 0 || gy >= gh) continue;
    for (let c = 0; c < w; c++) {
      const gx = x + c;
      if (gx < 0 || gx >= gw) continue;
      if (!isInsideSelectionFn(gx, gy)) continue;
      const idx = grid[gy]?.[gx] ?? 0;
      if (!idx || idx === 0) continue;
      const hex = paletteMap?.[idx] || "#ffffff";
      captured.push({ c, r, hex });
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
  }

  if (captured.length === 0) return null;

  const trimmedW = maxC - minC + 1;
  const trimmedH = maxR - minR + 1;
  const halfW = Math.floor(trimmedW / 2);
  const halfH = Math.floor(trimmedH / 2);
  const pixels = captured.map(({ c, r, hex }) => ({
    dx: c - minC - halfW,
    dy: r - minR - halfH,
    hex,
  }));

  return {
    id: id || `brush_${Date.now()}`,
    name,
    w: trimmedW,
    h: trimmedH,
    pixels,
  };
}

/**
 * Elimina un pincel por ID de la lista y limpia `activeCustomBrushId` si correspondía.
 * @param {Array<{ id: string }>} customBrushes
 * @param {string|null} activeCustomBrushId
 * @param {string} brushId
 * @returns {{ customBrushes: Array<{ id: string }>, activeCustomBrushId: string|null }}
 */
export function removeCustomBrushFromList(customBrushes = [], activeCustomBrushId = null, brushId) {
  return {
    customBrushes: customBrushes.filter((b) => b.id !== brushId),
    activeCustomBrushId: activeCustomBrushId === brushId ? null : activeCustomBrushId,
  };
}

/**
 * Construye el payload JSON exportable `.sbrush.json` o `null` si no hay pinceles.
 * @param {any[]} brushes
 * @returns {{ app: string, type: string, version: number, brushes: any[] }|null}
 */
export function buildCustomBrushesExportPayload(brushes = []) {
  if (!Array.isArray(brushes) || brushes.length === 0) return null;
  return {
    app: "Spritium",
    type: "custom_brushes",
    version: 1,
    brushes,
  };
}

/**
 * Parsea y normaliza el contenido JSON de un archivo `.sbrush.json`.
 * @param {string} jsonText
 * @param {string} [fallbackName="Pincel importado"]
 * @param {() => string} [idFactory]
 * @returns {Array<{ id: string, name: string, w: number, h: number, pixels: any[] }>}
 */
export function parseCustomBrushesPayload(
  jsonText,
  fallbackName = "Pincel importado",
  idFactory = () => `brush_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
) {
  const data = JSON.parse(jsonText);
  const list = Array.isArray(data?.brushes) ? data.brushes : Array.isArray(data) ? data : [];
  const valid = list.filter((b) => b && Array.isArray(b.pixels) && b.pixels.length > 0);
  if (!valid.length) throw new Error("Archivo sin pinceles válidos.");
  return valid.map((b) => ({
    id: idFactory(),
    name: String(b.name || fallbackName).slice(0, 24),
    w: Number(b.w) || 4,
    h: Number(b.h) || 4,
    pixels: b.pixels,
  }));
}
