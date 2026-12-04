// @ts-check
/**
 * viewport.js: Única fuente de verdad en JS para el breakpoint de layout móvil
 * y la detección de puntero táctil (desacoplada del ancho de ventana).
 */

/** Ancho máximo (px CSS) para colapsar sidebars en drawers móviles. */
export const MOBILE_BREAKPOINT_PX = 768;

/**
 * Indica si el viewport actual corresponde al layout móvil (drawers inferiores).
 * @param {number} [width] Ancho explícito opcional (útil para tests unitarios).
 * @returns {boolean}
 */
export function isMobileViewport(width) {
  if (typeof width === "number" && Number.isFinite(width)) {
    return width <= MOBILE_BREAKPOINT_PX;
  }
  if (typeof window === "undefined") return false;
  return window.innerWidth <= MOBILE_BREAKPOINT_PX;
}

/**
 * Indica si el dispositivo reporta puntero primario táctil/grueso (`pointer: coarse`).
 * @returns {boolean}
 */
export function isCoarsePointer() {
  if (typeof window === "undefined") return false;
  return Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
}
