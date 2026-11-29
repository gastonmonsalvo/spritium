// @ts-check
/**
 * CustomResModal.js: Modal de resolución personalizada (N × M px).
 */

import { MAX_GRID_DIM } from "../../core/state.js";
import { i18n } from "../../i18n/I18nService.js";
import { escapeHtml } from "../components/uiHtml.js";
import {
  renderResolutionPresetOptionsHtml,
  renderIntegerScalingReportHtml,
} from "../resolutionPresetsUI.js";

/** Genera el HTML del modal de resolución personalizada. */
export function renderCustomResModal() {
  const presetOptions = renderResolutionPresetOptionsHtml({
    selectedValue: "",
    includePrompt: true,
  });

  return `
    <div id="customResModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="customResTitle" data-backdrop-close="self">
      <form class="modal-card" style="width: min(390px, 92vw)" data-submit="submitCustomResModal" novalidate>
        <div class="modal-header">
          <h3 id="customResTitle" data-i18n="modal.custom_res.title">${escapeHtml(i18n.t("modal.custom_res.title"))}</h3>
          <button type="button" class="tool-btn" data-action="closeCustomResModal" style="padding: 4px 8px">
            <i data-lucide="x" class="ui-icon-sm"></i>
          </button>
        </div>
        <div>
          <label for="customResPreset" data-i18n="modal.custom_res.preset">${escapeHtml(i18n.t("modal.custom_res.preset"))}</label>
          <select id="customResPreset" data-change="applyCustomResPresetSelection">
            ${presetOptions}
          </select>
        </div>
        <div class="res-custom-dims-row">
          <div>
            <label for="customResW" data-i18n="modal.custom_res.w">${escapeHtml(i18n.t("modal.custom_res.w"))}</label>
            <input type="number" id="customResW" min="1" max="${MAX_GRID_DIM}" value="64" data-input="syncCustomResModalUI" required />
          </div>
          <button type="button" class="tool-btn res-swap-btn" data-action="swapCustomResDims" data-i18n-title="res.swap_dims" title="${escapeHtml(i18n.t("res.swap_dims"))}">
            <i data-lucide="arrow-left-right" class="ui-icon-sm"></i>
          </button>
          <div>
            <label for="customResH" data-i18n="modal.custom_res.h">${escapeHtml(i18n.t("modal.custom_res.h"))}</label>
            <input type="number" id="customResH" min="1" max="${MAX_GRID_DIM}" value="64" data-input="syncCustomResModalUI" required />
          </div>
        </div>
        <div id="customResError" class="modal-validation-error" role="alert" style="display: none"></div>
        <button type="button" id="btnToggleCustomResScaleInfo" class="tool-btn res-scale-toggle-btn" data-action="toggleCustomResScaleInfo" aria-expanded="false" aria-controls="customResScaleInfo">
          <span id="customResScaleToggleLabel">1:1 · <span data-i18n="res.toggle_scale_info">${escapeHtml(i18n.t("res.toggle_scale_info"))}</span></span>
          <i data-lucide="chevron-down" class="ui-icon-sm"></i>
        </button>
        <div id="customResScaleInfo" class="res-scale-info-box" style="display: none">
          ${renderIntegerScalingReportHtml(64, 64)}
        </div>
        <div class="modal-actions">
          <button type="button" class="tool-btn" data-action="closeCustomResModal" data-i18n="opt.cancel">${escapeHtml(i18n.t("opt.cancel"))}</button>
          <button type="submit" class="btn-primary" data-i18n="opt.apply">${escapeHtml(i18n.t("opt.apply"))}</button>
        </div>
      </form>
    </div>
  `;
}
