// @ts-check
/**
 * downscaleMipmapCore.js: Lógica pura de presentación en downscale (pirámide Mipmap 2×)
 * y cálculo de sub-rectángulos incrementales para evitar aliasing de Nyquist en dithering.
 * Sin dependencias del DOM.
 */

/**
 * Resuelve el modo de presentación CSS y el nivel de mipmap según `cellSize` y `zoom`.
 * @param {number} cellSize
 * @param {number} zoom
 * @returns {{ useMipmap: boolean, mipLevel: number, cssImageRendering: "pixelated" | "auto" }}
 */
export function resolveDownscalePresentation(cellSize, zoom) {
  const safeCell = Math.max(0.25, Number(cellSize) || 1);
  const safeZoom = Math.max(0.05, Number(zoom) || 1);
  const screenPx = safeCell * safeZoom;
  if (screenPx >= 0.999) {
    return { useMipmap: false, mipLevel: 0, cssImageRendering: "pixelated" };
  }
  if (screenPx >= 0.55) {
    return { useMipmap: false, mipLevel: 0, cssImageRendering: "auto" };
  }
  const mipLevel = Math.min(3, Math.max(1, Math.round(Math.log2(1 / Math.max(0.0625, screenPx)))));
  return { useMipmap: true, mipLevel, cssImageRendering: "auto" };
}

/**
 * Proyecta un conjunto de rectángulos sucios desde el nivel 0 `(baseW, baseH)` hacia un nivel `level` (`2^level`),
 * expandiendo 1px de seguridad para que el filtro 2×2 no deje costuras en los bordes.
 * @param {Array<{ x: number, y: number, w: number, h: number }>} rects
 * @param {number} level
 * @param {number} baseW
 * @param {number} baseH
 * @returns {Array<{ sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number }>}
 */
export function projectDirtyRectsToMipLevel(rects, level, baseW, baseH) {
  if (!Array.isArray(rects) || rects.length === 0 || level <= 0 || baseW <= 0 || baseH <= 0) {
    return [];
  }
  const shift = Math.max(1, Math.min(3, level | 0));
  const step = 1 << shift;
  const mipW = Math.max(1, Math.floor(baseW / step));
  const mipH = Math.max(1, Math.floor(baseH / step));
  const out = [];

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const dx0 = Math.max(0, Math.floor(r.x / step) - 1);
    const dy0 = Math.max(0, Math.floor(r.y / step) - 1);
    const dx1 = Math.min(mipW, Math.ceil((r.x + r.w) / step) + 1);
    const dy1 = Math.min(mipH, Math.ceil((r.y + r.h) / step) + 1);
    if (dx1 <= dx0 || dy1 <= dy0) continue;

    const sx = dx0 * step;
    const sy = dy0 * step;
    const dw = dx1 - dx0;
    const dh = dy1 - dy0;
    const sw = Math.min(baseW - sx, dw * step);
    const sh = Math.min(baseH - sy, dh * step);
    if (sw <= 0 || sh <= 0) continue;

    out.push({ sx, sy, sw, sh, dx: dx0, dy: dy0, dw, dh });
  }
  return out;
}
