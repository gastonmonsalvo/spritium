// @ts-check
/**
 * symmetryDragCore.js: Núcleo puro de hit-testing de ejes/pivote/handles de simetría
 * y cálculo de desplazamiento sin colisiones con herramientas ni dependencias de DOM.
 */

export const ALT_CENTER_SHAPE_TOOLS = new Set(["line", "rect", "circle", "triangle"]);

/**
 * Determina qué ejes y elementos de simetría están visibles/activos.
 * @param {{
 *   mirrorH?: boolean,
 *   mirrorV?: boolean,
 *   mirrorDiagMain?: boolean,
 *   mirrorDiagAnti?: boolean,
 *   mirrorRadial?: string,
 * }} st
 */
export function getVisibleSymmetryAxesFlags(st) {
  const isRadial90 = st?.mirrorRadial === "rot90";
  const isRadial45 = st?.mirrorRadial === "oct45";
  const showX = Boolean(st?.mirrorH || isRadial90 || isRadial45);
  const showY = Boolean(st?.mirrorV || isRadial90 || isRadial45);
  const showDiagMain = Boolean(st?.mirrorDiagMain || isRadial45);
  const showDiagAnti = Boolean(st?.mirrorDiagAnti || isRadial45);
  const showPivot = Boolean(isRadial90 || isRadial45 || (showX && showY) || showDiagMain || showDiagAnti);
  return { showX, showY, showDiagMain, showDiagAnti, showPivot };
}

/**
 * Evalúa si el puntero `(rawX, rawY)` en coordenadas de grilla toca un handle de borde,
 * el pivote central o una línea de simetría activa.
 * @param {{
 *   rawX: number,
 *   rawY: number,
 *   axisX: number,
 *   axisY: number,
 *   gridW: number,
 *   gridH: number,
 *   screenCellPx: number,
 *   flags: { showX: boolean, showY: boolean, showDiagMain: boolean, showDiagAnti: boolean, showPivot: boolean },
 * }} params
 * @returns {{ target: "x" | "y" | "pivot", cursor: string, isEdgeHandle: boolean, grabDx: number, grabDy: number } | null}
 */
export function hitTestSymmetryHandle({
  rawX,
  rawY,
  axisX,
  axisY,
  gridW,
  gridH,
  screenCellPx,
  flags,
}) {
  if (!flags) return null;
  const pxPerCell = Math.max(0.25, Number(screenCellPx) || 1);
  const handleTol = Math.max(0.6, 10 / pxPerCell);
  const lineTol = Math.max(0.4, 8 / pxPerCell);

  // 1. Pivote central (cuando hay 2+ ejes, diagonal o radial)
  if (flags.showPivot && Math.hypot(rawX - axisX, rawY - axisY) <= handleTol) {
    return {
      target: "pivot",
      cursor: "move",
      isEdgeHandle: false,
      grabDx: rawX - axisX,
      grabDy: rawY - axisY,
    };
  }

  // 2. Líneas dentro del lienzo (eje individual o diagonal)
  if (flags.showX && Math.abs(rawX - axisX) <= lineTol && rawY >= -lineTol && rawY <= gridH + lineTol) {
    return {
      target: "x",
      cursor: "col-resize",
      isEdgeHandle: false,
      grabDx: rawX - axisX,
      grabDy: 0,
    };
  }

  if (flags.showY && Math.abs(rawY - axisY) <= lineTol && rawX >= -lineTol && rawX <= gridW + lineTol) {
    return {
      target: "y",
      cursor: "row-resize",
      isEdgeHandle: false,
      grabDx: 0,
      grabDy: rawY - axisY,
    };
  }

  if (flags.showDiagMain) {
    const distDiagMain = Math.abs((rawX - axisX) - (rawY - axisY)) / Math.SQRT2;
    if (distDiagMain <= lineTol) {
      return {
        target: "pivot",
        cursor: "move",
        isEdgeHandle: false,
        grabDx: rawX - axisX,
        grabDy: rawY - axisY,
      };
    }
  }

  if (flags.showDiagAnti) {
    const distDiagAnti = Math.abs((rawX - axisX) + (rawY - axisY)) / Math.SQRT2;
    if (distDiagAnti <= lineTol) {
      return {
        target: "pivot",
        cursor: "move",
        isEdgeHandle: false,
        grabDx: rawX - axisX,
        grabDy: rawY - axisY,
      };
    }
  }

  return null;
}

/**
 * Calcula las nuevas coordenadas `(axisX, axisY)` durante un arrastre de simetría,
 * respetando el eje bloqueado (`x`, `y` o `pivot`), offset de agarre y snap con Shift.
 * @param {{
 *   rawX: number,
 *   rawY: number,
 *   target: "x" | "y" | "pivot",
 *   grabDx?: number,
 *   grabDy?: number,
 *   gridW: number,
 *   gridH: number,
 *   centerMode?: "between" | "pixel",
 *   snapInteger?: boolean,
 *   currentAxisX: number,
 *   currentAxisY: number,
 * }} params
 * @returns {{ axisX: number, axisY: number }}
 */
export function computeSymmetryAxisUpdate({
  rawX,
  rawY,
  target,
  grabDx = 0,
  grabDy = 0,
  gridW,
  gridH,
  centerMode = "between",
  snapInteger = false,
  currentAxisX,
  currentAxisY,
}) {
  const clampHalf = (val, maxDim) => Math.max(0.5, Math.min(maxDim - 0.5, val));
  const clampInt = (val, maxDim) =>
    maxDim >= 2 ? Math.max(1, Math.min(maxDim - 1, val)) : 0.5;
  const snapCoord = (val, maxDim) => {
    if (snapInteger) {
      const center = maxDim / 2;
      if (Math.abs(val - center) < 0.5) return clampHalf(center, maxDim);
      return clampInt(Math.round(val), maxDim);
    }
    if (centerMode === "pixel") {
      return clampHalf(Math.floor(val) + 0.5, maxDim);
    }
    return clampInt(Math.round(val), maxDim);
  };

  const nextX =
    target === "x" || target === "pivot"
      ? snapCoord(rawX - grabDx, gridW)
      : currentAxisX;
  const nextY =
    target === "y" || target === "pivot"
      ? snapCoord(rawY - grabDy, gridH)
      : currentAxisY;

  return { axisX: nextX, axisY: nextY };
}
