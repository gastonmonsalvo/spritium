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
        const star = p.recommended ? " ★" : "";
        const desc = p.labelKey ? ` — ${i18n.t(p.labelKey)}` : "";
        const aspectTag = group.id === "square" ? "" : ` (${p.aspect})`;
        const label = `${p.w}×${p.h} px${aspectTag}${desc}${star}`;
        return `<option value="${val}"${sel}>${escapeHtml(label)}</option>`;
      })
      .join("");
    parts.push(`<optgroup label="${groupLabel}">${opts}</optgroup>`);
  }

  if (includeCustom) {
    const sel = selectedValue === "custom" ? " selected" : "";
    parts.push(
      `<option value="custom"${sel} data-i18n="pm.custom_size">${escapeHtml(i18n.t("pm.custom_size"))}</option>`,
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
  if (rw < 4 || rh < 4) return "";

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
 * Actualiza un contenedor de diagnóstico de resolución.
 * @param {string} elementId
 * @param {number} w
 * @param {number} h
 */
export function updateResolutionInfoBox(elementId, w, h) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (!el) return;
  el.innerHTML = renderIntegerScalingReportHtml(w, h);
}

/**
 * Sincroniza el selector de preset y el panel de escalado dentro de `#customResModal`.
 */
export function syncCustomResModalUI() {
  if (typeof document === "undefined") return;
  const wEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResW"));
  const hEl = /** @type {HTMLInputElement | null} */ (document.getElementById("customResH"));
  const presetEl = /** @type {HTMLSelectElement | null} */ (document.getElementById("customResPreset"));
  const w = Math.max(4, Math.round(Number(wEl?.value || 64)));
  const h = Math.max(4, Math.round(Number(hEl?.value || 64)));

  if (presetEl) {
    const match = findMatchingResolutionPreset(w, h);
    presetEl.value = match ? formatResolutionKey(match.w, match.h) : "";
  }
  updateResolutionInfoBox("customResScaleInfo", w, h);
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
  updateResolutionInfoBox("customResScaleInfo", parsed.w, parsed.h);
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
