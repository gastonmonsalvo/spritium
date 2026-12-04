// @ts-check
/**
 * hueShiftUI.js: Controlador del módulo dockeable/flotante Hue Shift (rampa interactiva,
 * candado de base, controles DARK/LIGHT y visibilidad persistida en localStorage).
 */

import { state, subscribe } from "../core/state.js";
import { i18n } from "../i18n/I18nService.js";
import { setStatus, refreshIcons } from "../ui/status.js";
import { syncDockContainersVisibility } from "../ui/dockingLayoutStorage.js";
import {
  prepareFreeColor,
  registerColor,
  highlightCurrentSwatch,
} from "./paletteManager.js";
import {
  HUE_SHIFT_CONFIG_KEY,
  HUE_SHIFT_VISIBLE_KEY,
  DEFAULT_HUE_SHIFT_CONFIG,
  normalizeHueShiftConfig,
  computeHueShiftRamp,
} from "./hueShiftCore.js";

let hueShiftConfig = normalizeHueShiftConfig(DEFAULT_HUE_SHIFT_CONFIG);
let initialized = false;

function getCurrentPrimaryHex() {
  const idx = state.currentColorIndex;
  const col = idx && state.paletteMap?.[idx];
  return typeof col === "string" && col.trim() ? col.trim() : "#5522dd";
}

function loadSavedConfig() {
  try {
    const raw = localStorage.getItem(HUE_SHIFT_CONFIG_KEY);
    if (raw) hueShiftConfig = normalizeHueShiftConfig(JSON.parse(raw));
  } catch {
    hueShiftConfig = normalizeHueShiftConfig(DEFAULT_HUE_SHIFT_CONFIG);
  }
}

function saveConfig() {
  try {
    localStorage.setItem(HUE_SHIFT_CONFIG_KEY, JSON.stringify(hueShiftConfig));
  } catch {
    /* ignore storage errors */
  }
}

function syncLockButtonUI() {
  const btn = document.getElementById("btnHueShiftLock");
  if (!btn) return;
  btn.classList.toggle("active", hueShiftConfig.locked);
  const titleKey = hueShiftConfig.locked ? "hueshift.unlock" : "hueshift.lock";
  btn.title = i18n.t(titleKey);
  btn.setAttribute("aria-label", i18n.t(titleKey));
  btn.innerHTML = `<i data-lucide="${hueShiftConfig.locked ? "lock" : "unlock"}" class="ui-icon-sm"></i>`;
  refreshIcons(btn);
}

function syncInputsFromConfig() {
  const map = [
    ["hsDarkHue", hueShiftConfig.dark.hue],
    ["hsDarkSat", hueShiftConfig.dark.sat],
    ["hsDarkLight", hueShiftConfig.dark.light],
    ["hsDarkMult", hueShiftConfig.dark.multiplier],
    ["hsLightHue", hueShiftConfig.light.hue],
    ["hsLightSat", hueShiftConfig.light.sat],
    ["hsLightLight", hueShiftConfig.light.light],
    ["hsLightMult", hueShiftConfig.light.multiplier],
  ];
  for (const [id, val] of map) {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    if (el && Number(el.value) !== val) el.value = String(val);
    const rangeEl = /** @type {HTMLInputElement|null} */ (document.getElementById(`${id}Range`));
    if (rangeEl && Number(rangeEl.value) !== val) rangeEl.value = String(val);
  }

  for (const btn of document.querySelectorAll("[data-hs-invert]")) {
    const el = /** @type {HTMLElement} */ (btn);
    const [branch, field] = (el.dataset.hsInvert || "").split(".");
    const dirKey = `${field}Dir`;
    const curDir = hueShiftConfig[branch]?.[dirKey];
    const defDir = DEFAULT_HUE_SHIFT_CONFIG[branch]?.[dirKey];
    el.classList.toggle("active", curDir !== defDir);
  }
  syncLockButtonUI();
}

/** Renderiza la tira de swatches de Hue Shift a partir del color base efectivo. */
export function renderHueShiftRamp() {
  if (typeof document === "undefined") return;
  const rampEl = document.getElementById("hueShiftRamp");
  if (!rampEl) return;

  const baseHex =
    hueShiftConfig.locked && hueShiftConfig.lockedHex
      ? hueShiftConfig.lockedHex
      : getCurrentPrimaryHex();
  const ramp = computeHueShiftRamp(baseHex, hueShiftConfig);

  rampEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (const item of ramp) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `hue-shift-swatch${item.isBase ? " is-base" : ""}`;
    btn.style.backgroundColor = item.hex;
    btn.dataset.hsHex = item.hex;
    btn.dataset.hsRole = item.role;
    btn.title = item.hex.toUpperCase();
    btn.setAttribute("aria-label", item.hex.toUpperCase());

    btn.addEventListener("click", () => {
      prepareFreeColor(item.hex, "primary");
      highlightCurrentSwatch();
    });
    btn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      prepareFreeColor(item.hex, "secondary");
    });
    frag.appendChild(btn);
  }
  rampEl.appendChild(frag);
}

/**
 * Muestra u oculta el panel dockeable/flotante `Hue Shift` y persiste su estado.
 * @param {boolean | null} [force=null]
 */
export function toggleHueShiftPanel(force = null) {
  if (typeof document === "undefined") return;
  const mod = document.getElementById("moduleHueShift");
  if (!mod) return;

  const isCurrentlyVisible = mod.style.display !== "none";
  const nextVisible = typeof force === "boolean" ? force : !isCurrentlyVisible;
  mod.style.display = nextVisible ? "" : "none";
  document.getElementById("menuHueShiftPanel")?.classList.toggle("active", nextVisible);
  try {
    localStorage.setItem(HUE_SHIFT_VISIBLE_KEY, nextVisible ? "1" : "0");
  } catch {
    /* ignore storage errors */
  }
  syncDockContainersVisibility();
  if (nextVisible) {
    syncInputsFromConfig();
    renderHueShiftRamp();
  }
}

/** Inicializa el panel Hue Shift, sus listeners y la sincronización reactiva de color. */
export function initHueShiftPanel() {
  if (typeof document === "undefined" || initialized) return;
  initialized = true;
  loadSavedConfig();

  const mod = document.getElementById("moduleHueShift");
  if (!mod) return;

  const bindField = (id, branch, field) => {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    const rangeEl = /** @type {HTMLInputElement|null} */ (document.getElementById(`${id}Range`));
    const applyValue = (rawVal, peerEl) => {
      if (rawVal === "") return;
      hueShiftConfig = normalizeHueShiftConfig({
        ...hueShiftConfig,
        [branch]: { ...hueShiftConfig[branch], [field]: Number(rawVal) },
      });
      const normalizedVal = hueShiftConfig[branch][field];
      if (peerEl && Number(peerEl.value) !== normalizedVal) {
        peerEl.value = String(normalizedVal);
      }
      saveConfig();
      renderHueShiftRamp();
    };
    if (el) {
      el.addEventListener("input", () => applyValue(el.value, rangeEl));
      el.addEventListener("change", () => {
        applyValue(el.value, rangeEl);
        syncInputsFromConfig();
      });
    }
    if (rangeEl) {
      rangeEl.addEventListener("input", () => applyValue(rangeEl.value, el));
      rangeEl.addEventListener("change", () => {
        applyValue(rangeEl.value, el);
        syncInputsFromConfig();
      });
    }
  };

  bindField("hsDarkHue", "dark", "hue");
  bindField("hsDarkSat", "dark", "sat");
  bindField("hsDarkLight", "dark", "light");
  bindField("hsDarkMult", "dark", "multiplier");
  bindField("hsLightHue", "light", "hue");
  bindField("hsLightSat", "light", "sat");
  bindField("hsLightLight", "light", "light");
  bindField("hsLightMult", "light", "multiplier");

  for (const btn of mod.querySelectorAll("[data-hs-invert]")) {
    const el = /** @type {HTMLElement} */ (btn);
    el.addEventListener("click", () => {
      const [branch, field] = (el.dataset.hsInvert || "").split(".");
      const dirKey = `${field}Dir`;
      if (!hueShiftConfig[branch]) return;
      hueShiftConfig[branch][dirKey] = hueShiftConfig[branch][dirKey] === 1 ? -1 : 1;
      saveConfig();
      syncInputsFromConfig();
      renderHueShiftRamp();
    });
  }

  document.getElementById("btnHueShiftLock")?.addEventListener("click", () => {
    hueShiftConfig.locked = !hueShiftConfig.locked;
    hueShiftConfig.lockedHex = hueShiftConfig.locked ? getCurrentPrimaryHex() : null;
    saveConfig();
    syncLockButtonUI();
    renderHueShiftRamp();
  });

  document.getElementById("btnHueShiftAddRamp")?.addEventListener("click", () => {
    const baseHex =
      hueShiftConfig.locked && hueShiftConfig.lockedHex
        ? hueShiftConfig.lockedHex
        : getCurrentPrimaryHex();
    const ramp = computeHueShiftRamp(baseHex, hueShiftConfig);
    let added = 0;
    for (const s of ramp) {
      const res = registerColor(s.hex);
      if (!res?.alreadyExists) added += 1;
    }
    setStatus({ key: "log.hueshift_ramp_added", params: { count: added } });
  });

  document.getElementById("btnHueShiftReset")?.addEventListener("click", () => {
    hueShiftConfig = normalizeHueShiftConfig(DEFAULT_HUE_SHIFT_CONFIG);
    saveConfig();
    syncInputsFromConfig();
    renderHueShiftRamp();
  });

  let startVisible = false;
  try {
    startVisible = localStorage.getItem(HUE_SHIFT_VISIBLE_KEY) === "1";
  } catch {
    startVisible = false;
  }
  mod.style.display = startVisible ? "" : "none";
  document.getElementById("menuHueShiftPanel")?.classList.toggle("active", startVisible);
  syncInputsFromConfig();
  if (startVisible) renderHueShiftRamp();

  subscribe("palette:colorChanged", () => {
    if (mod.style.display !== "none" && !hueShiftConfig.locked) {
      renderHueShiftRamp();
    }
  });
  if (typeof window !== "undefined") {
    i18n.addEventListener("langchange", () => syncLockButtonUI());
  }
}
