// @ts-check
/**
 * layerCompositorCore.js: Lógica pura de caché sandwich (below/above active),
 * firmas de pila de capas, área real unida de dirty rects y proyección a canvas.
 * Sin dependencias del DOM.
 */

/**
 * Calcula una firma determinista del stack de capas para detectar cambios estructurales
 * (visibilidad, opacidad, blendMode, carpetas, paleta, dimensiones, onionSkin o capa activa).
 * @param {Array<any>} layers
 * @param {number} activeLayerIndex
 * @param {number} palVer
 * @param {number} w
 * @param {number} h
 * @param {string} [onionKey="0"]
 * @returns {string}
 */
export function computeLayerStackSignature(layers, activeLayerIndex, palVer, w, h, onionKey = "0") {
  const list = Array.isArray(layers) ? layers : [];
  let sig = `${w}x${h}|p${palVer}|a${activeLayerIndex}|o${onionKey}|n${list.length}`;
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    if (!l) {
      sig += "|null";
      continue;
    }
    const vis = l.visible ? 1 : 0;
    const op = l.opacity ?? 1;
    const bm = l.blendMode || "source-over";
    const fid = l.folderId || "";
    const tp = l.type || "layer";
    sig += `|${l.id || i}:${tp}:${vis}:${op}:${bm}:${fid}`;
  }
  return sig;
}

/**
 * Indica si todas las capas visibles por encima de `activeLayerIndex` usan `"source-over"`,
 * permitiendo pre-componerlas en un único `aboveActiveCanvas` asociativo.
 * @param {Array<any>} layers
 * @param {number} activeLayerIndex
 * @returns {boolean}
 */
export function canUseAboveStackCache(layers, activeLayerIndex) {
  const list = Array.isArray(layers) ? layers : [];
  const folderVis = new Map();
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    if (l?.type === "folder" && l.id) {
      folderVis.set(l.id, Boolean(l.visible));
    }
  }
  for (let i = activeLayerIndex + 1; i < list.length; i++) {
    const l = list[i];
    if (!l || !l.visible || !l.grid || l.type === "folder") continue;
    if (l.folderId && folderVis.has(l.folderId) && !folderVis.get(l.folderId)) continue;
    const bm = l.blendMode || "source-over";
    if (bm !== "source-over") return false;
  }
  return true;
}

/**
 * Calcula el área exacta de la unión de rectángulos `{ x, y, w, h }` (sin doble conteo por solape)
 * mediante sweep-line por franjas horizontales.
 * @param {Array<{ x: number, y: number, w: number, h: number }>} rects
 * @returns {number}
 */
export function computeRectsUnionArea(rects) {
  if (!Array.isArray(rects) || rects.length === 0) return 0;
  if (rects.length === 1) return Math.max(0, rects[0].w) * Math.max(0, rects[0].h);

  const ys = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.w <= 0 || r.h <= 0) continue;
    ys.push(r.y, r.y + r.h);
  }
  if (ys.length < 2) return 0;
  ys.sort((a, b) => a - b);

  const xIntervals = [];
  let totalArea = 0;

  for (let yi = 0; yi < ys.length - 1; yi++) {
    const y0 = ys[yi];
    const y1 = ys[yi + 1];
    if (y1 <= y0) continue;

    xIntervals.length = 0;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.w <= 0 || r.h <= 0) continue;
      if (r.y <= y0 && r.y + r.h >= y1) {
        xIntervals.push([r.x, r.x + r.w]);
      }
    }
    if (xIntervals.length === 0) continue;

    xIntervals.sort((a, b) => a[0] - b[0]);
    let coveredX = 0;
    let curS = xIntervals[0][0];
    let curE = xIntervals[0][1];
    for (let i = 1; i < xIntervals.length; i++) {
      const [s, e] = xIntervals[i];
      if (s <= curE) {
        if (e > curE) curE = e;
      } else {
        coveredX += curE - curS;
        curS = s;
        curE = e;
      }
    }
    coveredX += curE - curS;
    totalArea += coveredX * (y1 - y0);
  }

  return totalArea;
}

/**
 * Fusiona rectángulos solapados o adyacentes en espacio grilla y descarta los fuera de rango.
 * @param {Array<{ x: number, y: number, w: number, h: number }>} rects
 * @param {number} w
 * @param {number} h
 * @returns {Array<{ x: number, y: number, w: number, h: number }>}
 */
export function computeMergedDirtyClipRects(rects, w, h) {
  if (!Array.isArray(rects) || rects.length === 0 || w <= 0 || h <= 0) return [];
  const out = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(w, Math.ceil(r.x + r.w));
    const y1 = Math.min(h, Math.ceil(r.y + r.h));
    if (x1 <= x0 || y1 <= y0) continue;

    let nx0 = x0;
    let ny0 = y0;
    let nx1 = x1;
    let ny1 = y1;
    let merged = true;
    while (merged) {
      merged = false;
      for (let j = out.length - 1; j >= 0; j--) {
        const o = out[j];
        const ox1 = o.x + o.w;
        const oy1 = o.y + o.h;
        if (nx0 < ox1 && nx1 > o.x && ny0 < oy1 && ny1 > o.y) {
          if (o.x < nx0) nx0 = o.x;
          if (o.y < ny0) ny0 = o.y;
          if (ox1 > nx1) nx1 = ox1;
          if (oy1 > ny1) ny1 = oy1;
          out.splice(j, 1);
          merged = true;
        }
      }
    }
    out.push({ x: nx0, y: ny0, w: nx1 - nx0, h: ny1 - ny0 });
  }
  return out;
}

/**
 * Proyecta rectángulos sucios de espacio grilla `(gw, gh)` a espacio canvas `(baseW, baseH)`
 * manteniendo correspondencia exacta tanto en escala entera como fraccional.
 * @param {Array<{ x: number, y: number, w: number, h: number }>} rects
 * @param {number} cellSize
 * @param {number} baseW
 * @param {number} baseH
 * @returns {Array<{ gx: number, gy: number, gw: number, gh: number, x: number, y: number, w: number, h: number }>}
 */
export function scaleDirtyRectsToCanvas(rects, cellSize, baseW, baseH) {
  if (!Array.isArray(rects) || rects.length === 0 || cellSize <= 0 || baseW <= 0 || baseH <= 0) {
    return [];
  }
  const out = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const x0 = Math.max(0, Math.floor(r.x * cellSize));
    const y0 = Math.max(0, Math.floor(r.y * cellSize));
    const x1 = Math.min(baseW, Math.ceil((r.x + r.w) * cellSize));
    const y1 = Math.min(baseH, Math.ceil((r.y + r.h) * cellSize));
    if (x1 <= x0 || y1 <= y0) continue;
    out.push({
      gx: r.x,
      gy: r.y,
      gw: r.w,
      gh: r.h,
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
    });
  }
  return out;
}
