// @ts-check
/**
 * preferencesCore.js: Schema puro, valores por defecto, conversión de color y normalización
 * de preferencias de usuario sin dependencias del DOM ni de localStorage.
 */

import {
  VALID_PALETTE_SORT_MODES,
  normalizePaletteBoxHeight,
  normalizeSwatchSizeKey,
} from "../workspace/paletteSortCore.js";

export const USER_PREFS_STORAGE_KEY = "spritium_user_prefs_v1";

export const DEFAULT_USER_PREFS = Object.freeze({
  showPixelCursor: false,
  showGrid: true,
  showCenterGuides: true,
  showCenterRulerMarks: true,
  showRulers: true,
  showGridCoords: false,
  pixelCursorConfig: Object.freeze({
    opacity: 0.75,
    lineWidth: 1,
    useActiveColor: true,
    fillUseActiveColor: true,
    activeColorAlpha: 0.75,
    color: "#38bdf8ee",
    eraserColor: "#f87171ee",
    fillPreviewColor: "#38bdf838",
    magicPreviewColor: "#f472b644",
    bgEraserPreviewColor: "#fb718544",
    fillPreview: true,
    showCenterDot: true,
  }),
  reticleConfig: Object.freeze({
    shape: "crosshair",
    color: "#ffffffff",
    size: 6,
    thickness: 1.5,
    gap: 2,
    dot: true,
    outline: true,
  }),
  gridCoordsConfig: Object.freeze({
    color: "#030f14",
    autoColor: true,
    opacity: 0.14,
    showGuides: true,
    showBadge: true,
  }),
  customGrid: Object.freeze({
    enabled: false,
    w: 16,
    h: 16,
    color: "#8b5cf6",
    autoColor: true,
    thickness: 1,
    opacity: 0.45,
    snap: false,
    lockCell: false,
  }),
  centerGuidesConfig: Object.freeze({
    color: "#ef4444",
    autoColor: true,
    thickness: 1,
    opacity: 0.45,
    oddHalfLine: false,
  }),
  symmetryGuidesConfig: Object.freeze({
    color: "#030f14",
    diagColor: "#a855f7",
    autoColor: true,
    thickness: 1.5,
    opacity: 0.9,
    lineStyle: "dashed",
  }),
  guidesOverlayConfig: Object.freeze({
    autoColor: true,
    measureColor: "#f59e0b",
    resizeColor: "#38bdf8",
    thickness: 1.5,
  }),
  baseGridConfig: Object.freeze({
    mode: "adaptive",
    stepX: 8,
    stepY: 8,
    checkerContrast: 14,
    autoColor: true,
    color: "#38bdf8",
  }),
  rulerConfig: Object.freeze({
    mode: "auto",
    step: 8,
  }),
  paletteViewConfig: Object.freeze({
    sortMode: "default",
    sortDir: "asc",
    onlyUsed: false,
    swatchSize: "m",
    boxHeight: null,
  }),
});

function isHexColor(v) {
  return typeof v === "string" && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v.trim());
}

/**
 * Convierte un color hexadecimal `#rrggbb` o `#rrggbbaa` a `rgba(...)` CSS.
 * @param {string} hex
 * @returns {string}
 */
export function hexToCssRgba(hex) {
  const clean = String(hex || "").replace("#", "").trim();
  if (clean.length !== 6 && clean.length !== 8) return "rgba(56, 189, 248, 1)";
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const a = clean.length === 8 ? (parseInt(clean.slice(6, 8), 16) ?? 255) / 255 : 1;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/**
 * Normaliza un objeto de preferencias asegurando límites válidos.
 * @param {any} raw
 */
export function normalizeUserPreferences(raw) {
  const cfg = raw?.pixelCursorConfig || {};
  const ret = raw?.reticleConfig || {};
  const gcoords = raw?.gridCoordsConfig || {};
  const cgrid = raw?.customGrid || {};
  const cguides = raw?.centerGuidesConfig || {};
  const sguides = raw?.symmetryGuidesConfig || {};
  const goverlays = raw?.guidesOverlayConfig || {};
  const bgrid = raw?.baseGridConfig || {};
  const rcfg = raw?.rulerConfig || {};
  const pview = raw?.paletteViewConfig || {};
  const opacity = Math.max(0.2, Math.min(1, Number(cfg.opacity ?? DEFAULT_USER_PREFS.pixelCursorConfig.opacity) || 0.75));
  const activeColorAlpha = Math.max(0.1, Math.min(1, Number(cfg.activeColorAlpha ?? DEFAULT_USER_PREFS.pixelCursorConfig.activeColorAlpha) || 0.75));
  const gcOpacity = Math.max(0.05, Math.min(0.6, Number(gcoords.opacity ?? DEFAULT_USER_PREFS.gridCoordsConfig.opacity) || 0.14));
  const lineWidth = Math.max(0.75, Math.min(2.5, Number(cfg.lineWidth ?? DEFAULT_USER_PREFS.pixelCursorConfig.lineWidth) || 1));

  const validShapes = new Set(["crosshair", "circle", "square", "dot"]);
  const shape = validShapes.has(ret.shape) ? ret.shape : "crosshair";
  const size = Math.max(3, Math.min(10, Number(ret.size ?? DEFAULT_USER_PREFS.reticleConfig.size) || 6));
  const thickness = Math.max(1, Math.min(3, Number(ret.thickness ?? DEFAULT_USER_PREFS.reticleConfig.thickness) || 1.5));
  const gap = Math.max(0, Math.min(5, Number(ret.gap ?? DEFAULT_USER_PREFS.reticleConfig.gap)));

  return {
    showPixelCursor: typeof raw?.showPixelCursor === "boolean" ? raw.showPixelCursor : DEFAULT_USER_PREFS.showPixelCursor,
    showGrid: typeof raw?.showGrid === "boolean" ? raw.showGrid : DEFAULT_USER_PREFS.showGrid,
    showCenterGuides: typeof raw?.showCenterGuides === "boolean" ? raw.showCenterGuides : DEFAULT_USER_PREFS.showCenterGuides,
    showCenterRulerMarks: typeof raw?.showCenterRulerMarks === "boolean" ? raw.showCenterRulerMarks : DEFAULT_USER_PREFS.showCenterRulerMarks,
    showRulers: typeof raw?.showRulers === "boolean" ? raw.showRulers : DEFAULT_USER_PREFS.showRulers,
    showGridCoords: typeof raw?.showGridCoords === "boolean" ? raw.showGridCoords : DEFAULT_USER_PREFS.showGridCoords,
    pixelCursorConfig: {
      opacity,
      lineWidth,
      useActiveColor:
        typeof cfg.useActiveColor === "boolean"
          ? cfg.useActiveColor
          : DEFAULT_USER_PREFS.pixelCursorConfig.useActiveColor,
      fillUseActiveColor:
        typeof cfg.fillUseActiveColor === "boolean"
          ? cfg.fillUseActiveColor
          : DEFAULT_USER_PREFS.pixelCursorConfig.fillUseActiveColor,
      activeColorAlpha,
      color: isHexColor(cfg.color) ? cfg.color.trim() : DEFAULT_USER_PREFS.pixelCursorConfig.color,
      eraserColor: isHexColor(cfg.eraserColor) ? cfg.eraserColor.trim() : DEFAULT_USER_PREFS.pixelCursorConfig.eraserColor,
      fillPreviewColor: isHexColor(cfg.fillPreviewColor) ? cfg.fillPreviewColor.trim() : DEFAULT_USER_PREFS.pixelCursorConfig.fillPreviewColor,
      magicPreviewColor: isHexColor(cfg.magicPreviewColor) ? cfg.magicPreviewColor.trim() : DEFAULT_USER_PREFS.pixelCursorConfig.magicPreviewColor,
      bgEraserPreviewColor: isHexColor(cfg.bgEraserPreviewColor) ? cfg.bgEraserPreviewColor.trim() : DEFAULT_USER_PREFS.pixelCursorConfig.bgEraserPreviewColor,
      fillPreview: typeof cfg.fillPreview === "boolean" ? cfg.fillPreview : DEFAULT_USER_PREFS.pixelCursorConfig.fillPreview,
      showCenterDot: typeof cfg.showCenterDot === "boolean" ? cfg.showCenterDot : DEFAULT_USER_PREFS.pixelCursorConfig.showCenterDot,
    },
    reticleConfig: {
      shape,
      color: isHexColor(ret.color) ? ret.color.trim() : DEFAULT_USER_PREFS.reticleConfig.color,
      size,
      thickness,
      gap: Number.isFinite(gap) ? gap : 2,
      dot: typeof ret.dot === "boolean" ? ret.dot : DEFAULT_USER_PREFS.reticleConfig.dot,
      outline: typeof ret.outline === "boolean" ? ret.outline : DEFAULT_USER_PREFS.reticleConfig.outline,
    },
    gridCoordsConfig: {
      color: isHexColor(gcoords.color) ? gcoords.color.trim() : DEFAULT_USER_PREFS.gridCoordsConfig.color,
      autoColor: typeof gcoords.autoColor === "boolean" ? gcoords.autoColor : DEFAULT_USER_PREFS.gridCoordsConfig.autoColor,
      opacity: gcOpacity,
      showGuides: typeof gcoords.showGuides === "boolean" ? gcoords.showGuides : DEFAULT_USER_PREFS.gridCoordsConfig.showGuides,
      showBadge: typeof gcoords.showBadge === "boolean" ? gcoords.showBadge : DEFAULT_USER_PREFS.gridCoordsConfig.showBadge,
    },
    customGrid: {
      enabled: typeof cgrid.enabled === "boolean" ? cgrid.enabled : DEFAULT_USER_PREFS.customGrid.enabled,
      w: Math.max(2, Math.min(256, Math.round(Number(cgrid.w ?? DEFAULT_USER_PREFS.customGrid.w) || 16))),
      h: Math.max(2, Math.min(256, Math.round(Number(cgrid.h ?? DEFAULT_USER_PREFS.customGrid.h) || 16))),
      color: isHexColor(cgrid.color) ? cgrid.color.trim() : DEFAULT_USER_PREFS.customGrid.color,
      autoColor: typeof cgrid.autoColor === "boolean" ? cgrid.autoColor : DEFAULT_USER_PREFS.customGrid.autoColor,
      thickness: Math.max(1, Math.min(3, Math.round((Number(cgrid.thickness ?? DEFAULT_USER_PREFS.customGrid.thickness) || 1) * 2) / 2)),
      opacity: Math.max(0.1, Math.min(1, Number(cgrid.opacity ?? DEFAULT_USER_PREFS.customGrid.opacity) || 0.45)),
      snap: typeof cgrid.snap === "boolean" ? cgrid.snap : DEFAULT_USER_PREFS.customGrid.snap,
      lockCell: typeof cgrid.lockCell === "boolean" ? cgrid.lockCell : DEFAULT_USER_PREFS.customGrid.lockCell,
    },
    centerGuidesConfig: {
      color: isHexColor(cguides.color) ? cguides.color.trim() : DEFAULT_USER_PREFS.centerGuidesConfig.color,
      autoColor: typeof cguides.autoColor === "boolean" ? cguides.autoColor : DEFAULT_USER_PREFS.centerGuidesConfig.autoColor,
      thickness: Math.max(0.5, Math.min(3, Math.round((Number(cguides.thickness ?? DEFAULT_USER_PREFS.centerGuidesConfig.thickness) || 1) * 2) / 2)),
      opacity: Math.max(0.1, Math.min(1, Number(cguides.opacity ?? DEFAULT_USER_PREFS.centerGuidesConfig.opacity) || 0.45)),
      oddHalfLine: typeof cguides.oddHalfLine === "boolean" ? cguides.oddHalfLine : DEFAULT_USER_PREFS.centerGuidesConfig.oddHalfLine,
    },
    symmetryGuidesConfig: {
      color: isHexColor(sguides.color) ? sguides.color.trim() : DEFAULT_USER_PREFS.symmetryGuidesConfig.color,
      diagColor: isHexColor(sguides.diagColor) ? sguides.diagColor.trim() : DEFAULT_USER_PREFS.symmetryGuidesConfig.diagColor,
      autoColor: typeof sguides.autoColor === "boolean" ? sguides.autoColor : DEFAULT_USER_PREFS.symmetryGuidesConfig.autoColor,
      thickness: Math.max(0.5, Math.min(3, Math.round((Number(sguides.thickness ?? DEFAULT_USER_PREFS.symmetryGuidesConfig.thickness) || 1.5) * 2) / 2)),
      opacity: Math.max(0.1, Math.min(1, Number(sguides.opacity ?? DEFAULT_USER_PREFS.symmetryGuidesConfig.opacity) || 0.9)),
      lineStyle: sguides.lineStyle === "solid" || sguides.lineStyle === "dotted" ? sguides.lineStyle : "dashed",
    },
    guidesOverlayConfig: {
      autoColor: typeof goverlays.autoColor === "boolean" ? goverlays.autoColor : DEFAULT_USER_PREFS.guidesOverlayConfig.autoColor,
      measureColor: isHexColor(goverlays.measureColor) ? goverlays.measureColor.trim() : DEFAULT_USER_PREFS.guidesOverlayConfig.measureColor,
      resizeColor: isHexColor(goverlays.resizeColor) ? goverlays.resizeColor.trim() : DEFAULT_USER_PREFS.guidesOverlayConfig.resizeColor,
      thickness: Math.max(0.5, Math.min(3, Math.round((Number(goverlays.thickness ?? DEFAULT_USER_PREFS.guidesOverlayConfig.thickness) || 1.5) * 2) / 2)),
    },
    baseGridConfig: {
      mode: bgrid.mode === "fixed" ? "fixed" : "adaptive",
      stepX: Math.max(1, Math.min(128, Math.round(Number(bgrid.stepX ?? bgrid.step ?? DEFAULT_USER_PREFS.baseGridConfig.stepX) || 8))),
      stepY: Math.max(1, Math.min(128, Math.round(Number(bgrid.stepY ?? bgrid.step ?? DEFAULT_USER_PREFS.baseGridConfig.stepY) || 8))),
      checkerContrast: Math.max(4, Math.min(64, Math.round(Number(bgrid.checkerContrast ?? DEFAULT_USER_PREFS.baseGridConfig.checkerContrast) || 14))),
      autoColor: typeof bgrid.autoColor === "boolean" ? bgrid.autoColor : DEFAULT_USER_PREFS.baseGridConfig.autoColor,
      color: isHexColor(bgrid.color) ? bgrid.color.trim() : DEFAULT_USER_PREFS.baseGridConfig.color,
    },
    rulerConfig: {
      mode: rcfg.mode === "fixed" ? "fixed" : "auto",
      step: Math.max(1, Math.min(64, Math.round(Number(rcfg.step ?? DEFAULT_USER_PREFS.rulerConfig.step) || 8))),
    },
    paletteViewConfig: {
      sortMode: VALID_PALETTE_SORT_MODES.includes(pview.sortMode) ? pview.sortMode : "default",
      sortDir: pview.sortDir === "desc" ? "desc" : "asc",
      onlyUsed: typeof pview.onlyUsed === "boolean" ? pview.onlyUsed : DEFAULT_USER_PREFS.paletteViewConfig.onlyUsed,
      swatchSize: normalizeSwatchSizeKey(pview.swatchSize),
      boxHeight: normalizePaletteBoxHeight(pview.boxHeight),
    },
  };
}

/**
 * Extrae un snapshot serializable normalizado a partir de un objeto de estado.
 * @param {any} appState
 */
export function extractPreferencesFromState(appState) {
  return normalizeUserPreferences({
    showPixelCursor: appState?.showPixelCursor,
    showGrid: appState?.showGrid,
    showCenterGuides: appState?.showCenterGuides,
    showCenterRulerMarks: appState?.showCenterRulerMarks,
    showRulers: appState?.showRulers,
    showGridCoords: appState?.showGridCoords,
    pixelCursorConfig: appState?.pixelCursorConfig,
    reticleConfig: appState?.reticleConfig,
    gridCoordsConfig: appState?.gridCoordsConfig,
    customGrid: appState?.customGrid,
    centerGuidesConfig: appState?.centerGuidesConfig,
    symmetryGuidesConfig: appState?.symmetryGuidesConfig,
    guidesOverlayConfig: appState?.guidesOverlayConfig,
    baseGridConfig: appState?.baseGridConfig,
    rulerConfig: appState?.rulerConfig,
    paletteViewConfig: appState?.paletteViewConfig,
  });
}
