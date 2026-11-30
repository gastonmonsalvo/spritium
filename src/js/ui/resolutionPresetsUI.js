// @ts-check
/**
 * resolutionPresetsUI.js: Helpers de UI para los selectores categorizados de resoluciones
 * pixel art y el panel en vivo de compatibilidad de escalado entero y tiles.
 */

import {
  RESOLUTION_PRESET_GROUPS,
  formatResolutionKey,
  parseResolutionValue,
  findMatchingResolutionPreset,
  computeAspectRatio,
  computeIntegerScalingReport,
} from "../core/resolutionPresetsCore.js";
import { i18n } from "../i18n/I18nService.js";
import { escapeHtml } from "./components/uiHtml.js";

/**
 * Genera los `<optgroup>` y `<option>` de resoluciones categorizadas para un `<select>`.
 * @param {{
 *   selectedValue?: string,
 *   includeCustom?: boolean,
 *   includePrompt?: boolean,
 * }} [options]
 * @returns {string}
 */
export function renderResolutionPresetOptionsHtml({
  selectedValue = "64x64",
  includeCustom = false,
  includePrompt = false,
} = {}) {
  const parts = [];
  if (includePrompt) {
    parts.push(
      `<option value="" data-i18n="res.preset.choose">${escapeHtml(i18n.t("res.preset.choose"))}</option>`,
    );
  }

  for (const group of RESOLUTION_PRESET_GROUPS) {
    const groupLabel = escapeHtml(i18n.t(group.labelKey));
    const opts = group.presets
      .map((p) => {
        const val = formatResolutionKey(p.w, p.h);
        const sel = val === selectedValue ? " selected" : "";
        const showAspect = group.id === "ratio4x3" || group.id === "ratio3x2";
        const label = showAspect ? `${p.w}×${p.h} px (${p.aspect})` : `${p.w}×${p.h} px`;
        return `<option value="${val}"${sel}>${escapeHtml(label)}</option>`;
      })
      .join("");
    parts.push(`<optgroup label="${groupLabel}">${opts}</optgroup>`);
  }

  if (includeCustom) {
    const sel = selectedValue === "custom" ? " selected" : "";
    parts.push(
      `<option value="custom" data-divider-before="true"${sel} data-i18n="pm.custom_size">${escapeHtml(i18n.t("pm.custom_size"))}</option>`,
    );
  }

  return parts.join("");
}

/**
 * Renderiza el diagnóstico compacto de aspecto, escalado entero (720p/1080p/1440p/4K) y tiles.
 * @param {number} w
 * @param {number} h
 * @returns {string}
 */
export function renderIntegerScalingReportHtml(w, h) {
  const rw = Math.max(1, Math.round(Number(w) || 0));
  const rh = Math.max(1, Math.round(Number(h) || 0));
  if (rw < 1 || rh < 1) return "";

  const report = computeIntegerScalingReport(rw, rh);
  const pillsHtml = report.targets
    .map((t) => {
      const cls =
        t.status === "exact"
          ? "is-exact"
          : t.status === "fit"
            ? "is-fit"
            : "is-fractional";
      const suffix =
        t.status === "exact"
          ? `×${t.scale}`
          : t.status === "fit"
            ? `×${t.scale}*`
            : "—";
      const title =
        t.status === "exact"
          ? i18n.t("res.scale.tip_exact", { target: t.label, scale: t.scale, w: t.outW, h: t.outH })
          : t.status === "fit"
            ? i18n.t("res.scale.tip_fit", { target: t.label, scale: t.scale, w: t.outW, h: t.outH })
            : i18n.t("res.scale.tip_frac", { target: t.label, w: t.targetW, h: t.targetH });
      return `<span class="res-scale-pill ${cls}" title="${escapeHtml(title)}">${escapeHtml(t.label)} <strong>${escapeHtml(suffix)}</strong></span>`;
    })
    .join("");

  const exactTiles = report.tileFits.filter((t) => t.exact);
  const tilesSummary = exactTiles.length
    ? exactTiles.map((t) => `${t.tileSize}px (${t.cols}×${t.rows})`).join(" · ")
    : i18n.t("res.tiles.none");

  const orientTag = report.isPortrait ? ` · ${i18n.t("res.orient.vertical")}` : "";

  return `
    <div class="res-info-header">
      <span>${escapeHtml(i18n.t("res.info.aspect"))}: <strong>${escapeHtml(report.aspect.label)}</strong>${escapeHtml(orientTag)}</span>
      <span class="res-info-dims">${rw}×${rh} px</span>
    </div>
    <div class="res-scale-pills" aria-label="${escapeHtml(i18n.t("res.info.integer_scaling"))}">
      ${pillsHtml}
    </div>
    <div class="res-info-tiles">
      <span>${escapeHtml(i18n.t("res.info.tiles"))}:</span>
      <strong>${escapeHtml(tilesSummary)}</strong>
    </div>
  `;
}

/**
 * Actualiza un contenedor de diagnóstico de resolución y la etiqueta de su botón toggle.
 * @param {string} elementId
 * @param {number} w
 * @param {number} h
 * @param {string} [toggleLabelId]
 */
export function updateResolutionInfoBox(elementId, w, h, toggleLabelId = "") {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (el) el.innerHTML = renderIntegerScalingReportHtml(w, h);
  if (toggleLabelId) {
    const lbl = document.getElementById(toggleLabelId);
    if (lbl) {
      const rw = Math.max(1, Math.round(Number(w) || 64));
      const rh = Math.max(1, Math.round(Number(h) || 64));
      const ratio = computeAspectRatio(rw, rh).label;
      lbl.textContent = `${ratio} · ${i18n.t("res.toggle_scale_info")}`;
    }
  }
}

/**
 * Alterna la visibilidad del panel de proporción y escalado entero en modales.
 * @param {string} boxId
 * @param {string} btnId
 */
export function toggleResolutionScaleInfo(boxId, btnId) {
  if (typeof document === "undefined") return;
  const box = document.getElementById(boxId);
  const btn = document.getElementById(btnId);
  if (!box) return;
  const willOpen = box.style.display === "none";
  box.style.display = willOpen ? "flex" : "none";
  if (btn) {
    btn.classList.toggle("active", willOpen);
    btn.setAttribute("aria-expanded", String(willOpen));
  }
}

/**
 * Valida los inputs numéricos de ancho/alto de resolución dentro de `[1, maxDim]` y muestra error en UI si falla.
 * @param {string} wId
 * @param {string} hId
 * @param {string} errId
 * @param {number} [maxDim=1024]
 * @returns {{ ok: boolean, w: number, h: number }}
 */
export function validateResolutionInputs(wId, hId, errId, maxDim = 1024) {
  if (typeof document === "undefined") return { ok: true, w: 64, h: 64 };
  const wEl = /** @type {HTMLInputElement | null} */ (document.getElementById(wId));
  const hEl = /** @type {HTMLInputElement | null} */ (document.getElementById(hId));
  const errEl = document.getElementById(errId);
  const rawW = Number(wEl?.value);
  const rawH = Number(hEl?.value);

  const validW = Number.isFinite(rawW) && rawW >= 1 && rawW <= maxDim;
  const validH = Number.isFinite(rawH) && rawH >= 1 && rawH <= maxDim;

  if (!validW || !validH) {
    if (errEl) {
      errEl.textContent = i18n.t("res.validation.range", { min: 1, max: maxDim });
      errEl.style.display = "block";
    }
    (!validW ? wEl : hEl)?.focus();
    return { ok: false, w: 0, h: 0 };
  }

  if (errEl) errEl.style.display = "none";
  return { ok: true, w: Math.round(rawW), h: Math.round(rawH) };
}

/**
 * Oculta el mensaje de error de validación de resolución asociado a `errId`.
 * @param {string} errId
 */
export function clearResolutionError(errId) {
  if (typeof document === "undefined") return;
  const errEl = document.getElementById(errId);
  if (errEl) errEl.style.display = "none";
}

/**
 * Sincroniza el selector de preset y el panel de escalado dentro de `#customResModal`.
 */
export function syncCustomResModalUI() {
  if (typeof document === "undefined") return;
  clearResolutionError("customResError");
  const wEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResW"));
  const hEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResH"));
  const presetEl = /** @type {HTMLSelectElement | null} */ (document.getElementById("customResPreset"));
  const w = Math.max(1, Math.round(Number(wEl?.value || 64)));
  const h = Math.max(1, Math.round(Number(hEl?.value || 64)));

  if (presetEl) {
    const match = findMatchingResolutionPreset(w, h);
    presetEl.value = match ? formatResolutionKey(match.w, match.h) : "";
  }
  updateResolutionInfoBox("customResScaleInfo", w, h, "customResScaleToggleLabel");
}

/**
 * Reconstruye los `<optgroup>` traducidos en `#customResPreset` y `#newDocSize` al cambiar idioma.
 */
export function rebuildResolutionPresetSelects() {
  if (typeof document === "undefined") return;
  const newDocSel = /** @type {HTMLSelectElement | null} */ (document.getElementById("newDocSize"));
  if (newDocSel) {
    const prev = newDocSel.value || "64x64";
    newDocSel.innerHTML = renderResolutionPresetOptionsHtml({
      selectedValue: prev,
      includeCustom: true,
    });
    newDocSel.value = prev;
  }

  const customSel = /** @type {HTMLSelectElement | null} */ (document.getElementById("customResPreset"));
  if (customSel) {
    const prev = customSel.value || "";
    customSel.innerHTML = renderResolutionPresetOptionsHtml({
      selectedValue: prev,
      includePrompt: true,
    });
    customSel.value = prev;
  }
  syncCustomResModalUI();
}

/**
 * Aplica el preset elegido en `#customResPreset` a los campos W/H del modal de resolución.
 */
export function applyCustomResPresetSelection() {
  if (typeof document === "undefined") return;
  const presetEl = /** @type {HTMLSelectElement | null} */ (document.getElementById("customResPreset"));
  const parsed = parseResolutionValue(presetEl?.value);
  if (!parsed) return;
  const wEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResW"));
  const hEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResH"));
  if (wEl) wEl.value = String(parsed.w);
  if (hEl) hEl.value = String(parsed.h);
  updateResolutionInfoBox("customResScaleInfo", parsed.w, parsed.h, "customResScaleToggleLabel");
}

/**
 * Invierte Ancho ↔ Alto en los campos indicados y refresca el panel de escalado.
 * @param {string} wId
 * @param {string} hId
 * @param {string} infoId
 * @param {() => void} [afterSwap]
 */
export function swapResolutionInputs(wId, hId, infoId, afterSwap) {
  if (typeof document === "undefined") return;
  const wEl = /** @type {HTMLInputElement | null} */ (document.getElementById(wId));
  const hEl = /** @type {HTMLInputElement | null} */ (document.getElementById(hId));
  if (!wEl || !hEl) return;
  const prevW = wEl.value;
  wEl.value = hEl.value;
  hEl.value = prevW;
  updateResolutionInfoBox(infoId, Number(wEl.value || 64), Number(hEl.value || 64));
  if (afterSwap) afterSwap();
}
