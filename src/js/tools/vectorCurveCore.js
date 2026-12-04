// @ts-check
/**
 * vectorCurveCore.js: Motor geométrico puro para curvas vectoriales Bézier cúbicas
 * editables (estilo Pen Tool): nodos con ancla fija y manejadores in/out, subdivisión
 * exacta de De Casteljau, hit-testing priorizado y muestreo entero pixel-perfect.
 */

/**
 * @typedef {{
 *   x: number,
 *   y: number,
 *   inX: number,
 *   inY: number,
 *   outX: number,
 *   outY: number,
 *   mode: "smooth" | "corner"
 * }} VectorNode
 */

/**
 * Crea un nodo vectorial Bézier con ancla en `(x, y)` y handles colapsados al ancla.
 * @param {number} x
 * @param {number} y
 * @param {"smooth" | "corner"} [mode="corner"]
 * @returns {VectorNode}
 */
export function createVectorNode(x, y, mode = "corner") {
  const nx = Number(x) || 0;
  const ny = Number(y) || 0;
  return {
    x: nx,
    y: ny,
    inX: nx,
    inY: ny,
    outX: nx,
    outY: ny,
    mode: mode === "smooth" ? "smooth" : "corner",
  };
}

/**
 * Clona profundamente una lista de nodos vectoriales para snapshots de historial local.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @returns {VectorNode[]}
 */
export function cloneVectorNodes(nodes) {
  if (!Array.isArray(nodes)) return [];
  return nodes.map((n) => ({
    x: n.x,
    y: n.y,
    inX: n.inX,
    inY: n.inY,
    outX: n.outX,
    outY: n.outY,
    mode: n.mode === "smooth" ? "smooth" : "corner",
  }));
}

/**
 * Traslada el ancla de un nodo a `(nx, ny)` desplazando sus handles `in` y `out` rígidamente.
 * @param {VectorNode} node
 * @param {number} nx
 * @param {number} ny
 * @returns {VectorNode}
 */
export function moveVectorAnchor(node, nx, ny) {
  const dx = nx - node.x;
  const dy = ny - node.y;
  return {
    ...node,
    x: nx,
    y: ny,
    inX: node.inX + dx,
    inY: node.inY + dy,
    outX: node.outX + dx,
    outY: node.outY + dy,
  };
}

function snapVector45(ax, ay, hx, hy) {
  const dx = hx - ax;
  const dy = hy - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: ax, y: ay };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: ax + Math.cos(angle) * dist,
    y: ay + Math.sin(angle) * dist,
  };
}

/**
 * Actualiza un manejador (`"in"` o `"out"`) de un nodo Bézier respetando modo suave,
 * ruptura de tangente (`Alt`), simetría inicial y snap a 45° (`Shift`).
 * @param {VectorNode} node
 * @param {"in" | "out"} which
 * @param {number} hx
 * @param {number} hy
 * @param {{ breakTangent?: boolean, symmetric?: boolean, snap45?: boolean }} [opts]
 * @returns {VectorNode}
 */
export function moveVectorHandle(node, which, hx, hy, opts = {}) {
  const { breakTangent = false, symmetric = false, snap45 = false } = opts;
  const pt = snap45 ? snapVector45(node.x, node.y, hx, hy) : { x: hx, y: hy };
  const next = { ...node };
  const isOut = which === "out";

  if (isOut) {
    next.outX = pt.x;
    next.outY = pt.y;
  } else {
    next.inX = pt.x;
    next.inY = pt.y;
  }

  if (breakTangent) {
    next.mode = "corner";
    return next;
  }

  if (symmetric) {
    next.mode = "smooth";
    const dx = pt.x - node.x;
    const dy = pt.y - node.y;
    if (isOut) {
      next.inX = node.x - dx;
      next.inY = node.y - dy;
    } else {
      next.outX = node.x - dx;
      next.outY = node.y - dy;
    }
    return next;
  }

  if (next.mode === "smooth") {
    const dx = pt.x - node.x;
    const dy = pt.y - node.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-5) {
      const oppDx = isOut ? node.inX - node.x : node.outX - node.x;
      const oppDy = isOut ? node.inY - node.y : node.outY - node.y;
      const oppLen = Math.hypot(oppDx, oppDy);
      const targetLen = oppLen > 1e-4 ? oppLen : len;
      const ux = -dx / len;
      const uy = -dy / len;
      if (isOut) {
        next.inX = node.x + ux * targetLen;
        next.inY = node.y + uy * targetLen;
      } else {
        next.outX = node.x + ux * targetLen;
        next.outY = node.y + uy * targetLen;
      }
    }
  }

  return next;
}

/**
 * Alterna un nodo entre `"smooth"` y `"corner"`, generando tangentes suaves automáticas
 * a partir de sus vecinos cuando pasa de esquina a suave.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @param {number} index
 * @param {boolean} [closed=false]
 * @returns {VectorNode[]}
 */
export function toggleVectorNodeMode(nodes, index, closed = false) {
  if (!Array.isArray(nodes) || index < 0 || index >= nodes.length) return cloneVectorNodes(nodes);
  const out = cloneVectorNodes(nodes);
  const cur = out[index];
  if (cur.mode === "smooth") {
    cur.mode = "corner";
    cur.inX = cur.x;
    cur.inY = cur.y;
    cur.outX = cur.x;
    cur.outY = cur.y;
    return out;
  }

  cur.mode = "smooth";
  const n = out.length;
  const prevIdx = index > 0 ? index - 1 : closed && n >= 2 ? n - 1 : -1;
  const nextIdx = index < n - 1 ? index + 1 : closed && n >= 2 ? 0 : -1;
  const prev = prevIdx >= 0 ? out[prevIdx] : cur;
  const next = nextIdx >= 0 ? out[nextIdx] : cur;
  let tx = next.x - prev.x;
  let ty = next.y - prev.y;
  const tLen = Math.hypot(tx, ty);
  if (tLen < 1e-4) {
    tx = 4;
    ty = 0;
  } else {
    const scale = Math.min(12, Math.max(2, tLen * 0.25)) / tLen;
    tx *= scale;
    ty *= scale;
  }
  cur.inX = cur.x - tx;
  cur.inY = cur.y - ty;
  cur.outX = cur.x + tx;
  cur.outY = cur.y + ty;
  return out;
}

/**
 * Evalúa una curva Bézier cúbica en el parámetro `t ∈ [0, 1]`.
 * @param {{ x: number, y: number }} p0
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {{ x: number, y: number }} p3
 * @param {number} t
 * @returns {{ x: number, y: number }}
 */
export function evalCubicBezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

/**
 * Subdivide exactamente una curva Bézier cúbica en `t ∈ (0, 1)` mediante De Casteljau
 * sin deformar la geometría original.
 * @param {{ x: number, y: number }} p0
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {{ x: number, y: number }} p3
 * @param {number} t
 */
export function splitCubicBezierAt(p0, p1, p2, p3, t) {
  const lerp = (a, b) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const q0 = lerp(p0, p1);
  const q1 = lerp(p1, p2);
  const q2 = lerp(p2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);
  return {
    p0Out: q0,
    newIn: r0,
    newAnchor: s,
    newOut: r1,
    p3In: q2,
  };
}

/**
 * Inserta un nuevo nodo sobre el segmento `segIndex` en el parámetro `t` preservando la curva exacta.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @param {boolean} closed
 * @param {number} segIndex
 * @param {number} t
 * @returns {{ nodes: VectorNode[], insertedIndex: number }}
 */
export function insertNodeOnSegment(nodes, closed, segIndex, t) {
  const out = cloneVectorNodes(nodes);
  const n = out.length;
  const segCount = closed ? n : n - 1;
  if (n < 2 || segIndex < 0 || segIndex >= segCount) {
    return { nodes: out, insertedIndex: -1 };
  }
  const aIdx = segIndex;
  const bIdx = (segIndex + 1) % n;
  const a = out[aIdx];
  const b = out[bIdx];
  const split = splitCubicBezierAt(
    { x: a.x, y: a.y },
    { x: a.outX, y: a.outY },
    { x: b.inX, y: b.inY },
    { x: b.x, y: b.y },
    Math.max(0.05, Math.min(0.95, t)),
  );
  a.outX = split.p0Out.x;
  a.outY = split.p0Out.y;
  b.inX = split.p3In.x;
  b.inY = split.p3In.y;
  /** @type {VectorNode} */
  const inserted = {
    x: split.newAnchor.x,
    y: split.newAnchor.y,
    inX: split.newIn.x,
    inY: split.newIn.y,
    outX: split.newOut.x,
    outY: split.newOut.y,
    mode: "smooth",
  };
  const insertAt = segIndex + 1;
  out.splice(insertAt, 0, inserted);
  return { nodes: out, insertedIndex: insertAt };
}

/**
 * Elimina el nodo en `index` y ajusta `closed` y `selectedIndex` de forma segura.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @param {number} index
 * @param {boolean} closed
 * @returns {{ nodes: VectorNode[], closed: boolean, selectedIndex: number }}
 */
export function removeVectorNode(nodes, index, closed) {
  const out = cloneVectorNodes(nodes);
  if (index < 0 || index >= out.length) {
    return { nodes: out, closed: Boolean(closed && out.length >= 3), selectedIndex: out.length - 1 };
  }
  out.splice(index, 1);
  const nextClosed = Boolean(closed && out.length >= 3);
  const nextSelected = out.length > 0 ? Math.min(index, out.length - 1) : -1;
  return { nodes: out, closed: nextClosed, selectedIndex: nextSelected };
}

/**
 * Realiza hit-testing priorizado (`handle > anchor > segment`) en coordenadas de grilla flotantes.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @param {boolean} closed
 * @param {number} gx
 * @param {number} gy
 * @param {{ anchorTol?: number, handleTol?: number, segmentTol?: number, selectedIndex?: number }} [opts]
 * @returns {{ kind: "handle" | "anchor" | "segment" | "none", nodeIndex?: number, handleType?: "in" | "out", segIndex?: number, t?: number, dist?: number }}
 */
export function hitTestVectorCurve(nodes, closed, gx, gy, opts = {}) {
  if (!Array.isArray(nodes) || nodes.length === 0) return { kind: "none" };
  const anchorTol = Math.max(0.25, Number(opts.anchorTol) || 0.75);
  const handleTol = Math.max(0.25, Number(opts.handleTol) || 0.75);
  const segmentTol = Math.max(0.2, Number(opts.segmentTol) || 0.6);
  const sel = Number.isInteger(opts.selectedIndex) ? opts.selectedIndex : -1;

  // 1. Prioridad máxima: handles visibles (separados del ancla), evaluando primero el nodo seleccionado
  const order = [];
  if (sel >= 0 && sel < nodes.length) order.push(sel);
  for (let i = 0; i < nodes.length; i++) {
    if (i !== sel) order.push(i);
  }

  let bestHandle = null;
  for (const idx of order) {
    const nd = nodes[idx];
    for (const which of /** @type {const} */ (["out", "in"])) {
      const hx = which === "out" ? nd.outX : nd.inX;
      const hy = which === "out" ? nd.outY : nd.inY;
      if (Math.hypot(hx - nd.x, hy - nd.y) < 0.05) continue;
      const dist = Math.hypot(gx - (hx + 0.5), gy - (hy + 0.5));
      if (dist <= handleTol && (!bestHandle || dist < bestHandle.dist)) {
        bestHandle = { kind: /** @type {const} */ ("handle"), nodeIndex: idx, handleType: which, dist };
      }
    }
  }
  if (bestHandle) return bestHandle;

  // 2. Anclas fijas
  let bestAnchor = null;
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    const dist = Math.hypot(gx - (nd.x + 0.5), gy - (nd.y + 0.5));
    if (dist <= anchorTol && (!bestAnchor || dist < bestAnchor.dist)) {
      bestAnchor = { kind: /** @type {const} */ ("anchor"), nodeIndex: i, dist };
    }
  }
  if (bestAnchor) return bestAnchor;

  // 3. Segmentos de la curva
  const n = nodes.length;
  const segCount = closed ? n : n - 1;
  let bestSeg = null;
  for (let i = 0; i < segCount; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const p0 = { x: a.x, y: a.y };
    const p1 = { x: a.outX, y: a.outY };
    const p2 = { x: b.inX, y: b.inY };
    const p3 = { x: b.x, y: b.y };
    const polyLen =
      Math.hypot(p1.x - p0.x, p1.y - p0.y) +
      Math.hypot(p2.x - p1.x, p2.y - p1.y) +
      Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const steps = Math.max(10, Math.min(80, Math.ceil(polyLen)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const pt = evalCubicBezier(p0, p1, p2, p3, t);
      const dist = Math.hypot(gx - (pt.x + 0.5), gy - (pt.y + 0.5));
      if (dist <= segmentTol && (!bestSeg || dist < bestSeg.dist)) {
        bestSeg = { kind: /** @type {const} */ ("segment"), segIndex: i, t, dist };
      }
    }
  }
  return bestSeg || { kind: "none" };
}

function shouldPlotStyleStep(step, style, thickness) {
  if (!style || style === "solid") return true;
  const unit = Math.max(1, Math.round(Number(thickness) || 1));
  if (style === "dotted") return step % (unit + 1) === 0;
  if (style === "dashed") {
    const on = unit * 3;
    return step % (on + unit * 2) < on;
  }
  if (style === "dashdot") {
    const onLong = unit * 3;
    const gap = unit * 2;
    const period = onLong + gap + unit + gap;
    const m = step % period;
    return m < onLong || (m >= onLong + gap && m < onLong + gap + unit);
  }
  return true;
}

/**
 * Muestrea una curva vectorial Bézier cúbica en píxeles enteros 8-conectados sin huecos,
 * devolviendo buffers `Int32Array` y bounding box mínimo.
 * @param {ReadonlyArray<VectorNode>} nodes
 * @param {boolean} [closed=false]
 * @param {{ style?: string, thickness?: number }} [opts]
 * @returns {{ xs: Int32Array, ys: Int32Array, count: number, minX: number, minY: number, maxX: number, maxY: number }}
 */
export function sampleVectorCurvePoints(nodes, closed = false, opts = {}) {
  const style = opts.style || "solid";
  const thickness = opts.thickness || 1;
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { xs: new Int32Array(0), ys: new Int32Array(0), count: 0, minX: 0, minY: 0, maxX: -1, maxY: -1 };
  }

  let cap = 256;
  let xs = new Int32Array(cap);
  let ys = new Int32Array(cap);
  let count = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let styleStep = 0;
  let lastRawX = NaN;
  let lastRawY = NaN;

  const pushPixel = (px, py) => {
    if (px === lastRawX && py === lastRawY) return;
    lastRawX = px;
    lastRawY = py;
    if (!shouldPlotStyleStep(styleStep++, style, thickness)) return;
    if (count >= cap) {
      cap *= 2;
      const nx = new Int32Array(cap);
      const ny = new Int32Array(cap);
      nx.set(xs);
      ny.set(ys);
      xs = nx;
      ys = ny;
    }
    xs[count] = px;
    ys[count] = py;
    count += 1;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };

  const traceSeg = (x0, y0, x1, y1) => {
    let cx = x0;
    let cy = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      pushPixel(cx, cy);
      if (cx === x1 && cy === y1) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
    }
  };

  if (nodes.length === 1) {
    const px = Math.round(nodes[0].x);
    const py = Math.round(nodes[0].y);
    pushPixel(px, py);
    return { xs, ys, count, minX: px, minY: py, maxX: px, maxY: py };
  }

  const n = nodes.length;
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const p0 = { x: a.x, y: a.y };
    const p1 = { x: a.outX, y: a.outY };
    const p2 = { x: b.inX, y: b.inY };
    const p3 = { x: b.x, y: b.y };
    const polyLen =
      Math.hypot(p1.x - p0.x, p1.y - p0.y) +
      Math.hypot(p2.x - p1.x, p2.y - p1.y) +
      Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const samples = Math.max(8, Math.ceil(polyLen * 1.5));
    let prevX = Math.round(p0.x);
    let prevY = Math.round(p0.y);
    pushPixel(prevX, prevY);
    for (let s = 1; s <= samples; s++) {
      const pt = evalCubicBezier(p0, p1, p2, p3, s / samples);
      const rx = Math.round(pt.x);
      const ry = Math.round(pt.y);
      if (rx !== prevX || ry !== prevY) {
        traceSeg(prevX, prevY, rx, ry);
        prevX = rx;
        prevY = ry;
      }
    }
  }

  if (count === 0) {
    return { xs, ys, count: 0, minX: 0, minY: 0, maxX: -1, maxY: -1 };
  }
  return { xs, ys, count, minX, minY, maxX, maxY };
}

/**
 * Calcula el bounding box mínimo `[minX, minY, maxX, maxY]` de una curva muestreada.
 * @param {{ count: number, minX: number, minY: number, maxX: number, maxY: number }} sampleResult
 * @returns {[number, number, number, number] | null}
 */
export function computeVectorCurveBounds(sampleResult) {
  if (!sampleResult || sampleResult.count <= 0) return null;
  return [sampleResult.minX, sampleResult.minY, sampleResult.maxX, sampleResult.maxY];
}
