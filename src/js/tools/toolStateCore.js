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

export const TOOL_MIN_BRUSH_SIZE = {
  spray: 3,
  blur: 3,
  jumble: 3,
};

export const PATTERN_MIN_BRUSH_SIZE = {
  checker: 2,
  diag: 2,
  dots: 2,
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
 * Clampea el grosor de pincel al rango `[minSize, 256]`.
 * @param {number} size
 * @param {number} [minSize=1]
 * @returns {number}
 */
export function clampBrushSize(size, minSize = 1) {
  return Math.max(minSize, Math.min(256, Math.round(Number(size) || minSize)));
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
