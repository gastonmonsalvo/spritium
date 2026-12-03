// @ts-check
/**
 * SelectionOverlayRenderer.js: Renderizado de Marching Ants (máscara y rectángulo),
 * vista previa de Lazo y gizmo de Transformación Libre.
 */

import { state } from "../core/state.js";

const maskFillPathCache = new WeakMap();

function getCachedMaskFillPath(cellSize, x, y, w, h, mask) {
  const cached = maskFillPathCache.get(mask);
  if (cached && cached.cellSize === cellSize && cached.x === x && cached.y === y && cached.w === w && cached.h === h) {
    return cached.path;
  }
  const path = new Path2D();
  for (let r = 0; r < h; r++) {
    const py = Math.floor((y + r) * cellSize);
    const py2 = Math.floor((y + r + 1) * cellSize);
    const rowOff = r * w;
    let c = 0;
    while (c < w) {
      if (mask[rowOff + c] !== 1) { c++; continue; }
      const startC = c;
      while (c < w && mask[rowOff + c] === 1) c++;
      const px = Math.floor((x + startC) * cellSize);
      const px2 = Math.floor((x + c) * cellSize);
      path.rect(px, py, px2 - px, py2 - py);
    }
  }
  maskFillPathCache.set(mask, { cellSize, x, y, w, h, path });
  return path;
}

function drawMaskFillSpans(ctx, cellSize, x, y, w, h, mask) {
  ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
  if (typeof Path2D !== "undefined") {
    ctx.fill(getCachedMaskFillPath(cellSize, x, y, w, h, mask));
    return;
  }
  for (let r = 0; r < h; r++) {
    const py = Math.floor((y + r) * cellSize);
    const py2 = Math.floor((y + r + 1) * cellSize);
    const rowOff = r * w;
    let c = 0;
    while (c < w) {
      if (mask[rowOff + c] !== 1) { c++; continue; }
      const startC = c;
      while (c < w && mask[rowOff + c] === 1) c++;
      const px = Math.floor((x + startC) * cellSize);
      const px2 = Math.floor((x + c) * cellSize);
      ctx.fillRect(px, py, px2 - px, py2 - py);
    }
  }
}

function traceMaskHorizontalEdges(ctx, cellSize, x, y, w, h, mask) {
  for (let r = 0; r < h; r++) {
    const pyTop = Math.floor((y + r) * cellSize) + 0.5;
    const pyBot = Math.floor((y + r + 1) * cellSize) + 0.5;
    let c = 0;
    while (c < w) {
      const hasTop = mask[r * w + c] === 1 && (r === 0 || mask[(r - 1) * w + c] !== 1);
      if (!hasTop) { c++; continue; }
      const sc = c;
      while (c < w && mask[r * w + c] === 1 && (r === 0 || mask[(r - 1) * w + c] !== 1)) c++;
      ctx.moveTo(Math.floor((x + sc) * cellSize), pyTop);
      ctx.lineTo(Math.floor((x + c) * cellSize), pyTop);
    }
    c = 0;
    while (c < w) {
      const hasBot = mask[r * w + c] === 1 && (r === h - 1 || mask[(r + 1) * w + c] !== 1);
      if (!hasBot) { c++; continue; }
      const sc = c;
      while (c < w && mask[r * w + c] === 1 && (r === h - 1 || mask[(r + 1) * w + c] !== 1)) c++;
      ctx.moveTo(Math.floor((x + sc) * cellSize), pyBot);
      ctx.lineTo(Math.floor((x + c) * cellSize), pyBot);
    }
  }
}

function traceMaskVerticalEdges(ctx, cellSize, x, y, w, h, mask) {
  for (let c = 0; c < w; c++) {
    const pxLeft = Math.floor((x + c) * cellSize) + 0.5;
    const pxRight = Math.floor((x + c + 1) * cellSize) + 0.5;
    let r = 0;
    while (r < h) {
      const hasLeft = mask[r * w + c] === 1 && (c === 0 || mask[r * w + (c - 1)] !== 1);
      if (!hasLeft) { r++; continue; }
      const sr = r;
      while (r < h && mask[r * w + c] === 1 && (c === 0 || mask[r * w + (c - 1)] !== 1)) r++;
      ctx.moveTo(pxLeft, Math.floor((y + sr) * cellSize));
      ctx.lineTo(pxLeft, Math.floor((y + r) * cellSize));
    }
    r = 0;
    while (r < h) {
      const hasRight = mask[r * w + c] === 1 && (c === w - 1 || mask[r * w + (c + 1)] !== 1);
      if (!hasRight) { r++; continue; }
      const sr = r;
      while (r < h && mask[r * w + c] === 1 && (c === w - 1 || mask[r * w + (c + 1)] !== 1)) r++;
      ctx.moveTo(pxRight, Math.floor((y + sr) * cellSize));
      ctx.lineTo(pxRight, Math.floor((y + r) * cellSize));
    }
  }
}

const maskEdgePathCache = new WeakMap();

function getCachedMaskEdgePath(cellSize, x, y, w, h, mask) {
  let cached = maskEdgePathCache.get(mask);
  if (cached && cached.cellSize === cellSize && cached.x === x && cached.y === y && cached.w === w && cached.h === h) {
    return cached.path;
  }
  const path = new Path2D();
  traceMaskHorizontalEdges(path, cellSize, x, y, w, h, mask);
  traceMaskVerticalEdges(path, cellSize, x, y, w, h, mask);
  maskEdgePathCache.set(mask, { cellSize, x, y, w, h, path });
  return path;
}

/**
 * Dibuja el borde animado (Marching Ants) de la selección activa.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {number} [dashOffset=0]
 */
export function drawSelectionOverlay(ctx, cellSize, dashOffset = 0) {
  if (!state.selection) return;
  const { x, y, w, h, mask } = state.selection;
  ctx.save();

  if (mask) {
    drawMaskFillSpans(ctx, cellSize, x, y, w, h, mask);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    if (typeof Path2D !== "undefined") {
      const edgePath = getCachedMaskEdgePath(cellSize, x, y, w, h, mask);
      ctx.lineDashOffset = -dashOffset;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke(edgePath);
      ctx.lineDashOffset = -dashOffset + 4;
      ctx.strokeStyle = "#09090b";
      ctx.stroke(edgePath);
    } else {
      ctx.beginPath();
      traceMaskHorizontalEdges(ctx, cellSize, x, y, w, h, mask);
      traceMaskVerticalEdges(ctx, cellSize, x, y, w, h, mask);
      ctx.lineDashOffset = -dashOffset;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.lineDashOffset = -dashOffset + 4;
      ctx.strokeStyle = "#09090b";
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const px = Math.floor(x * cellSize);
  const py = Math.floor(y * cellSize);
  const pw = Math.floor((x + w) * cellSize) - px;
  const ph = Math.floor((y + h) * cellSize) - py;
  ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
  ctx.fillRect(px, py, pw, ph);
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.lineDashOffset = -dashOffset;
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(px + 0.5, py + 0.5, pw, ph);
  ctx.lineDashOffset = -dashOffset + 4;
  ctx.strokeStyle = "#09090b";
  ctx.strokeRect(px + 0.5, py + 0.5, pw, ph);
  ctx.restore();
}

/**
 * Dibuja el cuadrilátero, las 9 manijas y el pivote de rotación del gizmo de Transformación Libre.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {number} zoom
 * @param {Array<{x: number, y: number}>} corners
 * @param {{x: number, y: number}|null} [pivot]
 */
export function drawFreeTransformOverlay(ctx, cellSize, zoom, corners, pivot = null) {
  const pts = corners.map((p) => ({ x: p.x * cellSize, y: p.y * cellSize }));
  const topMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  const edgeDx = pts[1].x - pts[0].x;
  const edgeDy = pts[1].y - pts[0].y;
  const edgeLen = Math.hypot(edgeDx, edgeDy) || 1;
  const rotDist = Math.max(18 / zoom, Math.min(36 / zoom, edgeLen * 0.18));
  const rotPt = {
    x: topMid.x + (edgeDy / edgeLen) * rotDist,
    y: topMid.y - (edgeDx / edgeLen) * rotDist,
  };

  ctx.save();
  ctx.lineWidth = 1.5 / zoom;
  ctx.strokeStyle = "#38bdf8";
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(pts[1].x, pts[1].y);
  ctx.lineTo(pts[2].x, pts[2].y);
  ctx.lineTo(pts[3].x, pts[3].y);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(topMid.x, topMid.y);
  ctx.lineTo(rotPt.x, rotPt.y);
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.strokeStyle = "#09090b";
  ctx.beginPath();
  ctx.arc(rotPt.x, rotPt.y, 4.5 / zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const handles = [
    pts[0], pts[1], pts[2], pts[3],
    mid(pts[0], pts[1]), mid(pts[1], pts[2]), mid(pts[3], pts[2]), mid(pts[0], pts[3]),
  ];
  const hs = 6 / zoom;
  ctx.fillStyle = "#ffffff";
  for (const h of handles) {
    ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
  }

  // Mira arrastrable del punto de eje de rotación (pivote)
  const px = (pivot?.x ?? (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4) * cellSize;
  const py = (pivot?.y ?? (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4) * cellSize;
  const pr = 5.5 / zoom;
  ctx.strokeStyle = "#09090b";
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#f59e0b";
  ctx.beginPath();
  ctx.moveTo(px - pr * 1.7, py);
  ctx.lineTo(px + pr * 1.7, py);
  ctx.moveTo(px, py - pr * 1.7);
  ctx.lineTo(px, py + pr * 1.7);
  ctx.stroke();
  ctx.restore();
}

/**
 * Dibuja la vista previa de trazo de Lazo en vivo.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {Array<{x: number, y: number}>} points
 */
export function drawLassoPreview(ctx, cellSize, points) {
  if (!points || points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  points.forEach((pt, idx) => {
    const px = (pt.x + 0.5) * cellSize;
    const py = (pt.y + 0.5) * cellSize;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();
}

/**
 * Dibuja los vértices, líneas guía y anillo de cierre para Polígono / Contorno.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {{ vertices?: Array<{x: number, y: number}>, hoverPt?: {x: number, y: number}|null, snapClose?: boolean, isContour?: boolean }|null} preview
 */
export function drawPolygonPreview(ctx, cellSize, preview) {
  const verts = preview?.vertices;
  if (!verts || verts.length === 0) return;

  ctx.save();
  if (preview.isContour) {
    if (verts.length >= 2) {
      const start = verts[0];
      const end = verts[verts.length - 1];
      ctx.strokeStyle = preview.snapClose ? "#22c55e" : "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo((end.x + 0.5) * cellSize, (end.y + 0.5) * cellSize);
      ctx.lineTo((start.x + 0.5) * cellSize, (start.y + 0.5) * cellSize);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  verts.forEach((pt, idx) => {
    const px = (pt.x + 0.5) * cellSize;
    const py = (pt.y + 0.5) * cellSize;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  if (preview.hoverPt) {
    const target = preview.snapClose ? verts[0] : preview.hoverPt;
    ctx.lineTo((target.x + 0.5) * cellSize, (target.y + 0.5) * cellSize);
  }
  ctx.stroke();

  ctx.setLineDash([]);
  verts.forEach((pt, idx) => {
    const px = (pt.x + 0.5) * cellSize;
    const py = (pt.y + 0.5) * cellSize;
    if (idx === 0 && verts.length >= 3) {
      ctx.strokeStyle = preview.snapClose ? "#22c55e" : "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(5, cellSize * 0.45), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = idx === 0 ? "#22c55e" : "#38bdf8";
    ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
  });

  ctx.restore();
}

/**
 * Dibuja los nodos de anclaje (cuadrados), manejadores Bézier in/out (círculos) y brazos
 * tangentes de la Curva Vectorial activa sobre el overlay.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {number} zoom
 * @param {{ nodes?: Array<{x:number,y:number,inX:number,inY:number,outX:number,outY:number,mode:string}>, closed?: boolean, selectedIndex?: number, hoverTarget?: any } | null} preview
 */
export function drawVectorCurveOverlay(ctx, cellSize, zoom, preview) {
  const nodes = preview?.nodes;
  if (!nodes || nodes.length === 0) return;
  const invZ = 1 / Math.max(0.25, Number(zoom) || 1);
  const sel = Number.isInteger(preview.selectedIndex) ? preview.selectedIndex : -1;
  const hover = preview.hoverTarget || null;

  ctx.save();
  ctx.setLineDash([]);

  // 1. Brazos tangentes y círculos de handles in/out
  const handleR = Math.max(3, 4 * invZ);
  ctx.lineWidth = Math.max(1, 1.25 * invZ);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    const ax = (nd.x + 0.5) * cellSize;
    const ay = (nd.y + 0.5) * cellSize;
    const isSel = i === sel;
    for (const which of /** @type {const} */ (["in", "out"])) {
      const hxGrid = which === "out" ? nd.outX : nd.inX;
      const hyGrid = which === "out" ? nd.outY : nd.inY;
      if (Math.hypot(hxGrid - nd.x, hyGrid - nd.y) < 0.05) continue;
      const hx = (hxGrid + 0.5) * cellSize;
      const hy = (hyGrid + 0.5) * cellSize;
      const isHoverHandle = hover?.kind === "handle" && hover.nodeIndex === i && hover.handleType === which;

      ctx.strokeStyle = isSel || isHoverHandle ? "rgba(56, 189, 248, 0.95)" : "rgba(56, 189, 248, 0.5)";
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      ctx.fillStyle = isHoverHandle ? "#fbbf24" : "#f59e0b";
      ctx.strokeStyle = "#09090b";
      ctx.beginPath();
      ctx.arc(hx, hy, isHoverHandle ? handleR * 1.2 : handleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 2. Anclas fijas (cuadrados) y anillo verde de cierre en nodo 0
  const anchorSz = Math.max(5.5, 7 * invZ);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    const ax = (nd.x + 0.5) * cellSize;
    const ay = (nd.y + 0.5) * cellSize;
    const isSel = i === sel;
    const isHoverAnchor = hover?.kind === "anchor" && hover.nodeIndex === i;

    if (i === 0 && nodes.length >= 3 && !preview.closed && isHoverAnchor) {
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = Math.max(1.5, 2 * invZ);
      ctx.beginPath();
      ctx.arc(ax, ay, Math.max(6, anchorSz * 1.15), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isSel ? "#38bdf8" : i === 0 ? "#22c55e" : "#ffffff";
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = Math.max(1, 1.25 * invZ);
    const sz = isHoverAnchor ? anchorSz * 1.2 : anchorSz;
    ctx.fillRect(ax - sz / 2, ay - sz / 2, sz, sz);
    ctx.strokeRect(ax - sz / 2, ay - sz / 2, sz, sz);
  }

  ctx.restore();
}
