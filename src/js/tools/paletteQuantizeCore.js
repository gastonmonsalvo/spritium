// @ts-check
/**
 * paletteQuantizeCore.js: Cuantización rápida de color RGB / OKLab hacia la paleta activa
 * usando arreglos tipados y caché espacial 15-bit RGB (sin dependencias del DOM).
 */

/**
 * Construye un cuantizador optimizado sobre `paletteMap` con soporte opcional de OKLab.
 * @param {Record<number, string | null | undefined>} paletteMap
 * @param {(hex: string) => [number, number, number] | null} parseRgbFn
 * @param {(r: number, g: number, b: number) => [number, number, number]} toOklabFn
 * @param {{ withOklab?: boolean }} [options]
 */
export function buildPaletteQuantizer(paletteMap, parseRgbFn, toOklabFn, { withOklab = true } = {}) {
  /** @type {number[]} */
  const rawIdx = [];
  /** @type {Array<[number, number, number]>} */
  const rawRgb = [];
  /** @type {Array<[number, number, number]>} */
  const rawLab = [];

  for (const [k, hex] of Object.entries(paletteMap || {})) {
    const idx = Number(k);
    if (idx <= 0 || !hex) continue;
    const rgb = parseRgbFn(hex);
    if (!rgb) continue;
    rawIdx.push(idx);
    rawRgb.push(rgb);
    if (withOklab) {
      rawLab.push(toOklabFn(rgb[0], rgb[1], rgb[2]));
    }
  }

  const count = rawIdx.length;
  const indices = new Int32Array(count);
  const rs = new Float64Array(count);
  const gs = new Float64Array(count);
  const bs = new Float64Array(count);
  const ls = withOklab ? new Float64Array(count) : null;
  const as = withOklab ? new Float64Array(count) : null;
  const bbs = withOklab ? new Float64Array(count) : null;

  for (let i = 0; i < count; i++) {
    indices[i] = rawIdx[i];
    rs[i] = rawRgb[i][0];
    gs[i] = rawRgb[i][1];
    bs[i] = rawRgb[i][2];
    if (withOklab && ls && as && bbs) {
      ls[i] = rawLab[i][0];
      as[i] = rawLab[i][1];
      bbs[i] = rawLab[i][2];
    }
  }

  // Caché 15-bit (5+5+5 bits = 32768 celdas) separada para RGB y OKLab
  const lutRgb = new Int32Array(32768);
  lutRgb.fill(-1);
  const lutLab = withOklab ? new Int32Array(32768) : null;
  if (lutLab) lutLab.fill(-1);

  return {
    count,
    indices,
    rs,
    gs,
    bs,
    ls,
    as,
    bbs,
    lutRgb,
    lutLab,
    toOklabFn,
  };
}

/**
 * Encuentra el índice de paleta más cercano a `(r, g, b)` en RGB o OKLab usando caché 15-bit.
 * @param {ReturnType<typeof buildPaletteQuantizer>} quantizer
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {{ useOklab?: boolean }} [options]
 * @returns {number}
 */
export function findNearestPaletteIndex(quantizer, r, g, b, { useOklab = true } = {}) {
  const { count, indices, rs, gs, bs, ls, as, bbs, lutRgb, lutLab, toOklabFn } = quantizer;
  if (count === 0) return 1;

  const cr = r < 0 ? 0 : r > 255 ? 255 : r;
  const cg = g < 0 ? 0 : g > 255 ? 255 : g;
  const cb = b < 0 ? 0 : b > 255 ? 255 : b;
  const key = (((cr >> 3) & 31) << 10) | (((cg >> 3) & 31) << 5) | ((cb >> 3) & 31);

  const canOklab = Boolean(useOklab && ls && as && bbs && lutLab);
  if (canOklab) {
    const cached = lutLab[key];
    if (cached !== -1) return cached;
    const [L, a, ob] = toOklabFn(cr, cg, cb);
    let bestIdx = indices[0];
    let bestDist = Infinity;
    for (let i = 0; i < count; i++) {
      const dL = L - ls[i];
      const da = a - as[i];
      const db = ob - bbs[i];
      const d = dL * dL + da * da + db * db;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = indices[i];
      }
    }
    lutLab[key] = bestIdx;
    return bestIdx;
  }

  const cached = lutRgb[key];
  if (cached !== -1) return cached;
  let bestIdx = indices[0];
  let bestDist = Infinity;
  for (let i = 0; i < count; i++) {
    const dr = cr - rs[i];
    const dg = cg - gs[i];
    const db = cb - bs[i];
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = indices[i];
    }
  }
  lutRgb[key] = bestIdx;
  return bestIdx;
}
