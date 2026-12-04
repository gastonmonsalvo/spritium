// @ts-check
/**
 * actionAvailability.js: Guardas declarativas contextuales para habilitar/deshabilitar
 * botones y ítems de menú según el estado actual del editor.
 */

import { subscribe } from "../core/state.js";
import { i18n } from "../i18n/I18nService.js";
import { buildActionContext, ACTION_GUARDS, evaluateAction } from "./actionAvailabilityCore.js";

export { buildActionContextFromState, buildActionContext, ACTION_GUARDS, evaluateAction } from "./actionAvailabilityCore.js";

/**
 * Sincroniza `disabled` y `title` de todos los controles `[data-action]` en el DOM.
 */
export function syncActionAvailability() {
  if (typeof document === "undefined") return;
  const ctx = buildActionContext();
  const els = document.querySelectorAll("[data-action]");
  for (const el of els) {
    const action = el.getAttribute("data-action");
    if (!action || !ACTION_GUARDS[action]) continue;
    const { enabled, reasonKey } = evaluateAction(action, ctx);
    if ("disabled" in el) /** @type {HTMLButtonElement} */ (el).disabled = !enabled;
    el.classList.toggle("is-disabled", !enabled);
    el.setAttribute("aria-disabled", String(!enabled));
    if (!enabled && reasonKey) {
      if (!el.hasAttribute("data-orig-title")) {
        el.setAttribute("data-orig-title", el.getAttribute("title") || "");
      }
      el.setAttribute("title", i18n.t(reasonKey));
    } else if (el.hasAttribute("data-orig-title")) {
      const orig = el.getAttribute("data-orig-title") || "";
      if (orig) el.setAttribute("title", orig);
      else el.removeAttribute("title");
      el.removeAttribute("data-orig-title");
    }
  }
}

let initialized = false;
let syncQueued = false;
let lastScheduledCtxKey = "";

function scheduleSyncActionAvailability() {
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => {
    syncQueued = false;
    const ctx = buildActionContext();
    const ctxKey = `${i18n.lang || ""}|${ctx.canUndo ? 1 : 0}${ctx.canRedo ? 1 : 0}${ctx.hasSelection ? 1 : 0}${ctx.hasClipboard ? 1 : 0}${ctx.locked ? 1 : 0}${ctx.canMergeDown ? 1 : 0}${ctx.multiSelected ? 1 : 0}${ctx.isTilemap ? 1 : 0}${ctx.hasFrames ? 1 : 0}${ctx.isPlaying ? 1 : 0}${ctx.freeTransform ? 1 : 0}`;
    if (ctxKey === lastScheduledCtxKey) return;
    lastScheduledCtxKey = ctxKey;
    syncActionAvailability();
  });
}

/** Suscribe la sincronización automática de disponibilidad contextual a los eventos del editor. */
export function initActionAvailability() {
  if (initialized) return;
  initialized = true;
  ["history", "dirty", "layers", "frames", "selection", "canvas:rendered"].forEach((topic) => {
    subscribe(topic, scheduleSyncActionAvailability);
  });
  if (typeof window !== "undefined") {
    i18n.addEventListener("langchange", scheduleSyncActionAvailability);
  }
  syncActionAvailability();
}
