// @ts-check
/**
 * normalMapGenerator.js: Motor matemático puro de generación de Normal Maps 2D (Tangent Space)
 * e iluminación dinámica en tiempo real (Lambert + Blinn-Phong) para sprites y tilesets.
 */

function computeDistanceField(alphaMask, w, h, tileable = false) {
  const n = w * h;
  const dist = new Float32Array(n);
  const INF = 1e6;
  for (let i = 0; i < n; i++) {
    dist[i] = alphaMask[i] ? INF : 0;
  }

  const passes = tileable ? 2 : 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const idx = rowOff + x;
        if (dist[idx] === 0) continue;
        let best = dist[idx];
        let d;
        if (!tileable) {
          d = (x > 0 ? dist[idx - 1] : 0) + 1;
          if (d < best) best = d;
          d = (y > 0 ? dist[idx - w] : 0) + 1;
          if (d < best) best = d;
          d = (x > 0 && y > 0 ? dist[idx - w - 1] : 0) + 1.4142;
          if (d < best) best = d;
          d = (x + 1 < w && y > 0 ? dist[idx - w + 1] : 0) + 1.4142;
          if (d < best) best = d;
        } else {
          const xm = x > 0 ? x - 1 : w - 1;
          const xp = x + 1 < w ? x + 1 : 0;
          const ym = (y > 0 ? y - 1 : h - 1) * w;
          d = dist[rowOff + xm] + 1;
          if (d < best) best = d;
          d = dist[ym + x] + 1;
          if (d < best) best = d;
          d = dist[ym + xm] + 1.4142;
          if (d < best) best = d;
          d = dist[ym + xp] + 1.4142;
          if (d < best) best = d;
        }
        dist[idx] = best;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      const rowOff = y * w;
      for (let x = w - 1; x >= 0; x--) {
        const idx = rowOff + x;
        if (dist[idx] === 0) continue;
        let best = dist[idx];
        let d;
        if (!tileable) {
          d = (x + 1 < w ? dist[idx + 1] : 0) + 1;
          if (d < best) best = d;
          d = (y + 1 < h ? dist[idx + w] : 0) + 1;
          if (d < best) best = d;
          d = (x + 1 < w && y + 1 < h ? dist[idx + w + 1] : 0) + 1.4142;
          if (d < best) best = d;
          d = (x > 0 && y + 1 < h ? dist[idx + w - 1] : 0) + 1.4142;
          if (d < best) best = d;
        } else {
          const xm = x > 0 ? x - 1 : w - 1;
          const xp = x + 1 < w ? x + 1 : 0;
          const yp = (y + 1 < h ? y + 1 : 0) * w;
          d = dist[rowOff + xp] + 1;
          if (d < best) best = d;
          d = dist[yp + x] + 1;
          if (d < best) best = d;
          d = dist[yp + xp] + 1.4142;
          if (d < best) best = d;
          d = dist[yp + xm] + 1.4142;
          if (d < best) best = d;
        }
        dist[idx] = best;
      }
    }
  }

  let maxDist = 0;
  for (let i = 0; i < n; i++) {
    if (dist[i] < INF && dist[i] > maxDist) maxDist = dist[i];
  }
  const norm = maxDist > 0 ? maxDist : 1;
  for (let i = 0; i < n; i++) {
    if (dist[i] >= INF) dist[i] = 1;
    else dist[i] = Math.sqrt(Math.min(1, dist[i] / norm));
  }
  return dist;
}

function smoothHeightmap(height, alphaMask, w, h, passes, tileable) {
  if (passes <= 0 || w <= 0 || h <= 0) return height;
  const n = w * h;
  let cur = height;
  let next = new Float32Array(n);
  let spare = passes > 1 ? new Float32Array(n) : null;

  const smoothBorderPixel = (x, y, src, dst) => {
    const idx = y * w + x;
    if (!alphaMask[idx]) {
      dst[idx] = 0;
      return;
    }
    let sum = 0;
    let weight = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        let sx = x + dx;
        let sy = y + dy;
        if (tileable) {
          sx = ((sx % w) + w) % w;
          sy = ((sy % h) + h) % h;
        } else if (sx < 0 || sx >= w || sy < 0 || sy >= h) {
          continue;
        }
        const k = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
        sum += src[sy * w + sx] * k;
        weight += k;
      }
    }
    dst[idx] = weight > 0 ? sum / weight : src[idx];
  };

  for (let p = 0; p < passes; p++) {
    // Interior [1..h-2] x [1..w-2]: vecindad 3x3 siempre completa -> peso fijo 16 (x 0.0625)
    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * w;
      const ymOff = rowOff - w;
      const ypOff = rowOff + w;
      for (let x = 1; x < w - 1; x++) {
        const idx = rowOff + x;
        if (!alphaMask[idx]) {
          next[idx] = 0;
          continue;
        }
        next[idx] =
          (cur[ymOff + x - 1] +
            2 * cur[ymOff + x] +
            cur[ymOff + x + 1] +
            2 * cur[rowOff + x - 1] +
            4 * cur[idx] +
            2 * cur[rowOff + x + 1] +
            cur[ypOff + x - 1] +
            2 * cur[ypOff + x] +
            cur[ypOff + x + 1]) *
          0.0625;
      }
    }

    // Bordes (fila 0, fila h-1, col 0, col w-1)
    for (let x = 0; x < w; x++) {
      smoothBorderPixel(x, 0, cur, next);
      if (h > 1) smoothBorderPixel(x, h - 1, cur, next);
    }
    for (let y = 1; y < h - 1; y++) {
      smoothBorderPixel(0, y, cur, next);
      if (w > 1) smoothBorderPixel(w - 1, y, cur, next);
    }

    const tmp = cur === height ? spare : cur;
    cur = next;
    next = tmp || new Float32Array(n);
  }
  return cur;
}

/**
 * Construye un Heightmap `[0..1]` combinando volumen por silueta (Distance Field) y luminancia perceptual.
 * @param {Uint8ClampedArray} rgba
 * @param {number} w
 * @param {number} h
 * @param {{ bevelWeight?: number, lumaWeight?: number, smoothPasses?: number, tileable?: boolean }} [options]
 * @returns {{ height: Float32Array, alphaMask: Uint8Array }}
 */
export function buildSpriteHeightmap(rgba, w, h, { bevelWeight = 0.65, lumaWeight = 0.35, smoothPasses = 1, tileable = false } = {}) {
  const n = w * h;
  const alphaMask = new Uint8Array(n);
  const luma = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (rgba[o + 3] >= 16) {
      alphaMask[i] = 1;
      luma[i] = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;
    }
  }

  const bevel = computeDistanceField(alphaMask, w, h, tileable);
  const wSum = bevelWeight + lumaWeight || 1;
  const bw = bevelWeight / wSum;
  const lw = lumaWeight / wSum;
  let height = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!alphaMask[i]) continue;
    height[i] = bevel[i] * bw + luma[i] * lw;
  }

  if (smoothPasses > 0) {
    height = smoothHeightmap(height, alphaMask, w, h, Math.min(4, Math.round(smoothPasses)), tileable);
  }
  return { height, alphaMask };
}

/**
 * Genera el buffer RGBA del Normal Map (`#8080FF` plano en zonas neutras, alpha preservado).
 * @param {Uint8ClampedArray} rgba
 * @param {number} w
 * @param {number} h
 * @param {{ strength?: number, bevelWeight?: number, lumaWeight?: number, smoothPasses?: number, convention?: "opengl"|"directx", tileable?: boolean }} [options]
 * @returns {Uint8ClampedArray}
 */
export function generateNormalMapPixels(
  rgba,
  w,
  h,
  { strength = 2.5, bevelWeight = 0.65, lumaWeight = 0.35, smoothPasses = 1, convention = "opengl", tileable = false } = {},
) {
  const { height, alphaMask } = buildSpriteHeightmap(rgba, w, h, { bevelWeight, lumaWeight, smoothPasses, tileable });
  const out = new Uint8ClampedArray(w * h * 4);
  const ySign = convention === "directx" ? -1 : 1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    const ym = tileable ? (y > 0 ? y - 1 : h - 1) : (y > 0 ? y - 1 : 0);
    const yp = tileable ? (y + 1 < h ? y + 1 : 0) : (y + 1 < h ? y + 1 : h - 1);
    const ymOff = ym * w;
    const ypOff = yp * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const o = idx * 4;
      if (!alphaMask[idx]) {
        out[o] = 128;
        out[o + 1] = 128;
        out[o + 2] = 255;
        out[o + 3] = 0;
        continue;
      }

      const xm = tileable ? (x > 0 ? x - 1 : w - 1) : (x > 0 ? x - 1 : 0);
      const xp = tileable ? (x + 1 < w ? x + 1 : 0) : (x + 1 < w ? x + 1 : w - 1);

      const tl = height[ymOff + xm];
      const t = height[ymOff + x];
      const tr = height[ymOff + xp];
      const l = height[rowOff + xm];
      const r = height[rowOff + xp];
      const bl = height[ypOff + xm];
      const b = height[ypOff + x];
      const br = height[ypOff + xp];

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      const nx = -dX * strength;
      const ny = dY * strength * ySign;
      const invLen = 1 / (Math.sqrt(nx * nx + ny * ny + 1) || 1);

      out[o] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      out[o + 3] = rgba[o + 3];
    }
  }
  return out;
}

/**
 * Simula iluminación 2D en tiempo real sobre el sprite usando su Normal Map.
 * @param {Uint8ClampedArray} albedo
 * @param {Uint8ClampedArray} normals
 * @param {number} w
 * @param {number} h
 * @param {{ x?: number, y?: number, z?: number, color?: [number, number, number], ambient?: number, intensity?: number, specular?: number, convention?: "opengl"|"directx" }} [light]
 * @returns {Uint8ClampedArray}
 */
export function renderLitSpritePixels(
  albedo,
  normals,
  w,
  h,
  { x: lx = 0.35, y: ly = 0.25, z: lz = 0.45, color = [255, 240, 210], ambient = 0.28, intensity = 1.15, specular = 0.22, convention = "opengl" } = {},
) {
  const out = new Uint8ClampedArray(w * h * 4);
  const ySign = convention === "directx" ? -1 : 1;
  const lr = color[0] / 255;
  const lg = color[1] / 255;
  const lb = color[2] / 255;

  for (let y = 0; y < h; y++) {
    const py = (y + 0.5) / Math.max(1, h);
    for (let x = 0; x < w; x++) {
      const px = (x + 0.5) / Math.max(1, w);
      const o = (y * w + x) * 4;
      const a = albedo[o + 3];
      if (a < 16) continue;

      const nx = (normals[o] / 255) * 2 - 1;
      const ny = ((normals[o + 1] / 255) * 2 - 1) * ySign;
      const nz = (normals[o + 2] / 255) * 2 - 1;

      const dx = lx - px;
      const dy = -(ly - py);
      const dz = lz;
      const invLLen = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
      const ldx = dx * invLLen;
      const ldy = dy * invLLen;
      const ldz = dz * invLLen;

      const ndotl = Math.max(0, nx * ldx + ny * ldy + nz * ldz);
      const hx = ldx;
      const hy = ldy;
      const hz = ldz + 1;
      const invHLen = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
      const s = Math.max(0, (nx * hx + ny * hy + nz * hz) * invHLen);
      const s2 = s * s;
      const s4 = s2 * s2;
      const s8 = s4 * s4;
      const spec = (s8 * s8 * s8) * specular;

      const diffR = ambient + ndotl * intensity * lr;
      const diffG = ambient + ndotl * intensity * lg;
      const diffB = ambient + ndotl * intensity * lb;

      out[o] = Math.min(255, Math.round(albedo[o] * diffR + color[0] * spec));
      out[o + 1] = Math.min(255, Math.round(albedo[o + 1] * diffG + color[1] * spec));
      out[o + 2] = Math.min(255, Math.round(albedo[o + 2] * diffB + color[2] * spec));
      out[o + 3] = a;
    }
  }
  return out;
}
