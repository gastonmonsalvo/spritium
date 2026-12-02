// @ts-check
/**
 * polygonGeometry.js: Matemática pura y rasterización pixel-art sin dependencias del DOM.
 * - Normalización de vértices y snap angular a 45°.
 * - Trazado Bresenham de segmentos y contorno cerrado.
 * - Relleno SOTA Scanline Even-Odd exacto en centros de píxel (x + 0.5, y + 0.5).
 */

/**
 * Sanitiza y normaliza una lista de vértices a coordenadas enteras sin duplicados consecutivos.
 * Si el último vértice coincide con el primero (con >= 2 puntos), lo colapsa para evitar aristas nulas.
 * @param {Array<{x: number, y: number}>} vertices
 * @returns {Array<{x: number, y: number}>}
 */
export function normalizePolygonVertices(vertices) {
  if (!Array.isArray(vertices) || vertices.length === 0) return [];
  const cleaned = [];
  for (const pt of vertices) {
    if (!pt || typeof pt !== "object") continue;
    const x = Math.round(Number(pt.x));
    const y = Math.round(Number(pt.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (!prev || prev.x !== x || prev.y !== y) {
      cleaned.push({ x, y });
    }
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (first.x === last.x && first.y === last.y) {
      cleaned.pop();
    }
  }
  return cleaned;
}

/**
 * Ajusta (x1, y1) al múltiplo de 45° más cercano respecto al vértice previo (x0, y0).
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{x: number, y: number}}
 */
export function snapPolygonAngle45(x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return { x: Math.round(x1), y: Math.round(y1) };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round(x0 + Math.cos(angle) * dist),
    y: Math.round(y0 + Math.sin(angle) * dist),
  };
}

/**
 * Determina si el punto A se encuentra dentro de un radio euclídeo respecto del punto B.
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} [radius=1]
 * @returns {boolean}
 */
export function isPointNearVertex(ax, ay, bx, by, radius = 1) {
  const r = Math.max(0, Number(radius) || 0);
  return Math.hypot(bx - ax, by - ay) <= r;
}

/**
 * Calcula todos los puntos enteros de un segmento cerrado mediante el algoritmo de Bresenham.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {Array<{x: number, y: number}>}
 */
export function computeBresenhamSegment(x0, y0, x1, y1) {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
    return [];
  }

  const pts = [{ x: cx, y: cy }];
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  while (cx !== tx || cy !== ty) {
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
    pts.push({ x: cx, y: cy });
  }
  return pts;
}

/**
 * Traza la lista deduplicada de píxeles que forman el perímetro cerrado de un polígono.
 * @param {Array<{x: number, y: number}>} vertices
 * @returns {Array<{x: number, y: number}>}
 */
export function traceClosedPolygonOutline(vertices) {
  const verts = normalizePolygonVertices(vertices);
  if (verts.length === 0) return [];
  if (verts.length === 1) return [{ x: verts[0].x, y: verts[0].y }];

  const seen = new Set();
  const out = [];
  const pushUnique = (x, y) => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y });
  };

  const edgeCount = verts.length === 2 ? 1 : verts.length;
  for (let i = 0; i < edgeCount; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const seg = computeBresenhamSegment(a.x, a.y, b.x, b.y);
    for (const pt of seg) {
      pushUnique(pt.x, pt.y);
    }
  }
  return out;
}

/**
 * Simplifica un polígono cerrado eliminando vértices intermedios estrictamente colineales
 * en la misma dirección (`cross === 0 && dot >= 0`), preservando pliegues de 180° y la geometría exacta.
 * @param {Array<{x: number, y: number}>} vertices
 * @returns {Array<{x: number, y: number}>}
 */
export function simplifyCollinearVertices(vertices) {
  const verts = normalizePolygonVertices(vertices);
  if (verts.length <= 3) return verts;

  const out = [];
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : verts[n - 1];
    const curr = verts[i];
    const next = verts[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const cross = dx1 * dy2 - dy1 * dx2;
    const dot = dx1 * dx2 + dy1 * dy2;
    if (cross === 0 && dot >= 0) continue;
    out.push(curr);
  }

  // Verificar cierre circular entre último, primero y segundo vértice
  while (out.length > 3) {
    const prev = out[out.length - 1];
    const curr = out[0];
    const next = out[1];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    if (dx1 * dy2 - dy1 * dx2 === 0 && dx1 * dx2 + dy1 * dy2 >= 0) {
      out.shift();
    } else {
      break;
    }
  }

  return out.length >= 3 ? out : verts;
}

/**
 * Recorre los píxeles enteros de un segmento Bresenham invocando `onPoint(x, y)` sin alocar arrays ni objetos.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {(x: number, y: number) => void} onPoint
 */
export function traceBresenhamSegment(x0, y0, x1, y1, onPoint) {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
    return;
  }

  onPoint(cx, cy);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  while (cx !== tx || cy !== ty) {
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
    onPoint(cx, cy);
  }
}

/**
 * Rasteriza un polígono arbitrario por spans horizontales `(py, startX, endX)` usando
 * Edge Buckets por `minY` (Active Edge Table en typed arrays), sin `Set` de strings ni objetos por píxel.
 * Usa exactamente la convención Even-Odd en centros de píxel `(x + 0.5, y + 0.5)`.
 * @param {Array<{x: number, y: number}>} vertices
 * @param {(py: number, startX: number, endX: number) => void} onSpan
 * @param {{ includeOutline?: boolean }} [options]
 */
export function forEachPolygonSpan(vertices, onSpan, options = {}) {
  if (typeof onSpan !== "function") return;
  const includeOutline = options?.includeOutline !== false;
  const verts = simplifyCollinearVertices(vertices);
  const n = verts.length;
  if (n === 0) return;

  if (n === 1) {
    onSpan(verts[0].y, verts[0].x, verts[0].x);
    return;
  }
  if (n === 2) {
    traceBresenhamSegment(verts[0].x, verts[0].y, verts[1].x, verts[1].y, (px, py) => {
      onSpan(py, px, px);
    });
    return;
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const vy = verts[i].y;
    if (vy < minY) minY = vy;
    if (vy > maxY) maxY = vy;
  }

  const height = maxY - minY + 1;
  const bucketHead = new Int32Array(height);
  bucketHead.fill(-1);

  const edgeMinY = new Int32Array(n);
  const edgeMaxY = new Int32Array(n);
  const edgeX0 = new Float64Array(n);
  const edgeInvSlope = new Float64Array(n);
  const edgeNext = new Int32Array(n);
  let edgeCount = 0;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = verts[j];
    const b = verts[i];
    if (a.y === b.y) {
      onSpan(a.y, a.x <= b.x ? a.x : b.x, a.x <= b.x ? b.x : a.x);
      continue;
    }
    const top = a.y < b.y ? a : b;
    const bot = a.y < b.y ? b : a;
    const idx = edgeCount++;
    edgeMinY[idx] = top.y;
    edgeMaxY[idx] = bot.y;
    edgeX0[idx] = top.x + 0.5;
    edgeInvSlope[idx] = (bot.x - top.x) / (bot.y - top.y);
    const bucket = top.y - minY;
    edgeNext[idx] = bucketHead[bucket];
    bucketHead[bucket] = idx;
  }

  /** @type {number[]} */
  const active = [];
  /** @type {number[]} */
  const xs = [];

  for (let row = 0; row < height; row++) {
    const py = minY + row;

    // Agregar aristas que inician en esta fila
    let e = bucketHead[row];
    while (e !== -1) {
      active.push(e);
      e = edgeNext[e];
    }

    // Descartar aristas cuya fila final ya pasó (intervalo semi-abierto [top.y, bot.y))
    let writeIdx = 0;
    for (let i = 0; i < active.length; i++) {
      const ae = active[i];
      if (edgeMaxY[ae] > py) {
        active[writeIdx++] = ae;
      }
    }
    active.length = writeIdx;

    const aLen = active.length;
    if (aLen >= 2) {
      xs.length = aLen;
      for (let i = 0; i < aLen; i++) {
        const ae = active[i];
        xs[i] = edgeX0[ae] + (py - edgeMinY[ae]) * edgeInvSlope[ae];
      }
      // Insertion sort (ultra-rápido para <= 16 intersecciones por fila)
      for (let i = 1; i < aLen; i++) {
        const val = xs[i];
        let k = i - 1;
        while (k >= 0 && xs[k] > val) {
          xs[k + 1] = xs[k];
          k--;
        }
        xs[k + 1] = val;
      }
      for (let k = 0; k + 1 < aLen; k += 2) {
        const startX = Math.ceil(xs[k] - 0.5);
        const endX = Math.floor(xs[k + 1] - 0.5);
        if (startX <= endX) {
          onSpan(py, startX, endX);
        }
      }
    }
  }

  if (includeOutline) {
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      if (a.y === b.y) continue; // Ya emitida como span horizontal arriba
      traceBresenhamSegment(a.x, a.y, b.x, b.y, (px, py) => {
        onSpan(py, px, px);
      });
    }
  }
}

/**
 * Rasteriza el relleno interior de un polígono arbitrario (convexo, cóncavo o auto-intersectante)
 * usando regla par-impar (Even-Odd) Scanline en centros de píxel (x + 0.5, y + 0.5).
 * Por defecto incluye además el perímetro Bresenham cerrado para evitar huecos en puntas finas.
 * @param {Array<{x: number, y: number}>} vertices
 * @param {{ includeOutline?: boolean }} [options]
 * @returns {Array<{x: number, y: number}>}
 */
export function scanlineFillPolygon(vertices, options = {}) {
  const includeOutline = options?.includeOutline !== false;
  const verts = normalizePolygonVertices(vertices);
  if (verts.length === 0) return [];
  if (verts.length < 3) {
    return traceClosedPolygonOutline(verts);
  }

  const seen = new Set();
  const out = [];
  const pushUnique = (x, y) => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y });
  };

  if (includeOutline) {
    for (const pt of traceClosedPolygonOutline(verts)) {
      pushUnique(pt.x, pt.y);
    }
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of verts) {
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }

  const n = verts.length;
  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5;
    const intersections = [];

    for (let i = 0, j = n - 1; i < n; j = i++) {
      if (verts[j].y === py && verts[i].y === py) {
        const sx = Math.min(verts[j].x, verts[i].x);
        const ex = Math.max(verts[j].x, verts[i].x);
        for (let px = sx; px <= ex; px++) {
          pushUnique(px, py);
        }
        continue;
      }
      const ay = verts[j].y + 0.5;
      const by = verts[i].y + 0.5;
      if ((ay > sy) === (by > sy)) continue;

      const ax = verts[j].x + 0.5;
      const bx = verts[i].x + 0.5;
      const ix = ax + ((sy - ay) * (bx - ax)) / (by - ay);
      intersections.push(ix);
    }

    intersections.sort((a, b) => a - b);
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const startX = Math.ceil(intersections[k] - 0.5);
      const endX = Math.floor(intersections[k + 1] - 0.5);
      for (let px = startX; px <= endX; px++) {
        pushUnique(px, py);
      }
    }
  }

  return out;
}
