// @ts-check
/**
 * toolStateCore.js: Reglas puras de configuración de herramientas, grosores mínimos,
 * clamping y validadores de modos/estilos de trazo sin dependencias del DOM.
 */

export const TILEMAP_PLACE_TOOLS = new Set([
  "pencil",
  "eraser",
  "bucket",
  "eyedropper",
  "line",
  "rect",
  "circle",
  "triangle",
  "polygon",
  "contour",
]);

export const BRUSH_SIZE_TOOLS = new Set([
  "pencil",
  "eraser",
  "shading",
  "line",
  "rect",
  "circle",
  "triangle",
  "polygon",
  "contour",
  "blur",
  "jumble",
  "noise",
  "spray",
]);

export const SOLID_SHAPE_ONLY_TOOLS = new Set(["blur", "jumble", "noise", "shading"]);

export const LINE_STYLE_TOOLS = new Set(["line", "rect", "circle", "triangle", "polygon"]);

export const HARD_MAX_BRUSH_SIZE = 256;

export const TOOL_MIN_BRUSH_SIZE = {
  spray: 3,
  blur: 3,
  jumble: 3,
};

export const PATTERN_MIN_BRUSH_SIZE = {
  checker: 2,
  diag: 2,
  diag2: 2,
  dots: 3,
};

export const TOOL_BUTTON_IDS = {
  pencil: "toolPencil",
  line: "toolLine",
  rect: "toolShapes",
  circle: "toolShapes",
  triangle: "toolShapes",
  polygon: "toolPolyGroup",
  contour: "toolPolyGroup",
  blur: "toolFilterBrush",
  jumble: "toolFilterBrush",
  noise: "toolFilterBrush",
  spray: "toolPencil",
  move: "toolMove",
  pan: "toolPan",
  zoom: "toolZoom",
  shading: "toolShading",
  bucket: "toolBucket",
  eyedropper: "toolEyedropper",
  eraser: "toolEraser",
  select: "toolSelect",
  ellipseSelect: "toolSelect",
  triangleSelect: "toolSelect",
  lasso: "toolLasso",
  magicSelect: "toolMagicSelect",
  backgroundEraser: "toolBackgroundEraser",
};

/**
 * Calcula el grosor mínimo (en px) permitido para la herramienta y patrón activos.
 * @param {{ currentTool?: string, activeCustomBrushId?: string | null, activeBrushPattern?: string }} params
 * @returns {number}
 */
export function computeMinBrushSize({ currentTool, activeCustomBrushId, activeBrushPattern }) {
  const toolMin = (currentTool && TOOL_MIN_BRUSH_SIZE[currentTool]) || 1;
  const usesPattern = !activeCustomBrushId && (currentTool === "pencil" || currentTool === "line");
  const patternMin = usesPattern && activeBrushPattern ? PATTERN_MIN_BRUSH_SIZE[activeBrushPattern] || 1 : 1;
  return Math.max(toolMin, patternMin);
}

/**
 * Devuelve el salto de grosor (`1` normal, `2` sólo impares para `dots`).
 * @param {{ currentTool?: string, activeCustomBrushId?: string | null, activeBrushPattern?: string }} params
 * @returns {1 | 2}
 */
export function computeBrushSizeStep({ currentTool, activeCustomBrushId, activeBrushPattern }) {
  const usesPattern = !activeCustomBrushId && (currentTool === "pencil" || currentTool === "line");
  return usesPattern && activeBrushPattern === "dots" ? 2 : 1;
}

/**
 * Calcula el grosor máximo (en px) adaptado al lado corto del lienzo activo (`min(256, min(w, h))`).
 * @param {{ gridW?: number, gridH?: number, minSize?: number, step?: number }} [params]
 * @returns {number}
 */
export function computeMaxBrushSize({ gridW = 64, gridH = gridW, minSize = 1, step = 1 } = {}) {
  const minBound = Math.max(1, Math.round(Number(minSize) || 1));
  const w = Math.max(1, Math.round(Number(gridW) || 64));
  const h = Math.max(1, Math.round(Number(gridH) || w));
  let maxVal = Math.max(minBound, Math.min(HARD_MAX_BRUSH_SIZE, Math.min(w, h)));
  if (step === 2 && (maxVal & 1) === 0) {
    maxVal = Math.max(minBound, maxVal - 1);
  }
  return maxVal;
}

/**
 * Clampea el grosor de pincel al rango `[minSize, maxSize]` (o impares cuando `step === 2`).
 * @param {number} size
 * @param {number} [minSize=1]
 * @param {number} [step=1]
 * @param {number | null} [prevSize=null]
 * @param {number} [maxSize=HARD_MAX_BRUSH_SIZE]
 * @returns {number}
 */
export function clampBrushSize(size, minSize = 1, step = 1, prevSize = null, maxSize = HARD_MAX_BRUSH_SIZE) {
  const rawMax = Math.max(minSize, Math.min(HARD_MAX_BRUSH_SIZE, Math.round(Number(maxSize) || HARD_MAX_BRUSH_SIZE)));
  const maxVal = step === 2 && (rawMax & 1) === 0 ? Math.max(minSize, rawMax - 1) : rawMax;
  let n = Math.max(minSize, Math.min(maxVal, Math.round(Number(size) || minSize)));
  if (step === 2 && (n & 1) === 0) {
    if (prevSize !== null && n < prevSize) {
      n = Math.max(minSize, n - 1);
    } else {
      n = Math.min(maxVal, n + 1);
    }
  }
  return n;
}

/**
 * Normaliza el modo de línea a `"curve" | "straight"`.
 * @param {string} mode
 * @returns {"curve" | "straight"}
 */
export function normalizeLineMode(mode) {
  return mode === "curve" ? "curve" : "straight";
}

/**
 * Clampea la cantidad de puntos de control Bézier al rango `[1, 3]`.
 * @param {number} count
 * @returns {number}
 */
export function clampCurveControlPoints(count) {
  return Math.max(1, Math.min(3, Math.round(Number(count) || 1)));
}

/**
 * Normaliza el modo del pincel de ruido a `"monochrome" | "rgb" | "grayscale"`.
 * @param {string} mode
 * @returns {"monochrome" | "rgb" | "grayscale"}
 */
export function normalizeNoiseBrushMode(mode) {
  return mode === "rgb" || mode === "grayscale" ? mode : "monochrome";
}

/**
 * Normaliza el patrón de trazo de línea a `"solid" | "dotted" | "dashed" | "dashdot"`.
 * @param {string} style
 * @returns {"solid" | "dotted" | "dashed" | "dashdot"}
 */
export function normalizeLineStyle(style) {
  return style === "dotted" || style === "dashed" || style === "dashdot" ? style : "solid";
}
