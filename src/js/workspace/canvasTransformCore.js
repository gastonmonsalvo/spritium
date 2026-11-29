// @ts-check
/**
 * canvasTransformCore.js: Operaciones puras sobre grillas 2D y selecciones para
 * recorte (`resizeCanvasCrop`) y remuestreo de resolución (`changeResolution`) sin DOM ni estado global.
 */

/**
 * Normaliza y clampea una dimensión de lienzo dentro de `[4, maxDim]`.
 * @param {number} value
 * @param {number} maxDim
 * @param {number} fallback
 * @returns {number}
 */
export function clampCanvasDimension(value, maxDim, fallback) {
  return Math.max(1, Math.min(maxDim, Math.round(Number(value) || fallback)));
}

/**
 * Recorta o expande con ceros (`0`) una grilla 2D a `(dstW, dstH)` manteniendo el origen `(0, 0)`.
 * @param {any[][]} oldGrid
 * @param {number} dstW
 * @param {number} dstH
 * @returns {any[][]}
 */
export function cropGrid2D(oldGrid, dstW, dstH) {
  return Array.from({ length: dstH }, (_, y) => {
    const row = new Array(dstW).fill(0);
    const srcRow = oldGrid?.[y];
    if (Array.isArray(srcRow)) {
      const copyW = Math.min(dstW, srcRow.length);
      for (let x = 0; x < copyW; x++) row[x] = srcRow[x] ?? 0;
    }
    return row;
  });
}

/**
 * Filtra un `Set<string>` de coordenadas `"x,y"` conservando únicamente las contenidas en `dstW × dstH`.
 * @param {Set<string> | null | undefined} selection
 * @param {number} dstW
 * @param {number} dstH
 * @returns {Set<string> | null}
 */
export function filterSelectionInBounds(selection, dstW, dstH) {
  if (!selection || selection.size === 0) return null;
  const kept = new Set();
  for (const key of selection) {
    const [sx, sy] = String(key).split(",").map(Number);
    if (sx >= 0 && sx < dstW && sy >= 0 && sy < dstH) kept.add(key);
  }
  return kept.size > 0 ? kept : null;
}

/**
 * Remuestrea una grilla 2D desde `(srcW, srcH)` hacia `(dstW, dstH)` usando muestreo dominante
 * para reducciones cuadradas o nearest-neighbor para el resto.
 * @param {any[][]} oldGrid
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} dstW
 * @param {number} dstH
 * @param {(grid: any[][], srcW: number, dstW: number, x: number, y: number) => any} sampleDominantFn
 * @returns {any[][]}
 */
export function resampleGrid2D(oldGrid, srcW, srcH, dstW, dstH, sampleDominantFn) {
  if (dstW === srcW && dstH === srcH) {
    return oldGrid.map((r) => [...r]);
  }
  const newGrid = [];
  if (dstW === dstH && srcW === srcH && dstW < srcW && typeof sampleDominantFn === "function") {
    for (let y = 0; y < dstH; y++) {
      const row = new Array(dstW);
      for (let x = 0; x < dstW; x++) {
        row[x] = sampleDominantFn(oldGrid, srcW, dstW, x, y);
      }
      newGrid.push(row);
    }
  } else {
    for (let y = 0; y < dstH; y++) {
      const row = new Array(dstW);
      const srcY = Math.min(srcH - 1, Math.floor((y * srcH) / dstH));
      for (let x = 0; x < dstW; x++) {
        const srcX = Math.min(srcW - 1, Math.floor((x * srcW) / dstW));
        row[x] = oldGrid[srcY]?.[srcX] ?? 0;
      }
      newGrid.push(row);
    }
  }
  return newGrid;
}
