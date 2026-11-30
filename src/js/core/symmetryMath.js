/**
 * symmetryMath.js: Cálculos geométricos puros de simetría (H/V, diagonal, radial 90°/45° y pivote 1px/2px).
 */

import { state, getGridDims } from "./stateStore.js";

/**
 * Indica si hay al menos un modo de simetría activo (H, V o Radial 90°/45°).
 * @returns {boolean}
 */
export function isSymmetryActive() {
  return Boolean(
    state.mirrorH ||
      state.mirrorV ||
      state.mirrorDiagMain ||
      state.mirrorDiagAnti ||
      state.mirrorRadial === "rot90" ||
      state.mirrorRadial === "oct45",
  );
}

/**
 * Calcula la posición efectiva del eje/centro de simetría `(axisX, axisY)` en unidades de grilla.
 * - Cuando `axis` es entero (ej. `32.0`), el eje cae ENTRE dos píxeles (modo Par / 2px).
 * - Cuando `axis` termina en `.5` (ej. `31.5`), el eje pasa por el CENTRO del píxel `31` (modo Impar / 1px Corazón).
 * @param {number} [w]
 * @param {number} [h]
 * @returns {{ axisX: number, axisY: number, isPixelCenterX: boolean, isPixelCenterY: boolean }}
 */
export function getSymmetryPivot(w, h) {
  const dims = w && h ? { w, h } : getGridDims();
  const isPixelMode = state.symmetryCenterMode === "pixel";
  const defaultX = isPixelMode ? Math.floor((dims.w - 1) / 2) + 0.5 : Math.floor(dims.w / 2);
  const defaultY = isPixelMode ? Math.floor((dims.h - 1) / 2) + 0.5 : Math.floor(dims.h / 2);

  const clampAxis = (val, maxDim, fallback) => {
    if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
    const snapped = Math.round(val * 2) / 2;
    return Math.max(0.5, Math.min(maxDim - 0.5, snapped));
  };

  const axisX = clampAxis(state.symmetryAxisX, dims.w, defaultX);
  const axisY = clampAxis(state.symmetryAxisY, dims.h, defaultY);
  const isPixelCenterX = Math.abs((axisX % 1) - 0.5) < 0.01;
  const isPixelCenterY = Math.abs((axisY % 1) - 0.5) < 0.01;

  return { axisX, axisY, isPixelCenterX, isPixelCenterY };
}

function isFullDihedralD4() {
  const mH = Boolean(state.mirrorH);
  const mV = Boolean(state.mirrorV);
  const mDM = Boolean(state.mirrorDiagMain);
  const mDA = Boolean(state.mirrorDiagAnti);
  if (state.mirrorRadial === "oct45") return true;
  if (state.mirrorRadial === "rot90" && (mH || mV || mDM || mDA)) return true;
  if (mH && mV && (mDM || mDA)) return true;
  if (mDM && mDA && (mH || mV)) return true;
  return false;
}

/**
 * Devuelve la lista deduplicada (1..8 elementos) de operadores afines enteros del grupo de simetría activo.
 * Para cada operador `{ swap, sx, sy, ox, oy }`:
 * - si `!swap`: `px = ox + sx * x`, `py = oy + sy * y`
 * - si `swap`: `px = ox + sx * y`, `py = oy + sy * x`
 * Resultado 100% equivalente a `getSymmetryPoints(x, y, w, h)` sin flotantes ni asignaciones por píxel.
 * @param {number} [w]
 * @param {number} [h]
 * @returns {Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>}
 */
export function getSymmetryTransforms(w, h) {
  if (!isSymmetryActive()) {
    return [{ swap: false, sx: 1, sy: 1, ox: 0, oy: 0 }];
  }
  const dims = w && h ? { w, h } : getGridDims();
  const { axisX, axisY } = getSymmetryPivot(dims.w, dims.h);

  /** @type {Array<[boolean, number, number]>} */
  let ops;
  if (isFullDihedralD4()) {
    ops = [
      [false, 1, 1],
      [false, -1, 1],
      [false, 1, -1],
      [false, -1, -1],
      [true, 1, 1],
      [true, -1, 1],
      [true, 1, -1],
      [true, -1, -1],
    ];
  } else {
    ops = state.mirrorRadial === "rot90"
      ? [
          [false, 1, 1],
          [true, -1, 1],
          [false, -1, -1],
          [true, 1, -1],
        ]
      : [[false, 1, 1]];
    if (state.mirrorH) {
      const len = ops.length;
      for (let i = 0; i < len; i++) ops.push([ops[i][0], -ops[i][1], ops[i][2]]);
    }
    if (state.mirrorV) {
      const len = ops.length;
      for (let i = 0; i < len; i++) ops.push([ops[i][0], ops[i][1], -ops[i][2]]);
    }
    if (state.mirrorDiagMain) {
      const len = ops.length;
      for (let i = 0; i < len; i++) ops.push([!ops[i][0], ops[i][2], ops[i][1]]);
    }
    if (state.mirrorDiagAnti) {
      const len = ops.length;
      for (let i = 0; i < len; i++) ops.push([!ops[i][0], -ops[i][2], -ops[i][1]]);
    }
  }

  const cX = Math.round(2 * axisX - 1);
  const cY = Math.round(2 * axisY - 1);
  const dXY = Math.round(axisX - axisY);
  const dYX = Math.round(axisY - axisX);
  const sXY = Math.round(axisX + axisY - 1);

  let seenMask = 0;
  /** @type {Array<{ swap: boolean, sx: number, sy: number, ox: number, oy: number }>} */
  const out = [];
  for (let i = 0; i < ops.length; i++) {
    const [swap, sx, sy] = ops[i];
    const bit = 1 << ((swap ? 4 : 0) | (sx < 0 ? 2 : 0) | (sy < 0 ? 1 : 0));
    if (seenMask & bit) continue;
    seenMask |= bit;
    const ox = swap ? (sx > 0 ? dXY : sXY) : (sx > 0 ? 0 : cX);
    const oy = swap ? (sy > 0 ? dYX : sXY) : (sy > 0 ? 0 : cY);
    out.push({ swap, sx, sy, ox, oy });
  }
  return out;
}

/**
 * Genera todas las coordenadas `[px, py]` simétricas para un punto `(x, y)` según los modos
 * activos (`mirrorH`, `mirrorV`, `mirrorRadial: "rot90" | "oct45"`) y el pivote `(axisX, axisY)`.
 * @param {number} x
 * @param {number} y
 * @param {number} [w]
 * @param {number} [h]
 * @returns {Array<[number, number]>} Lista deduplicada de coordenadas `[px, py]`.
 */
export function getSymmetryPoints(x, y, w, h) {
  const dims = w && h ? { w, h } : getGridDims();
  if (!isSymmetryActive()) return [[x, y]];

  const { axisX, axisY } = getSymmetryPivot(dims.w, dims.h);
  const dx = x + 0.5 - axisX;
  const dy = y + 0.5 - axisY;

  /** @type {Array<[number, number]>} */
  let vecs = [[dx, dy]];

  if (isFullDihedralD4()) {
    vecs = [
      [dx, dy],
      [-dx, dy],
      [dx, -dy],
      [-dx, -dy],
      [dy, dx],
      [-dy, dx],
      [dy, -dx],
      [-dy, -dx],
    ];
  } else {
    if (state.mirrorRadial === "rot90") {
      vecs = [
        [dx, dy],
        [-dy, dx],
        [-dx, -dy],
        [dy, -dx],
      ];
    }
    if (state.mirrorH) {
      const len = vecs.length;
      for (let i = 0; i < len; i++) {
        vecs.push([-vecs[i][0], vecs[i][1]]);
      }
    }
    if (state.mirrorV) {
      const len = vecs.length;
      for (let i = 0; i < len; i++) {
        vecs.push([vecs[i][0], -vecs[i][1]]);
      }
    }
    if (state.mirrorDiagMain) {
      const len = vecs.length;
      for (let i = 0; i < len; i++) {
        vecs.push([vecs[i][1], vecs[i][0]]);
      }
    }
    if (state.mirrorDiagAnti) {
      const len = vecs.length;
      for (let i = 0; i < len; i++) {
        vecs.push([-vecs[i][1], -vecs[i][0]]);
      }
    }
  }

  const seen = new Set();
  /** @type {Array<[number, number]>} */
  const out = [];
  for (const [tx, ty] of vecs) {
    const px = Math.round(axisX + tx - 0.5);
    const py = Math.round(axisY + ty - 0.5);
    const key = `${px},${py}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([px, py]);
    }
  }
  return out;
}

const SYM_VX = new Float64Array(32);
const SYM_VY = new Float64Array(32);
const SYM_PX = new Int32Array(32);
const SYM_PY = new Int32Array(32);

/**
 * Invoca `cb(px, py)` por cada coordenada simétrica deduplicada sin asignaciones en heap.
 * @param {number} x
 * @param {number} y
 * @param {number | undefined} w
 * @param {number | undefined} h
 * @param {(px: number, py: number) => void} cb
 */
export function forEachSymmetryPoint(x, y, w, h, cb) {
  if (!isSymmetryActive()) {
    cb(x, y);
    return;
  }
  const dims = w && h ? { w, h } : getGridDims();
  const { axisX, axisY } = getSymmetryPivot(dims.w, dims.h);
  const dx = x + 0.5 - axisX;
  const dy = y + 0.5 - axisY;

  let count = 0;
  if (isFullDihedralD4()) {
    SYM_VX[0] = dx; SYM_VY[0] = dy;
    SYM_VX[1] = -dx; SYM_VY[1] = dy;
    SYM_VX[2] = dx; SYM_VY[2] = -dy;
    SYM_VX[3] = -dx; SYM_VY[3] = -dy;
    SYM_VX[4] = dy; SYM_VY[4] = dx;
    SYM_VX[5] = -dy; SYM_VY[5] = dx;
    SYM_VX[6] = dy; SYM_VY[6] = -dx;
    SYM_VX[7] = -dy; SYM_VY[7] = -dx;
    count = 8;
  } else {
    if (state.mirrorRadial === "rot90") {
      SYM_VX[0] = dx; SYM_VY[0] = dy;
      SYM_VX[1] = -dy; SYM_VY[1] = dx;
      SYM_VX[2] = -dx; SYM_VY[2] = -dy;
      SYM_VX[3] = dy; SYM_VY[3] = -dx;
      count = 4;
    } else {
      SYM_VX[0] = dx; SYM_VY[0] = dy;
      count = 1;
    }
    if (state.mirrorH) {
      const len = count;
      for (let i = 0; i < len; i++) {
        SYM_VX[count] = -SYM_VX[i];
        SYM_VY[count] = SYM_VY[i];
        count++;
      }
    }
    if (state.mirrorV) {
      const len = count;
      for (let i = 0; i < len; i++) {
        SYM_VX[count] = SYM_VX[i];
        SYM_VY[count] = -SYM_VY[i];
        count++;
      }
    }
    if (state.mirrorDiagMain) {
      const len = count;
      for (let i = 0; i < len; i++) {
        SYM_VX[count] = SYM_VY[i];
        SYM_VY[count] = SYM_VX[i];
        count++;
      }
    }
    if (state.mirrorDiagAnti) {
      const len = count;
      for (let i = 0; i < len; i++) {
        SYM_VX[count] = -SYM_VY[i];
        SYM_VY[count] = -SYM_VX[i];
        count++;
      }
    }
  }

  let unique = 0;
  for (let i = 0; i < count; i++) {
    const px = Math.round(axisX + SYM_VX[i] - 0.5);
    const py = Math.round(axisY + SYM_VY[i] - 0.5);
    let dup = false;
    for (let j = 0; j < unique; j++) {
      if (SYM_PX[j] === px && SYM_PY[j] === py) {
        dup = true;
        break;
      }
    }
    if (!dup) {
      SYM_PX[unique] = px;
      SYM_PY[unique] = py;
      unique++;
    }
  }
  for (let i = 0; i < unique; i++) {
    cb(SYM_PX[i], SYM_PY[i]);
  }
}
