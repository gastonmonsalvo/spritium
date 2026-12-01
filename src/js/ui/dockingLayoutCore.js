// @ts-check
/**
 * dockingLayoutCore.js: Lógica pura de posicionamiento flotante, anclajes por borde,
 * clamping al viewport y migración/parsing de layouts persistidos sin dependencias del DOM.
 */

/**
 * Calcula la posición flotante inicial por defecto para un módulo respecto al área de trabajo o viewport.
 * @param {{ right: number, top: number, width: number } | null | undefined} workspaceRect
 * @param {number} moduleWidth
 * @param {number} viewportW
 * @returns {{ left: number, top: number }}
 */
export function computeDefaultFloatPosition(workspaceRect, moduleWidth, viewportW) {
  const w = Number(moduleWidth) || 164;
  if (workspaceRect && workspaceRect.width > 0) {
    return {
      left: Math.max(12, Math.round(workspaceRect.right - w - 14)),
      top: Math.max(48, Math.round(workspaceRect.top + 12)),
    };
  }
  const vw = Number(viewportW) || 1280;
  return { left: Math.max(12, vw - w - 340), top: 52 };
}

/**
 * Clampea las coordenadas `(left, top)` de un panel flotante dentro de los márgenes seguros del viewport.
 * @param {{ left: number, top: number, width: number, height: number, viewportW: number, viewportH: number }} params
 * @returns {{ left: number, top: number }}
 */
export function clampFloatingPosition({ left, top, width, height, viewportW, viewportH }) {
  const vw = Number(viewportW) || 1280;
  const vh = Number(viewportH) || 800;
  const w = Number(width) || 276;
  const h = Number(height) || 168;
  const maxX = Math.max(8, vw - w - 8);
  const maxY = Math.max(44, vh - h - 8);
  return {
    left: Math.max(8, Math.min(maxX, Number(left) || 0)),
    top: Math.max(44, Math.min(maxY, Number(top) || 0)),
  };
}

/**
 * Calcula los metadatos de anclaje al borde más cercano del viewport (`left`/`right`, `top`/`bottom`).
 * @param {{ left: number, top: number, width: number, height: number, viewportW: number, viewportH: number }} params
 * @returns {{ anchorXEdge: "left" | "right", anchorXVal: number, anchorYEdge: "top" | "bottom", anchorYVal: number }}
 */
export function computeFloatAnchor({ left, top, width, height, viewportW, viewportH }) {
  const w = Number(width) || 276;
  const h = Number(height) || 160;
  const vw = Number(viewportW) || 1280;
  const vh = Number(viewportH) || 800;
  const isRight = left + w / 2 > vw / 2;
  const isBottom = top + h / 2 > vh / 2;
  return {
    anchorXEdge: isRight ? "right" : "left",
    anchorXVal: Math.round(isRight ? vw - left : left),
    anchorYEdge: isBottom ? "bottom" : "top",
    anchorYVal: Math.round(isBottom ? vh - top : top),
  };
}

/**
 * Resuelve las coordenadas objetivo al recalcular un panel flotante tras un resize de ventana.
 * @param {{
 *   anchorXEdge?: string,
 *   anchorXVal?: number | string,
 *   anchorYEdge?: string,
 *   anchorYVal?: number | string,
 *   fallbackLeft: number,
 *   fallbackTop: number,
 *   viewportW: number,
 *   viewportH: number,
 * }} params
 * @returns {{ left: number, top: number }}
 */
export function resolveReclampedFloatTarget({
  anchorXEdge,
  anchorXVal,
  anchorYEdge,
  anchorYVal,
  fallbackLeft,
  fallbackTop,
  viewportW,
  viewportH,
}) {
  const vw = Number(viewportW) || 1280;
  const vh = Number(viewportH) || 800;
  const hasX = anchorXVal !== undefined && anchorXVal !== null && anchorXVal !== "" && Number.isFinite(Number(anchorXVal));
  const hasY = anchorYVal !== undefined && anchorYVal !== null && anchorYVal !== "" && Number.isFinite(Number(anchorYVal));
  const xNum = Number(anchorXVal);
  const yNum = Number(anchorYVal);
  return {
    left: hasX ? (anchorXEdge === "right" ? vw - xNum : xNum) : fallbackLeft,
    top: hasY ? (anchorYEdge === "bottom" ? vh - yNum : yNum) : fallbackTop,
  };
}

/**
 * Parsea y migra un payload de layout v2 o v1 (eliminando la configuración obsoleta de `modulePreview` en v1).
 * @param {string | null | undefined} v2Raw
 * @param {string | null | undefined} legacyV1Raw
 * @returns {Record<string, any> | null}
 */
export function parseSavedLayoutPayload(v2Raw, legacyV1Raw = null) {
  if (typeof v2Raw === "string" && v2Raw.trim()) {
    try {
      const parsed = JSON.parse(v2Raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof legacyV1Raw === "string" && legacyV1Raw.trim()) {
    try {
      const parsed = JSON.parse(legacyV1Raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const copy = { ...parsed };
        delete copy.modulePreview;
        return copy;
      }
    } catch {
      return null;
    }
  }
  return null;
}
