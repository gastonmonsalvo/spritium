// @ts-check
/**
 * rulersCore.js: Cálculo puro de pasos de ticks, etiquetas y métricas de reglas
 * sin dependencias del DOM ni de CanvasRenderingContext2D.
 */

/**
 * Determina el paso adaptativo ideal de ticks según tamaño de grilla y píxeles por celda.
 * @param {number} gridSize
 * @param {number} cellPx
 * @returns {number}
 */
export function getTickStep(gridSize, cellPx) {
  const idealStep = 48 / Math.max(0.5, cellPx);
  const candidates = [1, 2, 4, 8, 16, 32, 64];
  let step = candidates.find((c) => c >= idealStep) || 64;
  if (gridSize <= 16) step = Math.min(step, 4);
  return step;
}

/**
 * Resuelve `tickStep` y `labelStep` (evitando colisión visual de etiquetas en modo fijo).
 * @param {number} gridSize
 * @param {number} cellPx
 * @param {{ mode?: string, step?: number } | null | undefined} rulerConfig
 * @returns {{ tickStep: number, labelStep: number }}
 */
export function resolveRulerSteps(gridSize, cellPx, rulerConfig) {
  if (rulerConfig?.mode === "fixed") {
    const requested = Math.max(1, Math.min(64, Math.round(Number(rulerConfig.step) || 8)));
    const tickMult = Math.max(1, Math.ceil(3 / Math.max(0.5, requested * cellPx)));
    const tickStep = requested * tickMult;
    const labelMult = Math.max(1, Math.ceil(28 / Math.max(0.5, tickStep * cellPx)));
    return { tickStep, labelStep: tickStep * labelMult };
  }
  const auto = getTickStep(gridSize, cellPx);
  return { tickStep: auto, labelStep: auto };
}

/**
 * Calcula las métricas completas de escala y pasos para ambas reglas.
 * @param {{
 *   w: number,
 *   h: number,
 *   zoom?: number,
 *   canvasPx: number,
 *   tiledMode?: string,
 *   rulerConfig?: { mode?: string, step?: number } | null,
 * }} params
 */
export function computeRulerMetrics({ w, h, zoom = 1, canvasPx, tiledMode = "none", rulerConfig }) {
  const maxDim = Math.max(w, h);
  const effectiveZoom = zoom || 1;
  const baseCell = Math.max(1, Math.round(canvasPx / maxDim));
  const cellPx = baseCell * effectiveZoom;
  const baseDisplayW = Math.round(w * baseCell * effectiveZoom);
  const baseDisplayH = Math.round(h * baseCell * effectiveZoom);

  const tilesX = tiledMode === "x" || tiledMode === "both" ? 3 : 1;
  const tilesY = tiledMode === "y" || tiledMode === "both" ? 3 : 1;
  const centerTx = tilesX > 1 ? 1 : 0;
  const centerTy = tilesY > 1 ? 1 : 0;
  const displayW = baseDisplayW * tilesX;
  const displayH = baseDisplayH * tilesY;
  const { tickStep: stepX, labelStep: labelStepX } = resolveRulerSteps(w, cellPx, rulerConfig);
  const { tickStep: stepY, labelStep: labelStepY } = resolveRulerSteps(h, cellPx, rulerConfig);

  return {
    baseCell,
    cellPx,
    baseDisplayW,
    baseDisplayH,
    tilesX,
    tilesY,
    centerTx,
    centerTy,
    displayW,
    displayH,
    stepX,
    labelStepX,
    stepY,
    labelStepY,
  };
}
