// @ts-check
/**
 * resolutionPresetsCore.js: Núcleo puro de resoluciones pixel art, proporciones
 * y diagnóstico matemático de escalado entero (720p / 1080p / 1440p / 4K) y tiles.
 * Sin dependencias de DOM ni estado global.
 */

export const SQUARE_RESOLUTION_PRESETS = [16, 32, 64, 96, 128, 256, 512];

/** @typedef {{ w: number, h: number, aspect: string, labelKey?: string, recommended?: boolean }} ResolutionPreset */
/** @typedef {{ id: string, labelKey: string, presets: ResolutionPreset[] }} ResolutionPresetGroup */

/** @type {ResolutionPresetGroup[]} */
export const RESOLUTION_PRESET_GROUPS = [
  {
    id: "square",
    labelKey: "res.cat.square",
    presets: SQUARE_RESOLUTION_PRESETS.map((s) => ({ w: s, h: s, aspect: "1:1" })),
  },
  {
    id: "widescreen16x9",
    labelKey: "res.cat.widescreen_16_9",
    presets: [
      { w: 256, h: 144, aspect: "16:9", labelKey: "res.preset.ws_low" },
      { w: 320, h: 180, aspect: "16:9", labelKey: "res.preset.ws_indie", recommended: true },
      { w: 384, h: 216, aspect: "16:9", labelKey: "res.preset.ws_mid" },
      { w: 480, h: 270, aspect: "16:9", labelKey: "res.preset.ws_hd" },
      { w: 640, h: 360, aspect: "16:9", labelKey: "res.preset.ws_hibit", recommended: true },
    ],
  },
  {
    id: "classic",
    labelKey: "res.cat.classic",
    presets: [
      { w: 320, h: 240, aspect: "4:3", labelKey: "res.preset.classic_4_3", recommended: true },
      { w: 320, h: 200, aspect: "16:10", labelKey: "res.preset.classic_16_10" },
      { w: 256, h: 224, aspect: "8:7", labelKey: "res.preset.retro_16bit" },
      { w: 256, h: 240, aspect: "16:15", labelKey: "res.preset.retro_8bit" },
    ],
  },
  {
    id: "handheld",
    labelKey: "res.cat.handheld",
    presets: [
      { w: 240, h: 160, aspect: "3:2", labelKey: "res.preset.handheld_3_2" },
      { w: 160, h: 144, aspect: "10:9", labelKey: "res.preset.handheld_10_9" },
    ],
  },
  {
    id: "vertical9x16",
    labelKey: "res.cat.vertical_9_16",
    presets: [
      { w: 180, h: 320, aspect: "9:16", labelKey: "res.preset.vert_mobile" },
      { w: 270, h: 480, aspect: "9:16", labelKey: "res.preset.vert_hd" },
    ],
  },
];

/** Presets rectangulares destacados para acceso rápido en Edición → Resolución. */
export const MENU_SCENE_RESOLUTION_PRESETS = [
  { id: "btnRes320x180", w: 320, h: 180, aspect: "16:9" },
  { id: "btnRes480x270", w: 480, h: 270, aspect: "16:9" },
  { id: "btnRes640x360", w: 640, h: 360, aspect: "16:9" },
  { id: "btnRes320x240", w: 320, h: 240, aspect: "4:3" },
  { id: "btnRes160x144", w: 160, h: 144, aspect: "10:9" },
  { id: "btnRes180x320", w: 180, h: 320, aspect: "9:16" },
];

export const STANDARD_DISPLAY_TARGETS = [
  { id: "720p", label: "720p", w: 1280, h: 720 },
  { id: "1080p", label: "1080p", w: 1920, h: 1080 },
  { id: "1440p", label: "1440p", w: 2560, h: 1440 },
  { id: "4k", label: "4K", w: 3840, h: 2160 },
];

export const DEFAULT_EXPORT_SCALES = [1, 2, 4, 8, 10, 16];
export const MAX_EXPORT_SCALE = 16;

/**
 * Calcula el máximo común divisor de dos enteros positivos.
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function gcd(a, b) {
  let x = Math.abs(Math.round(Number(a) || 0));
  let y = Math.abs(Math.round(Number(b) || 0));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Formatea una pareja (w, h) al valor canónico `"WxH"`.
 * @param {number} w
 * @param {number} h
 * @returns {string}
 */
export function formatResolutionKey(w, h) {
  const rw = Math.max(1, Math.round(Number(w) || 1));
  const rh = Math.max(1, Math.round(Number(h) || rw));
  return `${rw}x${rh}`;
}

/**
 * Parsea un valor de resolución (`"320x180"`, `"320×180"`, `"64"`, `64`) a `{ w, h }`.
 * @param {string | number | null | undefined} raw
 * @returns {{ w: number, h: number } | null}
 */
export function parseResolutionValue(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 1) return null;
    const s = Math.round(raw);
    return { w: s, h: s };
  }
  const str = String(raw || "").trim().toLowerCase();
  if (!str || str === "custom") return null;

  const rectMatch = str.match(/^(\d+)\s*[x×]\s*(\d+)$/);
  if (rectMatch) {
    const w = Number(rectMatch[1]);
    const h = Number(rectMatch[2]);
    if (w >= 1 && h >= 1) return { w, h };
    return null;
  }

  const singleMatch = str.match(/^(\d+)$/);
  if (singleMatch) {
    const s = Number(singleMatch[1]);
    if (s >= 1) return { w: s, h: s };
  }
  return null;
}

/**
 * Busca si `(w, h)` coincide exactamente con un preset registrado en el catálogo.
 * @param {number} w
 * @param {number} h
 * @returns {(ResolutionPreset & { groupId: string }) | null}
 */
export function findMatchingResolutionPreset(w, h) {
  const rw = Math.round(Number(w) || 0);
  const rh = Math.round(Number(h) || 0);
  for (const group of RESOLUTION_PRESET_GROUPS) {
    for (const preset of group.presets) {
      if (preset.w === rw && preset.h === rh) {
        return { ...preset, groupId: group.id };
      }
    }
  }
  return null;
}

/**
 * Calcula la relación de aspecto simplificada de `(w, h)`.
 * @param {number} w
 * @param {number} h
 * @returns {{ w: number, h: number, label: string, ratio: number }}
 */
export function computeAspectRatio(w, h) {
  const rw = Math.max(1, Math.round(Number(w) || 1));
  const rh = Math.max(1, Math.round(Number(h) || 1));
  const d = gcd(rw, rh);
  const aw = rw / d;
  const ah = rh / d;
  return { w: aw, h: ah, label: `${aw}:${ah}`, ratio: rw / rh };
}

/**
 * Evalúa la compatibilidad de escalado entero de un lienzo `(w, h)` respecto a
 * resoluciones estándar (720p, 1080p, 1440p, 4K) y tamaños comunes de tiles.
 * @param {number} w
 * @param {number} h
 * @param {number[]} [tileSizes=[8, 16, 24, 32]]
 */
export function computeIntegerScalingReport(w, h, tileSizes = [8, 16, 24, 32]) {
  const rw = Math.max(1, Math.round(Number(w) || 1));
  const rh = Math.max(1, Math.round(Number(h) || 1));
  const isPortrait = rh > rw;
  const aspect = computeAspectRatio(rw, rh);

  const targets = STANDARD_DISPLAY_TARGETS.map((t) => {
    const targetW = isPortrait ? t.h : t.w;
    const targetH = isPortrait ? t.w : t.h;

    if (targetW % rw === 0 && targetH % rh === 0 && targetW / rw === targetH / rh) {
      const scale = targetW / rw;
      return {
        id: t.id,
        label: t.label,
        targetW,
        targetH,
        status: /** @type {"exact" | "fit" | "fractional"} */ ("exact"),
        scale,
        outW: targetW,
        outH: targetH,
      };
    }

    const fitScale = Math.min(Math.floor(targetW / rw), Math.floor(targetH / rh));
    const outW = rw * fitScale;
    const outH = rh * fitScale;
    const exactAxisFit = fitScale >= 1 && (outW === targetW || outH === targetH);

    return {
      id: t.id,
      label: t.label,
      targetW,
      targetH,
      status: /** @type {"exact" | "fit" | "fractional"} */ (exactAxisFit ? "fit" : "fractional"),
      scale: fitScale,
      outW,
      outH,
    };
  });

  const tileFits = tileSizes.map((tileSize) => ({
    tileSize,
    cols: rw / tileSize,
    rows: rh / tileSize,
    exact: rw % tileSize === 0 && rh % tileSize === 0,
  }));

  return {
    w: rw,
    h: rh,
    isPortrait,
    aspect,
    targets,
    tileFits,
  };
}

/**
 * Construye la lista ordenada de escalas de exportación disponibles para `(w, h)`,
 * inyectando los factores enteros exactos de pantalla (720p / 1080p / 1440p / 4K) dentro de `1..MAX_EXPORT_SCALE`.
 * @param {number} w
 * @param {number} h
 * @param {number[]} [baseScales=DEFAULT_EXPORT_SCALES]
 * @returns {Array<{ scale: number, outW: number, outH: number, targetLabels: string[] }>}
 */
export function buildExportScaleOptions(w, h, baseScales = DEFAULT_EXPORT_SCALES) {
  const rw = Math.max(1, Math.round(Number(w) || 1));
  const rh = Math.max(1, Math.round(Number(h) || 1));
  const report = computeIntegerScalingReport(rw, rh);

  /** @type {Map<number, string[]>} */
  const scaleTargets = new Map();
  for (const s of baseScales) {
    if (s >= 1 && s <= MAX_EXPORT_SCALE) {
      scaleTargets.set(s, []);
    }
  }

  for (const t of report.targets) {
    if (t.status === "exact" && t.scale >= 1 && t.scale <= MAX_EXPORT_SCALE) {
      const existing = scaleTargets.get(t.scale) || [];
      existing.push(t.label);
      scaleTargets.set(t.scale, existing);
    }
  }

  return Array.from(scaleTargets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([scale, targetLabels]) => ({
      scale,
      outW: rw * scale,
      outH: rh * scale,
      targetLabels,
    }));
}
