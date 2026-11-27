// @ts-check
/**
 * themeCore.js: Funciones puras de cálculo de color, contraste del damero,
 * normalización de configuración del fondo de trabajo y escala visual de interfaz.
 */

/**
 * Parsea un color hexadecimal `#rrggbb` o `#rrggbbaa` a `[r, g, b, a]`.
 * @param {string | null | undefined} hex
 * @returns {[number, number, number, number] | null}
 */
export function parseHexRgba(hex) {
  const clean = String(hex || "").trim().replace("#", "");
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const n = parseInt(clean, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  if (/^[0-9a-f]{8}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      parseInt(clean.slice(6, 8), 16),
    ];
  }
  return null;
}

/**
 * Clampea y redondea un canal RGB al rango `[0, 255]`.
 * @param {number} n
 * @returns {number}
 */
export function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Convierte componentes RGB `[0..255]` a `#rrggbb`.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
export function rgbToHex6(r, g, b) {
  return `#${((1 << 24) | (clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b)).toString(16).slice(1)}`;
}

/**
 * Normaliza un color hex a `#rrggbb` o `null` si es inválido.
 * @param {string | null | undefined} color
 * @returns {string | null}
 */
export function normalizeCanvasBgColor(color) {
  const parsed = parseHexRgba(color);
  return parsed ? rgbToHex6(parsed[0], parsed[1], parsed[2]) : null;
}

/**
 * Normaliza la escala de UI al conjunto válido `"compact" | "medium" | "large"`.
 * @param {string} scale
 * @returns {"compact" | "medium" | "large"}
 */
export function normalizeUiScale(scale) {
  return scale === "medium" || scale === "large" ? scale : "compact";
}

/**
 * Calcula los colores del damero/fondo de trabajo, luminancia y cambio de polaridad.
 * @param {{
 *   percent: number,
 *   color?: string | null,
 *   checker?: boolean,
 *   isLight?: boolean,
 *   checkerContrast?: number,
 *   prevLightness?: number,
 * }} params
 */
export function computeCanvasBgVisuals({
  percent,
  color = null,
  checker = true,
  isLight = false,
  checkerContrast = 14,
  prevLightness = 0.15,
}) {
  const val = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const rgba = parseHexRgba(color);
  const useChecker = checker !== false;
  const checkerDelta = Math.max(4, Math.min(64, Math.round(Number(checkerContrast ?? 14) || 14)));

  /** @type {[number, number, number]} */
  let c1;
  /** @type {[number, number, number]} */
  let c2;
  let clearBodyInline = false;

  if (!rgba) {
    if (isLight && val === 92 && useChecker && checkerDelta === 14) {
      // Mantiene exactamente el damero crema cálido definido en body.theme-light (#DDD3C1 / #EAE2D3)
      c1 = [221, 211, 193];
      c2 = [234, 226, 211];
      clearBodyInline = true;
    } else if (isLight) {
      const t = val / 100;
      const base = Math.round(24 + t * 214);
      c1 = [base, clampByte(base - 8), clampByte(base - 22)];
      const dir = val > 50 && c1[0] - checkerDelta >= 0 ? -checkerDelta : checkerDelta;
      c2 = useChecker
        ? [clampByte(c1[0] + dir), clampByte(c1[1] + dir), clampByte(c1[2] + dir)]
        : [...c1];
    } else {
      const base = Math.round(20 + (val / 100) * 224);
      const alt = useChecker ? clampByte(base + (val > 50 ? -checkerDelta : checkerDelta)) : base;
      c1 = [base, base, clampByte(base + 3)];
      c2 = [alt, alt, clampByte(alt + 4)];
    }
  } else {
    const baseRgb = isLight ? [221, 211, 193] : [38, 38, 41];
    const altRgb = useChecker ? (isLight ? [234, 226, 211] : [48, 48, 52]) : baseRgb;
    const alpha = val / 100;
    const blend = (g, ch) => clampByte(g * (1 - alpha) + ch * alpha);
    const r1 = blend(baseRgb[0], rgba[0]);
    const g1 = blend(baseRgb[1], rgba[1]);
    const b1 = blend(baseRgb[2], rgba[2]);
    c1 = [r1, g1, b1];
    if (useChecker) {
      const lum = (0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1) / 255;
      const shift = lum > 0.5 ? -checkerDelta : checkerDelta;
      c2 = [
        blend(altRgb[0], clampByte(rgba[0] + shift)),
        blend(altRgb[1], clampByte(rgba[1] + shift)),
        blend(altRgb[2], clampByte(rgba[2] + shift)),
      ];
    } else {
      c2 = [...c1];
    }
  }

  const prev = typeof prevLightness === "number" ? prevLightness : 0.15;
  const avgR = (c1[0] + c2[0]) / 2;
  const avgG = (c1[1] + c2[1]) / 2;
  const avgB = (c1[2] + c2[2]) / 2;
  const nextLightness = (0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB) / 255;
  const polarityFlipped = (prev >= 0.5) !== (nextLightness >= 0.5);
  const swatchCss = rgba
    ? `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${(val / 100).toFixed(2)})`
    : `rgb(${c1[0]}, ${c1[1]}, ${c1[2]})`;

  return {
    val,
    rgba,
    useChecker,
    c1,
    c2,
    clearBodyInline,
    nextLightness,
    polarityFlipped,
    swatchCss,
  };
}
