// @ts-check
/**
 * hueShiftCore.js: Motor matemático puro para generación de rampas de Hue Shifting
 * (sombras frías / luces cálidas con pasos configurables, multiplicador y dirección).
 * Sin dependencias de DOM ni estado global.
 */

import { parseColorToRgb } from "../core/color.js";

export const HUE_SHIFT_CONFIG_KEY = "spritium_hueshift_cfg_v1";
export const HUE_SHIFT_VISIBLE_KEY = "spritium_hueshift_visible_v1";

export const DEFAULT_HUE_SHIFT_CONFIG = Object.freeze({
  locked: false,
  lockedHex: null,
  dark: Object.freeze({
    hue: 10,
    sat: 10,
    light: 15,
    hueDir: -1,
    satDir: 1,
    lightDir: -1,
    multiplier: 1,
    steps: 3,
  }),
  light: Object.freeze({
    hue: 10,
    sat: 10,
    light: 15,
    hueDir: 1,
    satDir: -1,
    lightDir: 1,
    multiplier: 2,
    steps: 2,
  }),
});

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : n > max ? max : n;
}

function normalizeDir(v, fallback) {
  if (v === 1 || v === -1) return v;
  const n = Number(v);
  if (n > 0) return 1;
  if (n < 0) return -1;
  return fallback;
}

/**
 * Convierte sRGB `[0..255]` a HSL `[h (0..360), s (0..100), l (0..100)]`.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {[number, number, number]}
 */
export function rgbToHsl(r, g, b) {
  const rn = clampNum(r, 0, 255, 0) / 255;
  const gn = clampNum(g, 0, 255, 0) / 255;
  const bn = clampNum(b, 0, 255, 0) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return [((h % 360) + 360) % 360, s * 100, l * 100];
}

/**
 * Convierte HSL `[h (0..360), s (0..100), l (0..100)]` a sRGB entero `[0..255]`.
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {[number, number, number]}
 */
export function hslToRgb(h, s, l) {
  const hn = (((Number(h) || 0) % 360) + 360) % 360;
  const sn = clampNum(s, 0, 100, 0) / 100;
  const ln = clampNum(l, 0, 100, 0) / 100;

  if (sn <= 1e-6) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return [
    Math.max(0, Math.min(255, Math.round((r1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((g1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((b1 + m) * 255))),
  ];
}

/**
 * Formatea sRGB entero `[0..255]` a hex `#rrggbb` en minúsculas.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
export function rgbToHex(r, g, b) {
  const cr = Math.max(0, Math.min(255, Math.round(Number(r) || 0)));
  const cg = Math.max(0, Math.min(255, Math.round(Number(g) || 0)));
  const cb = Math.max(0, Math.min(255, Math.round(Number(b) || 0)));
  return `#${((1 << 24) | (cr << 16) | (cg << 8) | cb).toString(16).slice(1)}`;
}

function normalizeBranch(raw, def) {
  const b = raw && typeof raw === "object" ? raw : {};
  return {
    hue: clampNum(b.hue, 0, 180, def.hue),
    sat: clampNum(b.sat, 0, 100, def.sat),
    light: clampNum(b.light, 0, 100, def.light),
    hueDir: normalizeDir(b.hueDir, def.hueDir),
    satDir: normalizeDir(b.satDir, def.satDir),
    lightDir: normalizeDir(b.lightDir, def.lightDir),
    multiplier: clampNum(b.multiplier, 0.5, 5, def.multiplier),
    steps: Math.round(clampNum(b.steps, 1, 5, def.steps)),
  };
}

/**
 * Sanitiza y normaliza una configuración de Hue Shift aplicando rangos seguros y defaults.
 * @param {Record<string, any> | null | undefined} raw
 */
export function normalizeHueShiftConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const lockedHex =
    typeof src.lockedHex === "string" && parseColorToRgb(src.lockedHex) ? src.lockedHex : null;
  return {
    locked: Boolean(src.locked),
    lockedHex,
    dark: normalizeBranch(src.dark, DEFAULT_HUE_SHIFT_CONFIG.dark),
    light: normalizeBranch(src.light, DEFAULT_HUE_SHIFT_CONFIG.light),
  };
}

/**
 * Genera la rampa ordenada de Hue Shift `[oscuros..., base, claros...]` a partir de un color base.
 * @param {string | null | undefined} baseHex
 * @param {Record<string, any> | null | undefined} [config]
 * @returns {Array<{ hex: string, role: "dark" | "base" | "light", stepIndex: number, isBase: boolean }>}
 */
export function computeHueShiftRamp(baseHex, config = DEFAULT_HUE_SHIFT_CONFIG) {
  const cfg = normalizeHueShiftConfig(config);
  const rgb = parseColorToRgb(baseHex || "") || [85, 34, 221];
  const baseNormalized = rgbToHex(rgb[0], rgb[1], rgb[2]);
  const [baseH, baseS, baseL] = rgbToHsl(rgb[0], rgb[1], rgb[2]);

  /** @type {Array<{ hex: string, role: "dark" | "base" | "light", stepIndex: number, isBase: boolean }>} */
  const ramp = [];

  for (let i = cfg.dark.steps; i >= 1; i--) {
    const h = ((baseH + cfg.dark.hue * cfg.dark.multiplier * cfg.dark.hueDir * i) % 360 + 360) % 360;
    const s = clampNum(baseS + cfg.dark.sat * cfg.dark.multiplier * cfg.dark.satDir * i, 0, 100, baseS);
    const l = clampNum(baseL + cfg.dark.light * cfg.dark.multiplier * cfg.dark.lightDir * i, 0, 100, baseL);
    const [r, g, b] = hslToRgb(h, s, l);
    ramp.push({ hex: rgbToHex(r, g, b), role: "dark", stepIndex: i, isBase: false });
  }

  ramp.push({ hex: baseNormalized, role: "base", stepIndex: 0, isBase: true });

  for (let i = 1; i <= cfg.light.steps; i++) {
    const h = ((baseH + cfg.light.hue * cfg.light.multiplier * cfg.light.hueDir * i) % 360 + 360) % 360;
    const s = clampNum(baseS + cfg.light.sat * cfg.light.multiplier * cfg.light.satDir * i, 0, 100, baseS);
    const l = clampNum(baseL + cfg.light.light * cfg.light.multiplier * cfg.light.lightDir * i, 0, 100, baseL);
    const [r, g, b] = hslToRgb(h, s, l);
    ramp.push({ hex: rgbToHex(r, g, b), role: "light", stepIndex: i, isBase: false });
  }

  return ramp;
}
