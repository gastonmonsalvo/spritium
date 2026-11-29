// @ts-check
/**
 * spritesheetPackCore.js: Cálculo puro de bounds recortados, shelf-packing 2D
 * y construcción del JSON de atlas de spritesheet sin dependencias del DOM ni Canvas 2D.
 */

/**
 * Calcula el bounding box opaco mínimo de un frame según las capas visibles y `paletteMap`.
 * @param {{ layers?: Array<{ visible?: boolean, opacity?: number, grid?: any[][] }> }} frame
 * @param {Record<number, string | null>} paletteMap
 * @param {number} width
 * @param {number} height
 * @returns {{ x: number, y: number, w: number, h: number, empty: boolean }}
 */
export function getTrimmedFrameBounds(frame, paletteMap, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (const layer of frame?.layers || []) {
    if (!layer.visible || !layer.grid || layer.opacity === 0) continue;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = layer.grid[y]?.[x];
        if (idx && idx !== 0 && paletteMap?.[idx]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: 1, h: 1, empty: true };
  }
  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    empty: false,
  };
}

/**
 * Empaqueta ítems con `trim: { w, h }` mediante shelf-packing compacto con padding.
 * @param {Array<{ trim: { w: number, h: number } }>} items
 * @param {number} [padding=1]
 * @returns {{ placements: Array<{ atlasX: number, atlasY: number }>, atlasW: number, atlasH: number }}
 */
export function packAtlasShelfLayout(items, padding = 1) {
  const count = items.length;
  const maxItemW = Math.max(...items.map((it) => it.trim.w), 1);
  const targetAtlasW = Math.max(maxItemW + padding * 2, Math.ceil(Math.sqrt(count)) * (maxItemW + padding));

  let curX = 0;
  let curY = 0;
  let rowH = 0;
  let atlasW = 1;
  let atlasH = 1;
  const placements = [];

  for (const it of items) {
    if (curX > 0 && curX + it.trim.w + padding > targetAtlasW) {
      curX = 0;
      curY += rowH + padding;
      rowH = 0;
    }
    placements.push({ atlasX: curX, atlasY: curY });
    curX += it.trim.w + padding;
    rowH = Math.max(rowH, it.trim.h);
    atlasW = Math.max(atlasW, curX - padding);
    atlasH = Math.max(atlasH, curY + rowH);
  }

  return { placements, atlasW, atlasH };
}

/**
 * Construye el esquema JSON estándar (Aseprite-compatible) del atlas empaquetado.
 * @param {{
 *   items: Array<{ key: string, atlasX: number, atlasY: number, trim: { x: number, y: number, w: number, h: number, empty: boolean }, duration: number }>,
 *   width: number,
 *   height: number,
 *   atlasW: number,
 *   atlasH: number,
 *   baseName: string,
 *   pngFilename: string,
 *   frameTags?: Array<{ name: string, from: number, to: number, color?: string }>,
 * }} params
 */
export function buildPackedAtlasJson({
  items,
  width,
  height,
  atlasW,
  atlasH,
  baseName,
  pngFilename,
  frameTags,
}) {
  const framesHash = {};
  for (const it of items) {
    framesHash[it.key] = {
      frame: { x: it.atlasX, y: it.atlasY, w: it.trim.w, h: it.trim.h },
      rotated: false,
      trimmed: !it.trim.empty && (it.trim.w !== width || it.trim.h !== height),
      spriteSourceSize: { x: it.trim.x, y: it.trim.y, w: it.trim.w, h: it.trim.h },
      sourceSize: { w: width, h: height },
      duration: it.duration,
      pivot: { x: 0.5, y: 0.5 },
    };
  }

  return {
    frames: framesHash,
    meta: {
      app: "https://github.com/gastonmonsalvo",
      version: "1.0",
      image: pngFilename,
      format: "RGBA8888",
      size: { w: atlasW, h: atlasH },
      scale: "1",
      frameTags:
        frameTags && frameTags.length > 0
          ? frameTags.map((t) => ({
              name: t.name,
              from: t.from,
              to: t.to,
              direction: "forward",
              color: t.color,
            }))
          : [
              {
                name: baseName,
                from: 0,
                to: Math.max(0, items.length - 1),
                direction: "forward",
              },
            ],
    },
  };
}
