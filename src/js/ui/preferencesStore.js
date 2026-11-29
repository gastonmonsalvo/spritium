/**
 * preferencesStore.js: Schema, normalización, persistencia en localStorage y sincronización de estado de preferencias.
 */

import { state, notify } from "../core/state.js";
import { renderAll } from "../canvas/canvas.js";
import { refreshCanvasToolCursor } from "./cursors.js";
import {
  USER_PREFS_STORAGE_KEY,
  DEFAULT_USER_PREFS,
  hexToCssRgba,
  normalizeUserPreferences,
  extractPreferencesFromState,
} from "./preferencesCore.js";

export {
  USER_PREFS_STORAGE_KEY,
  DEFAULT_USER_PREFS,
  hexToCssRgba,
  normalizeUserPreferences,
  extractPreferencesFromState,
} from "./preferencesCore.js";

/**
 * Devuelve un snapshot serializable de las preferencias actuales del usuario.
 */
export function getUserPreferencesPayload() {
  return extractPreferencesFromState(state);
}

/**
 * Sincroniza los indicadores del menú Vista y botones de barra con el estado actual.
 */
export function syncViewTogglesUI() {
  const toggleActive = (id, active) => {
    document.getElementById(id)?.classList.toggle("active", Boolean(active));
  };
  toggleActive("menuGrid", state.showGrid !== false);
  toggleActive("menuCustomGrid", Boolean(state.customGrid?.enabled));
  toggleActive("menuCenterGuides", state.showCenterGuides !== false);
  toggleActive("menuCenterRulerMarks", state.showCenterRulerMarks !== false);
  toggleActive("menuRulers", state.showRulers !== false);
  toggleActive("menuGridCoords", Boolean(state.showGridCoords));
  toggleActive("menuPixelCursor", Boolean(state.showPixelCursor));
  toggleActive("menuMirrorH", Boolean(state.mirrorH));
  toggleActive("menuMirrorV", Boolean(state.mirrorV));
  toggleActive("menuMirrorDiagMain", Boolean(state.mirrorDiagMain));
  toggleActive("menuMirrorDiagAnti", Boolean(state.mirrorDiagAnti));
  toggleActive("menuMirrorRadial90", state.mirrorRadial === "rot90");
  toggleActive("menuMirrorRadial45", state.mirrorRadial === "oct45");
  toggleActive("menuLeftPanel", !document.getElementById("sidebar")?.classList.contains("collapsed"));
  toggleActive("menuRightPanel", !document.getElementById("rightSidebar")?.classList.contains("collapsed"));
  toggleActive("menuBottomPanel", !document.getElementById("moduleFrames")?.classList.contains("collapsed"));

  const gridBtn = document.getElementById("btnToggleGrid");
  if (gridBtn) gridBtn.classList.toggle("active", state.showGrid !== false);
}

/**
 * Aplica un objeto de preferencias al estado activo y actualiza la UI.
 * @param {any} raw
 * @param {{persist?: boolean}} [options]
 */
export function applyUserPreferencesObject(raw, { persist = true } = {}) {
  const prefs = normalizeUserPreferences(raw);
  state.showPixelCursor = prefs.showPixelCursor;
  state.showGrid = prefs.showGrid;
  state.showCenterGuides = prefs.showCenterGuides;
  state.showCenterRulerMarks = prefs.showCenterRulerMarks;
  state.showRulers = prefs.showRulers;
  state.showGridCoords = prefs.showGridCoords;
  state.pixelCursorConfig = { ...prefs.pixelCursorConfig };
  state.reticleConfig = { ...prefs.reticleConfig };
  state.gridCoordsConfig = { ...prefs.gridCoordsConfig };
  state.customGrid = { ...prefs.customGrid };
  state.centerGuidesConfig = { ...prefs.centerGuidesConfig };
  state.symmetryGuidesConfig = { ...prefs.symmetryGuidesConfig };
  state.guidesOverlayConfig = { ...prefs.guidesOverlayConfig };
  state.baseGridConfig = { ...prefs.baseGridConfig };
  state.rulerConfig = { ...prefs.rulerConfig };
  state.paletteViewConfig = { ...prefs.paletteViewConfig };

  if (persist) saveUserPreferences();
  syncViewTogglesUI();
  notify("prefs:changed");
  refreshCanvasToolCursor();
  renderAll();
}

/**
 * Guarda las preferencias actuales en localStorage.
 */
export function saveUserPreferences() {
  try {
    localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(getUserPreferencesPayload()));
  } catch {
    // ignore storage quota/privacy errors
  }
}

/**
 * Carga preferencias persistidas desde localStorage al iniciar la app.
 */
export function loadUserPreferences() {
  try {
    const raw = localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) {
      syncViewTogglesUI();
      refreshCanvasToolCursor();
      return;
    }
    applyUserPreferencesObject(JSON.parse(raw), { persist: false });
  } catch {
    syncViewTogglesUI();
    refreshCanvasToolCursor();
  }
}
