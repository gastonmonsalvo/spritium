// @ts-check
/**
 * GridAndGuidesRenderer.js: Renderizado de grillas adaptativas LOD por luminancia,
 * ejes de simetría H/V, marco central de Tiled Mode y guías magnéticas de Snap.
 */

import { state, getGridDims, isSymmetryActive, getSymmetryPivot } from "../core/state.js";
import { parseColorToRgb } from "../core/color.js";
import { getVisibleSymmetryAxesFlags } from "./symmetryDragCore.js";

let lastEstimatedLum = null;
let lastLumKey = "";
let lastLumTime = 0;
let lastGridOverlayStyleKey = "";

/**
 * Estima la luminancia media del lienzo muestreando hasta 1024 puntos para ajustar el contraste de la grilla.
 * Cachea la estimación hasta 250 ms durante trazos continuos si no cambió la estructura o tema.
 * @param {Array<any>} layersStack
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function estimateCanvasLuminance(layersStack, w, h) {
  const isLightTheme =
    Boolean(state.isLightTheme) ||
    (typeof document !== "undefined" && document.body?.classList.contains("theme-light"));
  const transparentLum =
    typeof state.canvasBgLightness === "number"
      ? state.canvasBgLightness
      : isLightTheme
        ? 0.85
        : 0.15;

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const lumKey = `${w}x${h}:${layersStack.length}:${state.activeLayerIndex}:${isLightTheme ? 1 : 0}:${transparentLum}:${state.currentHistoryActionId}`;
  if (lastEstimatedLum !== null && lumKey === lastLumKey && now - lastLumTime < 250) {
    return lastEstimatedLum;
  }

  let lumSum = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(Math.max(w, h) / 32));
  const lumCache = new Map();

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      let topIdx = 0;
      for (let li = layersStack.length - 1; li >= 0; li--) {
        const l = layersStack[li];
        if (!l.visible || !l.grid) continue;
        const v = l.grid[y]?.[x];
        if (v && v !== 0) {
          topIdx = v;
          break;
        }
      }
      if (topIdx === 0) {
        lumSum += transparentLum;
        count++;
        continue;
      }
      let lum = lumCache.get(topIdx);
      if (lum === undefined) {
        const rgb = parseColorToRgb(state.paletteMap[topIdx]);
        lum = rgb ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 : transparentLum;
        lumCache.set(topIdx, lum);
      }
      lumSum += lum;
      count++;
    }
  }
  const result = count > 0 ? lumSum / count : transparentLum;
  lastEstimatedLum = result;
  lastLumKey = lumKey;
  lastLumTime = now;
  return result;
}

/**
 * Dibuja la grilla de píxeles con nivel de detalle progresivo (LOD) según el zoom y luminancia del fondo.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<any>} layersToDraw
 * @param {number} w
 * @param {number} h
 * @param {number} cellSize
 * @param {number} tilesX
 * @param {number} tilesY
 * @param {number} totalW
 * @param {number} totalH
 * @param {number} zoom
 */
export function drawAdaptivePixelGrid(ctx, layersToDraw, w, h, cellSize, tilesX, tilesY, totalW, totalH, zoom) {
  const overlay = typeof document !== "undefined" ? document.getElementById("gridOverlay") : null;
  const cg = state.customGrid;
  const hasCustomGrid = Boolean(cg?.enabled && (cg.w || 0) >= 2 && (cg.h || 0) >= 2);
  if (state.showGrid === false && !hasCustomGrid) {
    if (overlay && lastGridOverlayStyleKey !== "none") {
      lastGridOverlayStyleKey = "none";
      overlay.style.display = "none";
    }
    return;
  }

  const screenPixelSize = cellSize * zoom;
  const avgLum = estimateCanvasLuminance(layersToDraw, w, h);
  const baseAutoColor = state.baseGridConfig?.autoColor !== false;
  const manualBaseHex = String(state.baseGridConfig?.color || "#38bdf8").trim();
  const manualBaseRgb = !baseAutoColor ? parseColorToRgb(manualBaseHex) : null;
  const manualAlphaScale =
    !baseAutoColor && /^#[0-9a-f]{8}$/i.test(manualBaseHex)
      ? Math.max(0.15, parseInt(manualBaseHex.slice(7, 9), 16) / 255)
      : 1;
  const gridRgb = manualBaseRgb
    ? `${manualBaseRgb[0]}, ${manualBaseRgb[1]}, ${manualBaseRgb[2]}`
    : (avgLum > 0.52 ? "15, 23, 42" : "255, 255, 255");
  const blockAlpha = Number(((manualBaseRgb ? 0.42 : (avgLum > 0.52 ? 0.38 : 0.28)) * manualAlphaScale).toFixed(3));
  const maxDim = Math.max(w, h);

  const layers = [];
  const addStep = (stepX, alpha, stepY = stepX) => {
    if ((stepX >= w && stepY >= h) || stepX < 1 || stepY < 1) return;
    layers.push({ stepX, stepY, alpha });
  };

  if (state.showGrid !== false) {
    const baseMode = state.baseGridConfig?.mode || "adaptive";
    if (baseMode === "fixed") {
      const fixedStepX = Math.max(1, Math.min(128, Math.round(Number(state.baseGridConfig?.stepX ?? state.baseGridConfig?.step) || 8)));
      const fixedStepY = Math.max(1, Math.min(128, Math.round(Number(state.baseGridConfig?.stepY ?? state.baseGridConfig?.step) || 8)));
      addStep(fixedStepX, blockAlpha, fixedStepY);
    } else if (screenPixelSize < 3) {
      addStep(32, blockAlpha);
    } else if (screenPixelSize < 5) {
      addStep(8, blockAlpha * 0.55);
      addStep(16, blockAlpha);
    } else if (screenPixelSize < 8) {
      addStep(screenPixelSize >= 6.5 ? 2 : 4, blockAlpha * 0.55);
      addStep(8, blockAlpha);
    } else {
      const fineAlpha = Math.min(0.32, ((manualBaseRgb ? 0.2 : (avgLum > 0.52 ? 0.16 : 0.13)) + (screenPixelSize - 8) * 0.01) * manualAlphaScale);
      addStep(1, Number(fineAlpha.toFixed(3)));
      addStep(8, blockAlpha);
    }
  }

  const customAlpha = Math.max(0.1, Math.min(1, Number(cg?.opacity ?? 0.45)));
  const customThickness = Math.max(1, Math.min(3, Number(cg?.thickness ?? 1) || 1));
  const useAutoColor = cg?.autoColor !== false;
  const customRgb = hasCustomGrid
    ? (useAutoColor
      ? (avgLum > 0.52 ? [37, 99, 235] : [167, 139, 250])
      : (parseColorToRgb(cg.color || "#8b5cf6") || [139, 92, 246]))
    : null;
  const effectiveCustomAlpha = useAutoColor && avgLum > 0.52 ? Math.max(0.6, customAlpha) : customAlpha;
  const customRgba = hasCustomGrid && customRgb
    ? `rgba(${customRgb[0]}, ${customRgb[1]}, ${customRgb[2]}, ${effectiveCustomAlpha})`
    : null;

  if (overlay) {
    if (layers.length === 0 && !hasCustomGrid) {
      if (lastGridOverlayStyleKey !== "none") {
        lastGridOverlayStyleKey = "none";
        overlay.style.display = "none";
      }
      return;
    }
    const scaledW = Math.round(totalW * zoom);
    const scaledH = Math.round(totalH * zoom);
    const cellCssX = scaledW / (w * tilesX);
    const cellCssY = scaledH / (h * tilesY);

    // En orden inverso para que la sub-grilla custom y los bloques queden encima de la grilla fina
    const ordered = [...layers].reverse();
    const bgImages = [];
    const bgSizes = [];
    if (hasCustomGrid && customRgba) {
      const stepW = (cellCssX * Math.max(2, Math.round(cg.w))).toFixed(4);
      const stepH = (cellCssY * Math.max(2, Math.round(cg.h))).toFixed(4);
      bgImages.push(
        `linear-gradient(to right, ${customRgba} 0, ${customRgba} ${customThickness}px, transparent ${customThickness}px)`,
        `linear-gradient(to bottom, ${customRgba} 0, ${customRgba} ${customThickness}px, transparent ${customThickness}px)`,
      );
      bgSizes.push(`${stepW}px ${stepH}px`, `${stepW}px ${stepH}px`);
    }
    for (const { stepX, stepY, alpha } of ordered) {
      const color = `rgba(${gridRgb}, ${alpha})`;
      const stepW = (cellCssX * stepX).toFixed(4);
      const stepH = (cellCssY * stepY).toFixed(4);
      bgImages.push(
        `linear-gradient(to right, ${color} 0, ${color} 1px, transparent 1px)`,
        `linear-gradient(to bottom, ${color} 0, ${color} 1px, transparent 1px)`,
      );
      bgSizes.push(`${stepW}px ${stepH}px`, `${stepW}px ${stepH}px`);
    }
    const bgImgStr = bgImages.join(", ");
    const bgSizeStr = bgSizes.join(", ");
    const styleKey = `${bgImgStr}|${bgSizeStr}`;
    if (styleKey === lastGridOverlayStyleKey) return;
    lastGridOverlayStyleKey = styleKey;
    overlay.style.display = "block";
    overlay.style.backgroundImage = bgImgStr;
    overlay.style.backgroundSize = bgSizeStr;
    overlay.style.backgroundPosition = "0 0";
    return;
  }

  // Fallback para entornos sin DOM (ej. pruebas headless puras)
  ctx.save();
  ctx.lineWidth = Math.max(0.5, 1 / zoom);
  const totalCols = w * tilesX;
  const totalRows = h * tilesY;
  for (const { stepX, stepY, alpha } of layers) {
    ctx.strokeStyle = `rgba(${gridRgb}, ${alpha})`;
    ctx.beginPath();
    for (let i = 0; i <= totalCols; i += stepX) {
      const pos = Math.floor(i * cellSize) + 0.5;
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, totalH);
    }
    for (let i = 0; i <= totalRows; i += stepY) {
      const pos = Math.floor(i * cellSize) + 0.5;
      ctx.moveTo(0, pos);
      ctx.lineTo(totalW, pos);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Dibuja las líneas guía centrales del lienzo (rojizo sutil) sobre la cuadrícula para ubicar
 * el medio exacto en resoluciones estándar y personalizadas (línea central en pares, banda 1px en impares).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} tileOriginX
 * @param {number} tileOriginY
 * @param {number} baseW
 * @param {number} baseH
 * @param {number} w
 * @param {number} h
 * @param {number} zoom
 */
export function drawCanvasCenterGuides(ctx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom = 1) {
  if (state.showCenterGuides === false) return;
  if (w < 4 && h < 4) return;

  const cellW = baseW / w;
  const cellH = baseH / h;
  const cgCfg = state.centerGuidesConfig || {};
  const screenThick = Math.max(0.5, Math.min(3, Number(cgCfg.thickness ?? 1) || 1));
  const lineW = screenThick / Math.max(0.25, zoom || 1);
  const baseAlpha = Math.max(0.1, Math.min(1, Number(cgCfg.opacity ?? 0.45)));
  const isLightTheme =
    Boolean(state.isLightTheme) ||
    (typeof document !== "undefined" && document.body?.classList.contains("theme-light"));
  const isLightSurface =
    typeof state.canvasBgLightness === "number" ? state.canvasBgLightness >= 0.5 : isLightTheme;
  const rgb = cgCfg.autoColor !== false
    ? (isLightSurface ? [185, 28, 28] : [239, 68, 68])
    : (parseColorToRgb(cgCfg.color || "#ef4444") || [239, 68, 68]);
  const lineAlpha = cgCfg.autoColor !== false && isLightSurface ? Math.max(0.54, baseAlpha) : baseAlpha;
  const lineStroke = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${lineAlpha})`;
  const bandFill = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(lineAlpha * 0.24).toFixed(3)})`;
  const bandStroke = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(lineAlpha * 0.72).toFixed(3)})`;

  ctx.save();
  ctx.beginPath();
  ctx.rect(tileOriginX, tileOriginY, baseW, baseH);
  ctx.clip();

  if (w >= 4) {
    if (w % 2 === 0 || cgCfg.oddHalfLine) {
      const midX = tileOriginX + (w / 2) * cellW;
      ctx.strokeStyle = lineStroke;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(midX, tileOriginY);
      ctx.lineTo(midX, tileOriginY + baseH);
      ctx.stroke();
    } else {
      const col = Math.floor(w / 2);
      const x0 = tileOriginX + col * cellW;
      ctx.fillStyle = bandFill;
      ctx.fillRect(x0, tileOriginY, cellW, baseH);
      ctx.strokeStyle = bandStroke;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(x0, tileOriginY);
      ctx.lineTo(x0, tileOriginY + baseH);
      ctx.moveTo(x0 + cellW, tileOriginY);
      ctx.lineTo(x0 + cellW, tileOriginY + baseH);
      ctx.stroke();
    }
  }

  if (h >= 4) {
    if (h % 2 === 0 || cgCfg.oddHalfLine) {
      const midY = tileOriginY + (h / 2) * cellH;
      ctx.strokeStyle = lineStroke;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(tileOriginX, midY);
      ctx.lineTo(tileOriginX + baseW, midY);
      ctx.stroke();
    } else {
      const row = Math.floor(h / 2);
      const y0 = tileOriginY + row * cellH;
      ctx.fillStyle = bandFill;
      ctx.fillRect(tileOriginX, y0, baseW, cellH);
      ctx.strokeStyle = bandStroke;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(tileOriginX, y0);
      ctx.lineTo(tileOriginX + baseW, y0);
      ctx.moveTo(tileOriginX, y0 + cellH);
      ctx.lineTo(tileOriginX + baseW, y0 + cellH);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * Dibuja los ejes de simetría Horizontal, Vertical y Radial (90°/45°), handles arrastrables y badge en vivo.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} tileOriginX
 * @param {number} tileOriginY
 * @param {number} baseW
 * @param {number} baseH
 * @param {number} [zoom=1]
 */
export function drawSymmetryAxes(ctx, tileOriginX, tileOriginY, baseW, baseH, zoom = 1) {
  if (!isSymmetryActive()) return;
  const { w, h } = getGridDims();
  const cellW = baseW / w;
  const cellH = baseH / h;
  const invZ = 1 / Math.max(0.25, zoom || 1);
  const { axisX, axisY, isPixelCenterX, isPixelCenterY } = getSymmetryPivot(w, h);
  const midX = tileOriginX + axisX * cellW;
  const midY = tileOriginY + axisY * cellH;

  const { showX, showY, showDiagMain, showDiagAnti, showPivot } = getVisibleSymmetryAxesFlags(state);
  const activeTarget = state.symmetryDragTarget || state.symmetryHoverTarget || null;
  const symCfg = state.symmetryGuidesConfig || {};
  const opacity = Math.max(0.1, Math.min(1, Number(symCfg.opacity ?? 0.9)));
  const thickness = Math.max(0.5, Math.min(3, Number(symCfg.thickness ?? 1.5)));
  const lineStyle = symCfg.lineStyle || "dashed";
  const useAutoColor = symCfg.autoColor !== false;
  const isLightTheme =
    Boolean(state.isLightTheme) ||
    (typeof document !== "undefined" &&
      (document.body?.classList.contains("theme-light") ||
        document.body?.classList.contains("theme-win98")));
  const baseAxisColor = useAutoColor
    ? (isLightTheme ? "#030f14" : "#38bdf8")
    : (symCfg.color || "#030f14");
  const baseDiagColor = useAutoColor
    ? (isLightTheme ? "#7c3aed" : "#a855f7")
    : (symCfg.diagColor || "#a855f7");
  const dashPattern = lineStyle === "solid" ? [] : lineStyle === "dotted" ? [2, 3] : [5, 4];

  ctx.save();
  ctx.beginPath();
  ctx.rect(tileOriginX, tileOriginY, baseW, baseH);
  ctx.clip();

  // Sombreado sutil de la columna/fila central cuando el eje está en modo "En Píxel (1px - Corazón)"
  ctx.fillStyle = "rgba(56, 189, 248, 0.13)";
  if (showX && isPixelCenterX) {
    const col = Math.floor(axisX);
    ctx.fillRect(tileOriginX + col * cellW, tileOriginY, cellW, baseH);
  }
  if (showY && isPixelCenterY) {
    const row = Math.floor(axisY);
    ctx.fillRect(tileOriginX, tileOriginY + row * cellH, baseW, cellH);
  }

  const drawAxis = (x1, y1, x2, y2, color, highlight = false) => {
    const lw = Math.max(0.35, (highlight ? thickness + 0.6 : thickness) * invZ);
    ctx.save();
    ctx.globalAlpha = highlight ? Math.min(1, opacity + 0.15) : opacity;
    ctx.lineWidth = lw;
    ctx.setLineDash(dashPattern);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };

  if (showX) {
    const hl = activeTarget === "x" || activeTarget === "pivot";
    drawAxis(midX, tileOriginY, midX, tileOriginY + baseH, hl ? "#7dd3fc" : baseAxisColor, hl);
  }
  if (showY) {
    const hl = activeTarget === "y" || activeTarget === "pivot";
    drawAxis(tileOriginX, midY, tileOriginX + baseW, midY, hl ? "#7dd3fc" : baseAxisColor, hl);
  }

  if (showDiagMain || showDiagAnti) {
    const span = Math.max(baseW, baseH) * 1.5;
    const hl = activeTarget === "pivot";
    const diagColor = hl ? "#d8b4fe" : baseDiagColor;
    if (showDiagMain) drawAxis(midX - span, midY - span, midX + span, midY + span, diagColor, hl);
    if (showDiagAnti) drawAxis(midX - span, midY + span, midX + span, midY - span, diagColor, hl);
  }

  if (showPivot) {
    const hl = activeTarget === "pivot";
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(midX, midY, (hl ? 5.5 : 4) * invZ, 0, Math.PI * 2);
    ctx.fillStyle = showDiagMain || showDiagAnti ? baseDiagColor : baseAxisColor;
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * invZ);
    ctx.strokeStyle = hl ? "#ffffff" : "#09090b";
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Dibuja las guías de referencia personalizadas arrastradas desde las reglas (estilo Photoshop / Aseprite).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} tileOriginX
 * @param {number} tileOriginY
 * @param {number} baseW
 * @param {number} baseH
 * @param {number} w
 * @param {number} h
 * @param {number} zoom
 */
export function drawRulerGuides(ctx, tileOriginX, tileOriginY, baseW, baseH, w, h, zoom = 1) {
  const guides = Array.isArray(state.rulerGuides) ? state.rulerGuides : [];
  const drag = state.activeGuideDrag?.valid ? state.activeGuideDrag : null;
  if (!guides.length && !drag) return;

  const cellW = baseW / w;
  const cellH = baseH / h;
  const all = drag ? [...guides, drag] : guides;

  ctx.save();
  ctx.beginPath();
  ctx.rect(tileOriginX, tileOriginY, baseW, baseH);
  ctx.clip();
  ctx.lineWidth = Math.max(1, 1.25 / (zoom || 1));

  for (const g of all) {
    const isPreview = g === drag;
    ctx.setLineDash(isPreview ? [3, 3] : [5, 4]);
    ctx.strokeStyle = isPreview ? "rgba(52, 211, 153, 0.98)" : "rgba(16, 185, 129, 0.85)";
    ctx.beginPath();
    if (g.axis === "v") {
      const gx = Math.round(tileOriginX + g.pos * cellW) + 0.5;
      ctx.moveTo(gx, tileOriginY);
      ctx.lineTo(gx, tileOriginY + baseH);
    } else {
      const gy = Math.round(tileOriginY + g.pos * cellH) + 0.5;
      ctx.moveTo(tileOriginX, gy);
      ctx.lineTo(tileOriginX + baseW, gy);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Dibuja el borde delimitador del tile central cuando Tiled Mode está activo.
 * @param {CanvasRenderingContext2D} ctx
 * @param {boolean} isTiled
 * @param {number} tileOriginX
 * @param {number} tileOriginY
 * @param {number} baseW
 * @param {number} baseH
 * @param {number} zoom
 */
export function drawTiledCenterBorder(ctx, isTiled, tileOriginX, tileOriginY, baseW, baseH, zoom) {
  if (!isTiled) return;
  ctx.save();
  ctx.lineWidth = Math.max(1.5, 2 / zoom);
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = "rgba(16, 185, 129, 0.9)";
  ctx.strokeRect(tileOriginX + 0.5, tileOriginY + 0.5, baseW - 1, baseH - 1);
  ctx.restore();
}

/**
 * Dibuja las guías magnéticas magenta al mover con Ctrl presionado.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cellSize
 * @param {number} baseW
 * @param {number} baseH
 */
export function drawSnapGuides(ctx, cellSize, baseW, baseH) {
  if (!state.snapGuides) return;
  ctx.save();
  ctx.strokeStyle = "#ec4899";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  if (state.snapGuides.x !== undefined) {
    const gx = Math.round(state.snapGuides.x * cellSize) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, baseH);
    ctx.stroke();
  }
  if (state.snapGuides.y !== undefined) {
    const gy = Math.round(state.snapGuides.y * cellSize) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(baseW, gy);
    ctx.stroke();
  }
  ctx.restore();
}
