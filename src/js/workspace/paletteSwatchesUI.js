/**
 * paletteSwatchesUI.js: Renderizado de swatches activos/personalizados, menú contextual y chips de color 1°/2°.
 */

import { state, pushState, clonePaletteMap, subscribe, notify } from "../core/state.js";
import { renderAll } from "../canvas/canvas.js";
import { syncTilemapLayerToGrid } from "../state/TilemapModel.js";
import { setStatus, refreshIcons, saveUserPreferences } from "../ui/index.js";
import { i18n } from "../i18n/I18nService.js";
import { saveUserPalette } from "../core/palettes.js";
import {
  PALETTE_SWATCH_SIZES,
  VALID_PALETTE_SORT_MODES,
  normalizePaletteBoxHeight,
  normalizeSwatchSizeKey,
  computePaletteUsageCounts,
  sortPaletteEntries,
} from "./paletteSortCore.js";

export const FREE_BRUSH_IDX = 9999;
export const FREE_SECONDARY_IDX = 9998;
export const manualCustomIndices = new Set();

function getRampLabel(idx) {
  if (idx === 1) return "Contorno";
  if (idx >= 2 && idx <= 8) return "Bronce/Tierra";
  if (idx >= 9 && idx <= 15) return "Acero/Sombra";
  if (idx >= 16 && idx <= 20) return "Azul/Cristal";
  if (idx >= 21 && idx <= 24) return "Hueso/Luz";
  if (idx >= 25 && idx <= 32) return "Piedra/Gris";
  return "Vegetación/Acento";
}

/** Sincroniza los cambios de la paleta activa si pertenece al catálogo del usuario. */
export function syncActiveUserPalette() {
  const key = state.currentThemeKey;
  if (!key || (!key.startsWith("user_") && !key.startsWith("custom_"))) return;
  const entry = state.themesCatalog[key];
  if (!entry) return;
  entry.colors = clonePaletteMap(state.paletteMap);
  saveUserPalette(key, entry);
  buildPaletteUI();
}

function purgeColorFromGrid(grid, idx, replacementIdx = 0) {
  if (!Array.isArray(grid)) return false;
  let touched = false;
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      if (row[x] === idx) {
        row[x] = replacementIdx;
        touched = true;
      }
    }
  }
  return touched;
}

function purgeColorFromLayers(idx, replacementIdx = 0) {
  const visited = new Set();
  const layersToClean = [];
  for (const frame of state.frames || []) {
    for (const l of frame?.layers || []) {
      if (l && !visited.has(l)) {
        visited.add(l);
        layersToClean.push(l);
      }
    }
  }
  for (const l of state.layers || []) {
    if (l && !visited.has(l)) {
      visited.add(l);
      layersToClean.push(l);
    }
  }
  if (layersToClean.length === 0 && state.grid) {
    purgeColorFromGrid(state.grid, idx, replacementIdx);
  }
  for (const ts of state.tilesets || []) {
    for (let i = 1; i < (ts?.tiles?.length || 0); i++) {
      if (ts.tiles[i]?.grid) purgeColorFromGrid(ts.tiles[i].grid, idx, replacementIdx);
    }
  }
  for (const layer of layersToClean) {
    if (layer.type === "tilemap") {
      syncTilemapLayerToGrid(layer);
    } else {
      if (layer.grid) purgeColorFromGrid(layer.grid, idx, replacementIdx);
      if (Array.isArray(layer.outOfBounds) && layer.outOfBounds.length) {
        if (replacementIdx === 0) {
          layer.outOfBounds = layer.outOfBounds.filter(([, , val]) => val !== idx);
        } else {
          for (const entry of layer.outOfBounds) {
            if (entry[2] === idx) entry[2] = replacementIdx;
          }
        }
      }
    }
  }
}

function promoteFreeSlotIfNeeded(idx) {
  if (idx !== FREE_BRUSH_IDX && idx !== FREE_SECONDARY_IDX) return idx;
  const hex = state.paletteMap?.[idx];
  if (!hex) return idx;
  const existingKeys = Object.keys(state.paletteMap)
    .map(Number)
    .filter((k) => k !== FREE_BRUSH_IDX && k !== FREE_SECONDARY_IDX);
  const nextIdx = Math.max(40, (existingKeys.length > 0 ? Math.max(...existingKeys) : 39) + 1);
  state.paletteMap[nextIdx] = hex.toLowerCase();
  if (!state.customColorIndices.includes(nextIdx)) state.customColorIndices.push(nextIdx);
  if (state.currentColorIndex === idx) state.currentColorIndex = nextIdx;
  if (state.secondaryColorIndex === idx) state.secondaryColorIndex = nextIdx;
  delete state.paletteMap[idx];
  return nextIdx;
}

function replacePaletteColorAcrossProject(oldIdx, newIdx, oldHex) {
  if (oldIdx === newIdx || !state.paletteMap?.[newIdx]) return;
  pushState();
  const targetIdx = promoteFreeSlotIfNeeded(newIdx);
  purgeColorFromLayers(oldIdx, targetIdx);
  const newHex = state.paletteMap[targetIdx];
  if (state.customColorIndices.includes(oldIdx)) {
    manualCustomIndices.delete(oldIdx);
    state.customColorIndices = state.customColorIndices.filter((i) => i !== oldIdx);
    delete state.paletteMap[oldIdx];
    if (state.currentColorIndex === oldIdx) state.currentColorIndex = targetIdx;
    if (state.secondaryColorIndex === oldIdx) state.secondaryColorIndex = targetIdx;
  }
  state.isDirtySinceImport = true;
  syncActiveUserPalette();
  highlightCurrentSwatch();
  renderAll();
  setStatus({ key: "log.swatch_replaced", params: { from: oldHex, to: newHex } });
}

function deletePaletteColorAndPixels(idx, hex) {
  pushState();
  manualCustomIndices.delete(idx);
  state.customColorIndices = state.customColorIndices.filter((i) => i !== idx);
  purgeColorFromLayers(idx);
  delete state.paletteMap[idx];
  const validKeys = Object.keys(state.paletteMap)
    .map(Number)
    .filter((k) => k > 0 && k !== FREE_BRUSH_IDX && k !== FREE_SECONDARY_IDX && Boolean(state.paletteMap[k]))
    .sort((a, b) => a - b);
  if (state.currentColorIndex === idx) {
    state.currentColorIndex = validKeys[0] ?? 0;
  }
  if (state.secondaryColorIndex === idx) {
    state.secondaryColorIndex = 0;
  }
  syncActiveUserPalette();
  highlightCurrentSwatch();
  renderAll();
  setStatus({ key: "log.free_deleted", params: { hex } });
}

function attachSwatchDeleteButton(swatch, idx, hex) {
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "swatch-delete-btn";
  delBtn.textContent = "×";
  delBtn.title = i18n.t("title.swatch_delete");
  delBtn.setAttribute("aria-label", i18n.t("title.swatch_delete"));
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    deletePaletteColorAndPixels(idx, hex);
  });
  delBtn.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  swatch.appendChild(delBtn);
}

function openSwatchContextMenu(clientX, clientY, idx, hex, { isCustom = true } = {}) {
  const menu = document.getElementById("canvasContextMenu");
  if (!menu) return;

  const items = [
    { icon: "pipette", label: i18n.t("ctx.swatch_use_p1"), action: () => { state.currentColorIndex = idx; highlightCurrentSwatch(); setStatus({ key: "log.free_p1", params: { hex } }); } },
    { icon: "brush", label: i18n.t("ctx.swatch_use_p2"), action: () => { state.secondaryColorIndex = idx; highlightCurrentSwatch(); setStatus({ key: "log.free_p2", params: { hex } }); } },
    ...(state.currentColorIndex && state.currentColorIndex !== idx && state.paletteMap?.[state.currentColorIndex]
      ? [{
          icon: "replace",
          label: i18n.t("ctx.swatch_replace_p1", { hex: state.paletteMap[state.currentColorIndex] }),
          action: () => replacePaletteColorAcrossProject(idx, state.currentColorIndex, hex),
        }]
      : []),
    ...(state.secondaryColorIndex && state.secondaryColorIndex !== idx && state.paletteMap?.[state.secondaryColorIndex]
      ? [{
          icon: "replace",
          label: i18n.t("ctx.swatch_replace_p2", { hex: state.paletteMap[state.secondaryColorIndex] }),
          action: () => replacePaletteColorAcrossProject(idx, state.secondaryColorIndex, hex),
        }]
      : []),
    ...(isCustom
      ? [{
          icon: "x", label: i18n.t("ctx.swatch_remove_custom"),
          action: () => {
            manualCustomIndices.delete(idx);
            state.customColorIndices = state.customColorIndices.filter((i) => i !== idx);
            if (state.currentColorIndex === idx) state.currentColorIndex = 1;
            syncActiveUserPalette();
            highlightCurrentSwatch();
            setStatus({ key: "log.free_removed", params: { hex } });
          },
        }]
      : []),
    {
      icon: "trash-2", label: i18n.t("ctx.swatch_delete_all"),
      action: () => deletePaletteColorAndPixels(idx, hex),
    },
  ];

  menu.innerHTML = `<div class="ctx-header">${i18n.t("ctx.swatch_header", { hex })}</div>`;
  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ctx-item";
    btn.innerHTML = `<i data-lucide="${item.icon}" class="ui-icon-sm"></i><span>${item.label}</span>`;
    btn.addEventListener("click", (ev) => { ev.stopPropagation(); menu.classList.remove("open"); item.action(); });
    menu.appendChild(btn);
  }
  menu.classList.add("open");
  refreshIcons(menu);
  menu.style.left = `${Math.min(clientX, window.innerWidth - (menu.offsetWidth || 200) - 8)}px`;
  menu.style.top = `${Math.min(clientY, window.innerHeight - (menu.offsetHeight || 130) - 8)}px`;
}

function bindTouchLongPress(el, onLongPress) {
  let timer = null;
  const clear = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    clear();
    const cx = e.clientX;
    const cy = e.clientY;
    timer = setTimeout(() => {
      timer = null;
      if (typeof navigator !== "undefined") navigator.vibrate?.(12);
      onLongPress(cx, cy);
    }, 450);
  });
  el.addEventListener("pointerup", clear);
  el.addEventListener("pointercancel", clear);
  el.addEventListener("pointermove", clear);
}

function getPaletteViewCfg() {
  if (!state.paletteViewConfig) {
    state.paletteViewConfig = {
      sortMode: "default",
      sortDir: "asc",
      onlyUsed: false,
      swatchSize: "m",
      boxHeight: null,
    };
  }
  return state.paletteViewConfig;
}

/** Aplica las variables CSS de tamaño de swatch y altura de `#palette-bar` (respetando `--ui-scale-factor`). */
export function applyPaletteViewCssVars() {
  if (typeof document === "undefined") return;
  const bar = document.getElementById("palette-bar");
  const customBar = document.getElementById("custom-palette-bar");
  const cfg = getPaletteViewCfg();
  const sizeKey = normalizeSwatchSizeKey(cfg.swatchSize);
  const swatchPx = PALETTE_SWATCH_SIZES[sizeKey] || 22;

  for (const el of [bar, customBar]) {
    if (el) el.style.setProperty("--palette-swatch-size", `${swatchPx}px`);
  }
  if (bar) {
    const h = normalizePaletteBoxHeight(cfg.boxHeight);
    if (h !== null) {
      bar.style.setProperty("--palette-box-height", `${h}px`);
      bar.classList.add("has-custom-height");
    } else {
      bar.style.removeProperty("--palette-box-height");
      bar.classList.remove("has-custom-height");
    }
  }
}

/** Sincroniza los controles visuales de ordenamiento/filtrado/tamaño de paleta. */
export function syncPaletteViewUI() {
  if (typeof document === "undefined") return;
  const cfg = getPaletteViewCfg();
  applyPaletteViewCssVars();

  const sortSel = /** @type {HTMLSelectElement | null} */ (document.getElementById("paletteSortMode"));
  if (sortSel) sortSel.value = cfg.sortMode || "default";

  const dirBtn = document.getElementById("btnPaletteSortDir");
  if (dirBtn) {
    const isDesc = cfg.sortDir === "desc";
    dirBtn.classList.toggle("active", isDesc);
    dirBtn.dataset.dir = cfg.sortDir || "asc";
    dirBtn.title = i18n.t(isDesc ? "palette.sort_dir_desc" : "palette.sort_dir_asc");
    const iconEl = dirBtn.querySelector("i, svg");
    if (iconEl) {
      iconEl.setAttribute("data-lucide", isDesc ? "arrow-down-wide-narrow" : "arrow-up-narrow-wide");
      refreshIcons(dirBtn);
    }
  }

  const usedBtn = document.getElementById("btnPaletteOnlyUsed");
  if (usedBtn) usedBtn.classList.toggle("active", Boolean(cfg.onlyUsed));

  document.querySelectorAll("[data-palette-swatch-size]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-palette-swatch-size") === normalizeSwatchSizeKey(cfg.swatchSize));
  });
}

/**
 * Cambia el criterio de ordenamiento visual de la paleta (`default`, `hue`, `luminance`, `saturation`, `usage`) y persiste la preferencia.
 * @param {"default" | "hue" | "luminance" | "saturation" | "usage"} mode
 */
export function setPaletteSortMode(mode) {
  const cfg = getPaletteViewCfg();
  cfg.sortMode = VALID_PALETTE_SORT_MODES.includes(mode) ? mode : "default";
  if (cfg.sortMode === "usage") cfg.sortDir = "desc";
  saveUserPreferences();
  syncPaletteViewUI();
  buildPaletteUI();
  renderCustomPaletteUI();
}

/**
 * Alterna la dirección de ordenamiento de la paleta entre ascendente (`asc`) y descendente (`desc`).
 */
export function togglePaletteSortDir() {
  const cfg = getPaletteViewCfg();
  cfg.sortDir = cfg.sortDir === "desc" ? "asc" : "desc";
  saveUserPreferences();
  syncPaletteViewUI();
  buildPaletteUI();
  renderCustomPaletteUI();
}

/**
 * Alterna el filtro que muestra únicamente los colores actualmente usados en el lienzo.
 */
export function togglePaletteOnlyUsed() {
  const cfg = getPaletteViewCfg();
  cfg.onlyUsed = !cfg.onlyUsed;
  saveUserPreferences();
  syncPaletteViewUI();
  buildPaletteUI();
  renderCustomPaletteUI();
}

/**
 * Cambia el tamaño visual de las muestras de paleta (`s`, `m`, `l`, `xl`) y guarda la preferencia.
 * @param {"s" | "m" | "l" | "xl"} sizeKey
 */
export function setPaletteSwatchSize(sizeKey) {
  const cfg = getPaletteViewCfg();
  cfg.swatchSize = normalizeSwatchSizeKey(sizeKey);
  saveUserPreferences();
  syncPaletteViewUI();
}

let paletteResizerInitialized = false;

/** Inicializa el handle vertical para redimensionar `#palette-bar` y sincroniza cambios de preferencias. */
export function initPaletteBoxResizer() {
  if (typeof document === "undefined" || paletteResizerInitialized) return;
  paletteResizerInitialized = true;

  subscribe("prefs:changed", () => {
    syncPaletteViewUI();
    buildPaletteUI();
    renderCustomPaletteUI();
  });

  const handle = document.getElementById("paletteBoxResizer");
  const bar = document.getElementById("palette-bar");
  if (!handle || !bar) return;

  let startY = 0;
  let startH = 156;
  let dragging = false;

  const onMove = (clientY) => {
    if (!dragging) return;
    const cfg = getPaletteViewCfg();
    const scaleStr = getComputedStyle(document.body).getPropertyValue("--ui-scale-factor");
    const uiFactor = Math.max(1, parseFloat(scaleStr) || 1);
    const nextLogical = (startH + (clientY - startY)) / uiFactor;
    cfg.boxHeight = normalizePaletteBoxHeight(nextLogical);
    applyPaletteViewCssVars();
  };

  const onStop = () => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove("dragging");
    document.body.style.userSelect = "";
    saveUserPreferences();
  };

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    startY = e.clientY;
    startH = bar.getBoundingClientRect().height || 156;
    handle.classList.add("dragging");
    document.body.style.userSelect = "none";
  });

  handle.addEventListener("dblclick", () => {
    const cfg = getPaletteViewCfg();
    cfg.boxHeight = null;
    applyPaletteViewCssVars();
    saveUserPreferences();
  });

  window.addEventListener("pointermove", (e) => onMove(e.clientY));
  window.addEventListener("pointerup", onStop);
  window.addEventListener("pointercancel", onStop);
}

/** Renderiza los swatches de la paleta activa en `#palette-bar`. */
export function buildPaletteUI() {
  if (typeof document === "undefined") return;
  const bar = document.getElementById("palette-bar");
  if (!bar || !state.paletteMap) return;
  applyPaletteViewCssVars();
  bar.innerHTML = "";
  const entries = Object.entries(state.paletteMap);
  const customSet = new Set(state.customColorIndices || []);
  const maxSwatches = 128;

  const baseEntries = [];
  for (const [idxStr, hexColor] of entries) {
    const idx = Number(idxStr);
    if (idx === 0 || idx === FREE_BRUSH_IDX || idx === FREE_SECONDARY_IDX || customSet.has(idx) || !hexColor) continue;
    baseEntries.push({ idx, hex: hexColor });
  }

  const cfg = getPaletteViewCfg();
  const needsUsage = cfg.sortMode === "usage" || Boolean(cfg.onlyUsed);
  const usageCounts = needsUsage
    ? computePaletteUsageCounts({
        layers: state.layers,
        grid: state.grid,
        frames: state.frames,
      })
    : null;

  const sortedEntries = sortPaletteEntries(baseEntries, {
    mode: cfg.sortMode,
    dir: cfg.sortDir,
    onlyUsed: Boolean(cfg.onlyUsed),
    usageCounts,
  });

  if (sortedEntries.length === 0 && cfg.onlyUsed) {
    const empty = document.createElement("div");
    empty.className = "palette-empty-hint";
    empty.textContent = i18n.t("palette.no_used_swatches");
    bar.appendChild(empty);
    renderActiveColorsIndicator();
    return;
  }

  let rendered = 0;
  for (const { idx, hex: hexColor, usage } of sortedEntries) {
    if (rendered >= maxSwatches) break;
    rendered++;

    const swatch = document.createElement("div");
    swatch.className = "color-swatch" + (idx === state.currentColorIndex ? " active" : "") + (idx === state.secondaryColorIndex ? " secondary-active" : "");
    swatch.style.backgroundColor = hexColor;
    const rampName = getRampLabel(idx);
    const usageTag = needsUsage ? ` · ${usage} px` : "";
    swatch.title = `[#${idx}] ${rampName} (${hexColor}${usageTag}) · Clic Izq: 1° | Clic Der: opciones`;
    swatch.addEventListener("click", () => { state.currentColorIndex = idx; highlightCurrentSwatch(); setStatus({ key: "log.swatch_p1", params: { idx, ramp: rampName, hex: hexColor } }); });
    swatch.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); openSwatchContextMenu(e.clientX, e.clientY, idx, hexColor, { isCustom: false }); });
    bindTouchLongPress(swatch, (cx, cy) => openSwatchContextMenu(cx, cy, idx, hexColor, { isCustom: false }));
    attachSwatchDeleteButton(swatch, idx, hexColor);
    bar.appendChild(swatch);
  }
  renderActiveColorsIndicator();

  const totalColors = entries.filter(([k, v]) => Number(k) !== 0 && v).length;
  if (totalColors > maxSwatches) {
    const note = document.createElement("div");
    note.style.cssText = "grid-column: 1 / -1; font-size: 10px; color: #a1a1aa; padding-top: 4px;";
    note.textContent = i18n.t("palette.trunc_note", { max: maxSwatches, total: totalColors });
    bar.appendChild(note);
  }
}

/** Renderiza la barra de muestras libres personalizadas aplicando el mismo orden/filtro visual. */
export function renderCustomPaletteUI() {
  if (typeof document === "undefined") return;
  const container = document.getElementById("custom-palette-bar");
  if (!container || !state.paletteMap) return;
  applyPaletteViewCssVars();
  container.innerHTML = "";

  const validEntries = state.customColorIndices
    .filter((idx) => Boolean(state.paletteMap[idx]))
    .map((idx) => ({ idx, hex: state.paletteMap[idx] }));

  if (validEntries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "palette-empty-hint";
    empty.textContent = i18n.t("palette.no_custom_swatches");
    container.appendChild(empty);
    return;
  }

  const cfg = getPaletteViewCfg();
  const needsUsage = cfg.sortMode === "usage" || Boolean(cfg.onlyUsed);
  const usageCounts = needsUsage
    ? computePaletteUsageCounts({
        layers: state.layers,
        grid: state.grid,
        frames: state.frames,
      })
    : null;

  const sortedEntries = sortPaletteEntries(validEntries, {
    mode: cfg.sortMode,
    dir: cfg.sortDir,
    onlyUsed: Boolean(cfg.onlyUsed),
    usageCounts,
  });

  if (sortedEntries.length === 0 && cfg.onlyUsed) {
    const empty = document.createElement("div");
    empty.className = "palette-empty-hint";
    empty.textContent = i18n.t("palette.no_used_swatches");
    container.appendChild(empty);
    return;
  }

  for (const { idx, hex: col, usage } of sortedEntries) {
    const swatch = document.createElement("div");
    swatch.className = "color-swatch";
    swatch.style.background = col;
    const usageTag = needsUsage ? ` · ${usage} px` : "";
    swatch.title = `Color Libre #${idx}: ${col}${usageTag} (Clic Der: opciones)`;
    if (state.currentColorIndex === idx) swatch.classList.add("active");
    if (state.secondaryColorIndex === idx) swatch.classList.add("secondary-active");
    swatch.onclick = () => { state.currentColorIndex = idx; highlightCurrentSwatch(); setStatus({ key: "log.free_sel", params: { hex: col } }); };
    swatch.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); openSwatchContextMenu(e.clientX, e.clientY, idx, col); });
    bindTouchLongPress(swatch, (cx, cy) => openSwatchContextMenu(cx, cy, idx, col));
    attachSwatchDeleteButton(swatch, idx, col);
    container.appendChild(swatch);
  }
}

/** Actualiza los chips visuales de color primario (1°) y secundario (2°). */
export function renderActiveColorsIndicator() {
  if (typeof document === "undefined") return;
  const pEl = document.getElementById("primaryColorPreview");
  const sEl = document.getElementById("secondaryColorPreview");
  const pCol = state.paletteMap?.[state.currentColorIndex];
  const sIdx = state.secondaryColorIndex ?? 0;
  const sCol = sIdx !== 0 ? state.paletteMap?.[sIdx] : null;
  if (pEl) {
    pEl.classList.toggle("is-transparent", !pCol || state.currentColorIndex === 0);
    pEl.style.backgroundColor = pCol && state.currentColorIndex !== 0 ? pCol : "";
  }
  if (sEl) {
    sEl.classList.toggle("is-transparent", !sCol);
    sEl.style.backgroundColor = sCol || "";
  }
  const mP1 = document.getElementById("mobileP1Dot");
  const mP2 = document.getElementById("mobileP2Dot");
  if (mP1) mP1.style.backgroundColor = pCol && state.currentColorIndex !== 0 ? pCol : "transparent";
  if (mP2) mP2.style.backgroundColor = sCol || "transparent";
}

/** Intercambia el color primario (1°) y secundario (2°) si el secundario no es transparente. */
export function swapPrimarySecondaryColors() {
  const prevPrimary = state.currentColorIndex;
  const prevSecondary = state.secondaryColorIndex ?? 0;
  if (prevSecondary === 0) { setStatus({ key: "log.swap_transparent" }, true); return; }
  state.currentColorIndex = prevSecondary;
  state.secondaryColorIndex = prevPrimary;
  highlightCurrentSwatch();
  setStatus({ key: "log.colors_swapped" });
}

/** Restablece el color secundario (clic derecho) a transparente (0). */
export function resetSecondaryColorToTransparent() {
  state.secondaryColorIndex = 0;
  highlightCurrentSwatch();
  setStatus({ key: "log.p2_reset" });
}

/** Resalta el swatch correspondiente al color activo. */
export function highlightCurrentSwatch() {
  if (typeof document === "undefined") return;
  document.querySelectorAll(".color-swatch").forEach((el) => el.classList.remove("active", "secondary-active"));
  buildPaletteUI();
  renderCustomPaletteUI();
  renderActiveColorsIndicator();
  notify("palette:colorChanged");
}
