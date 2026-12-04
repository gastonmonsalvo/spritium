// @ts-check
/**
 * colorWheelCore.js: Matemática pura HSV/RGB/HEX, geometría de la rueda cromática,
 * hit-testing polar/cuadrado y generador de ángulos de armonías sin dependencias del DOM.
 */

/**
 * Convierte HSV (`h: 0..360`, `s: 0..1`, `v: 0..1`) a RGB entero `[r, g, b]` (`0..255`).
 * @param {number} h
 * @param {number} s
 * @param {number} v
 * @returns {[number, number, number]}
 */
export function hsvToRgb(h, s, v) {
  const hh = ((Number(h) % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, Number(s) || 0));
  const vv = Math.max(0, Math.min(1, Number(v) || 0));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) { r1 = c; g1 = x; }
  else if (hh < 120) { r1 = x; g1 = c; }
  else if (hh < 180) { g1 = c; b1 = x; }
  else if (hh < 240) { g1 = x; b1 = c; }
  else if (hh < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

/**
 * Convierte RGB (`0..255`) a HSV `[h (0..360), s (0..1), v (0..1)]`.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {[number, number, number]}
 */
export function rgbToHsv(r, g, b) {
  const r1 = r / 255;
  const g1 = g / 255;
  const b1 = b / 255;
  const max = Math.max(r1, g1, b1);
  const min = Math.min(r1, g1, b1);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r1) h = 60 * (((g1 - b1) / d) % 6);
    else if (max === g1) h = 60 * ((b1 - r1) / d + 2);
    else h = 60 * ((r1 - g1) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

/**
 * Formatea RGBA (`0..255`) a `#RRGGBB` (si `a >= 255`) o `#RRGGBBAA` en mayúsculas.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} [a=255]
 * @returns {string}
 */
export function rgbToHex(r, g, b, a = 255) {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  const base = "#" + ((1 << 24) | (cr << 16) | (cg << 8) | cb).toString(16).slice(1).toUpperCase();
  const alpha = Math.max(0, Math.min(255, Math.round(a)));
  return alpha >= 255 ? base : base + alpha.toString(16).padStart(2, "0").toUpperCase();
}

/**
 * Parsea `#RRGGBB` o `#RRGGBBAA` a `[r, g, b, a]` (`0..255`), o `null` si es inválido.
 * @param {string} hex
 * @returns {[number, number, number, number] | null}
 */
export function hexToRgba(hex) {
  const clean = String(hex || "").replace("#", "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const n = parseInt(clean, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  if (/^[0-9a-fA-F]{8}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const a = parseInt(clean.slice(6, 8), 16);
    return [r, g, b, a];
  }
  return null;
}

/**
 * Devuelve los ángulos normalizados (`0..360`) de una armonía cromática a partir de `baseH`.
 * @param {number} baseH
 * @param {string} mode
 * @returns {number[]}
 */
export function getHarmonyAngles(baseH, mode) {
  const norm = (a) => ((a % 360) + 360) % 360;
  switch (mode) {
    case "complementary":
      return [norm(baseH), norm(baseH + 180)];
    case "analogous":
      return [norm(baseH - 30), norm(baseH), norm(baseH + 30)];
    case "triad":
      return [norm(baseH), norm(baseH + 120), norm(baseH + 240)];
    case "split":
      return [norm(baseH), norm(baseH + 150), norm(baseH + 210)];
    case "tetrad":
      return [norm(baseH), norm(baseH + 90), norm(baseH + 180), norm(baseH + 270)];
    default:
      return [norm(baseH)];
  }
}

/**
 * Calcula los radios del anillo de matiz y el semiancho del cuadrado SV para un canvas cuadrado de lado `size`.
 * @param {number} size
 * @returns {{ cx: number, cy: number, outerR: number, innerR: number, boxHalf: number }}
 */
export function getWheelGeometry(size) {
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.46;
  const innerR = size * 0.38;
  const boxHalf = Math.floor((innerR - 9) / Math.SQRT2);
  return { cx, cy, outerR, innerR, boxHalf };
}

/**
 * Determina si una coordenada `(x, y)` del canvas cae en el anillo de Hue (`"ring"`), el cuadrado SV (`"box"`) o fuera (`null`).
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @returns {"ring" | "box" | null}
 */
export function hitTestColorWheel(x, y, size) {
  const { cx, cy, outerR, innerR, boxHalf } = getWheelGeometry(size);
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist >= innerR - 4 && dist <= outerR + 6) return "ring";
  if (Math.abs(dx) <= boxHalf + 4 && Math.abs(dy) <= boxHalf + 4) return "box";
  return null;
}

/**
 * Calcula el nuevo estado `{ h, s, v }` al arrastrar sobre una zona `"ring"` o `"box"` de la rueda.
 * @param {{ x: number, y: number, size: number, zone: "ring" | "box", currentH: number, currentS: number, currentV: number }} params
 * @returns {{ h: number, s: number, v: number }}
 */
export function computeWheelPickFromPoint({ x, y, size, zone, currentH, currentS, currentV }) {
  const { cx, cy, boxHalf } = getWheelGeometry(size);
  if (zone === "ring") {
    let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return { h: deg, s: currentS, v: currentV };
  }
  const bw = Math.max(1, boxHalf * 2);
  const s = Math.max(0, Math.min(1, (x - (cx - boxHalf)) / bw));
  const v = Math.max(0, Math.min(1, 1 - (y - (cy - boxHalf)) / bw));
  return { h: currentH, s, v };
}
