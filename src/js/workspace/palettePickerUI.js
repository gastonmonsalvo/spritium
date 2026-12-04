// @ts-check
/**
 * palettePickerUI.js: Popover visual de selección de paletas con pestañas Preset/Custom,
 * búsqueda rápida y previsualización de swatches en tarjetas.
 */

import { state, subscribe } from "../core/state.js";
import { i18n } from "../i18n/I18nService.js";
import {
  getPaletteDisplayName,
  getPaletteDisplayDesc,
  applyTheme,
} from "./paletteThemeService.js";
import { createNewCustomPalette } from "./paletteIO.js";
import { isMobileViewport } from "../ui/viewport.js";
import {
  classifyPaletteEntry,
  extractPalettePreviewSwatches,
  buildPalettePickerGroups,
} from "./palettePickerCore.js";

let isPaletteMenuOpen = false;
let activeTab = "preset";
let searchQuery = "";
let initialized = false;

function positionPaletteMenu() {
  const trigger = document.getElementById("btnPaletteDropdown");
  const menu = document.getElementById("paletteDropdownMenu");
  if (!trigger || !menu) return;
  if (menu.parentElement !== document.body) {
    document.body.appendChild(menu);
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (isMobileViewport(vw)) {
    const width = Math.min(340, vw - 24);
    const maxH = Math.min(440, vh - 80);
    menu.style.width = `${width}px`;
    menu.style.maxHeight = `${maxH}px`;
    const menuH = Math.min(maxH, menu.scrollHeight || 340);
    menu.style.left = `${Math.max(12, Math.round((vw - width) / 2))}px`;
    menu.style.top = `${Math.max(24, Math.round((vh - menuH) / 2))}px`;
    return;
  }

  const rect = trigger.getBoundingClientRect();
  const width = Math.min(vw - 16, Math.min(310, Math.max(256, Math.round(rect.width))));
  const maxH = Math.min(370, vh - 24);
  menu.style.width = `${width}px`;
  menu.style.maxHeight = `${maxH}px`;
  const menuH = Math.min(maxH, menu.scrollHeight || 320);
  const left = Math.max(8, Math.min(vw - width - 8, rect.right - width));
  const fitsBelow = rect.bottom + 4 + menuH <= vh - 8;
  const top = fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - menuH - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

/** Cierra el menú desplegable visual de paletas. */
export function closePalettePickerMenu() {
  if (!isPaletteMenuOpen) return;
  isPaletteMenuOpen = false;
  const menu = document.getElementById("paletteDropdownMenu");
  const trigger = document.getElementById("btnPaletteDropdown");
  if (menu) menu.classList.remove("open");
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function renderTriggerSummary() {
  const nameEl = document.getElementById("activePaletteName");
  const countEl = document.getElementById("activePaletteCount");
  const stripEl = document.getElementById("activePaletteStrip");
  if (!nameEl && !stripEl) return;

  const key = state.currentThemeKey || "db32";
  const entry = state.themesCatalog?.[key] || null;
  const displayName = getPaletteDisplayName(key, entry) || key;
  const sourceColors =
    key === "original" && state.originalImport?.paletteMap
      ? state.originalImport.paletteMap
      : entry?.colors || entry?.palette || state.paletteMap || {};
  const { swatches, totalCount } = extractPalettePreviewSwatches(sourceColors, 10);

  if (nameEl) nameEl.textContent = displayName;
  if (countEl) countEl.textContent = String(totalCount);
  if (stripEl) {
    stripEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (let i = 0; i < swatches.length; i++) {
      const chip = document.createElement("span");
      chip.className = "palette-trigger-swatch";
      chip.style.backgroundColor = swatches[i];
      frag.appendChild(chip);
    }
    stripEl.appendChild(frag);
  }
}

function renderPaletteCards() {
  const listEl = document.getElementById("paletteCardsList");
  const tabPreset = document.getElementById("paletteTabPreset");
  const tabCustom = document.getElementById("paletteTabCustom");
  if (!listEl) return;

  const { presets, customs } = buildPalettePickerGroups({
    themesCatalog: state.themesCatalog,
    originalImport: state.originalImport,
    query: searchQuery,
    getName: (k, e) => getPaletteDisplayName(k, e),
    getDesc: (k, e) => getPaletteDisplayDesc(k, e),
    maxSwatches: 64,
  });

  if (tabPreset) tabPreset.classList.toggle("active", activeTab === "preset");
  if (tabCustom) tabCustom.classList.toggle("active", activeTab === "custom");

  const items = activeTab === "custom" ? customs : presets;
  listEl.innerHTML = "";

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "palette-picker-empty";
    empty.textContent = i18n.t(
      activeTab === "custom" ? "palette.empty_custom" : "palette.empty_search",
    );
    listEl.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const card of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `palette-card${card.key === state.currentThemeKey ? " active" : ""}`;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(card.key === state.currentThemeKey));
    btn.dataset.paletteKey = card.key;
    if (card.desc) btn.title = card.desc;

    const head = document.createElement("div");
    head.className = "palette-card-header";
    const titleSpan = document.createElement("span");
    titleSpan.className = "palette-card-name";
    titleSpan.textContent = card.name;
    const countSpan = document.createElement("span");
    countSpan.className = "palette-card-count";
    countSpan.textContent = i18n.t("palette.colors_count", { count: card.totalCount });
    head.appendChild(titleSpan);
    head.appendChild(countSpan);

    const grid = document.createElement("div");
    grid.className = "palette-card-swatches";
    for (let i = 0; i < card.swatches.length; i++) {
      const sw = document.createElement("span");
      sw.className = "palette-swatch-mini";
      sw.style.backgroundColor = card.swatches[i];
      grid.appendChild(sw);
    }
    if (card.overflowCount > 0) {
      const more = document.createElement("span");
      more.className = "palette-swatch-more";
      more.textContent = `+${card.overflowCount}`;
      grid.appendChild(more);
    }

    btn.appendChild(head);
    btn.appendChild(grid);
    btn.addEventListener("click", () => {
      applyTheme(card.key, { recordHistory: true });
      closePalettePickerMenu();
      document.getElementById("btnPaletteDropdown")?.focus();
    });
    frag.appendChild(btn);
  }
  listEl.appendChild(frag);
}

/** Sincroniza el trigger cerrado y, si el popover está abierto, las tarjetas de paletas. */
export function syncPalettePickerUI() {
  if (typeof document === "undefined") return;
  renderTriggerSummary();
  if (isPaletteMenuOpen) {
    renderPaletteCards();
    positionPaletteMenu();
  }
}

function togglePaletteMenu(event) {
  event?.stopPropagation?.();
  const menu = document.getElementById("paletteDropdownMenu");
  const trigger = document.getElementById("btnPaletteDropdown");
  if (!menu || !trigger) return;

  isPaletteMenuOpen = !isPaletteMenuOpen;
  if (isPaletteMenuOpen) {
    const curEntry = state.themesCatalog?.[state.currentThemeKey];
    activeTab = classifyPaletteEntry(state.currentThemeKey, curEntry);
    renderPaletteCards();
    menu.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    positionPaletteMenu();
  } else {
    menu.classList.remove("open");
    trigger.setAttribute("aria-expanded", "false");
  }
}

/** Inicializa listeners y suscripciones del selector visual de paletas. */
export function initPalettePickerUI() {
  if (typeof document === "undefined" || initialized) return;
  initialized = true;

  const trigger = document.getElementById("btnPaletteDropdown");
  const menu = document.getElementById("paletteDropdownMenu");
  const tabPreset = document.getElementById("paletteTabPreset");
  const tabCustom = document.getElementById("paletteTabCustom");
  const searchInput = /** @type {HTMLInputElement|null} */ (document.getElementById("paletteSearchInput"));
  const btnNew = document.getElementById("btnPalettePickerNew");

  trigger?.addEventListener("click", togglePaletteMenu);
  menu?.addEventListener("click", (e) => e.stopPropagation());

  tabPreset?.addEventListener("click", () => {
    activeTab = "preset";
    renderPaletteCards();
    positionPaletteMenu();
  });
  tabCustom?.addEventListener("click", () => {
    activeTab = "custom";
    renderPaletteCards();
    positionPaletteMenu();
  });

  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value || "";
    renderPaletteCards();
  });
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (searchQuery) {
        searchQuery = "";
        searchInput.value = "";
        renderPaletteCards();
      } else {
        closePalettePickerMenu();
        trigger?.focus();
      }
    }
  });

  btnNew?.addEventListener("click", () => {
    closePalettePickerMenu();
    createNewCustomPalette({ empty: true });
  });

  document.addEventListener("click", (e) => {
    if (!isPaletteMenuOpen) return;
    const target = /** @type {Node} */ (e.target);
    if (!menu?.contains(target) && !trigger?.contains(target)) {
      closePalettePickerMenu();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (isPaletteMenuOpen && e.key === "Escape") {
      closePalettePickerMenu();
      trigger?.focus();
    }
  });
  window.addEventListener("resize", () => {
    if (isPaletteMenuOpen) positionPaletteMenu();
  });

  subscribe("palette:catalogChanged", () => {
    syncPalettePickerUI();
  });
  if (typeof window !== "undefined") {
    i18n.addEventListener("langchange", () => syncPalettePickerUI());
  }
  syncPalettePickerUI();
}
