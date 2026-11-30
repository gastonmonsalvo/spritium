/**
 * rulers.js: Reglas visuales (horizontal y vertical) sincronizadas con la resolución y zoom del lienzo,
 * con indicador en vivo de la coordenada del cursor.
 */

import { CANVAS_PX, state, getGridDims, isSymmetryActive, getSymmetryPivot } from "../core/state.js";
import { computeRulerMetrics } from "./rulersCore.js";
import { getVisibleSymmetryAxesFlags } from "./symmetryDragCore.js";

export { getTickStep, resolveRulerSteps, computeRulerMetrics } from "./rulersCore.js";

let lastRulerSig = "";

/**
 * Dibuja las reglas superior e izquierda alineadas con el tamaño visual actual del canvas.
 */
export function renderRulers() {
  if (typeof document === "undefined") return;
  const topCanvas = document.getElementById("rulerTop");
  const leftCanvas = document.getElementById("rulerLeft");
  if (!topCanvas || !leftCanvas) return;

  const wrapper = topCanvas.closest(".canvas-with-rulers");
  if (wrapper) {
    wrapper.classList.toggle("no-rulers", !state.showRulers);
  }
  if (!state.showRulers) {
    lastRulerSig = "hidden";
    return;
  }

  const { w, h } = getGridDims();
  const {
    cellPx,
    tilesX,
    tilesY,
    centerTx,
    centerTy,
    displayW,
    displayH,
    stepX,
    labelStepX,
    stepY,
    labelStepY,
  } = computeRulerMetrics({
    w,
    h,
    zoom: state.zoom || 1,
    canvasPx: CANVAS_PX,
    tiledMode: state.tiledMode || "none",
    rulerConfig: state.rulerConfig,
  });
  const thickness = 20;

  if (topCanvas.width !== displayW || topCanvas.height !== thickness) {
    topCanvas.width = displayW;
    topCanvas.height = thickness;
  }
  topCanvas.style.width = `${displayW}px`;
  topCanvas.style.height = `${thickness}px`;

  if (leftCanvas.width !== thickness || leftCanvas.height !== displayH) {
    leftCanvas.width = thickness;
    leftCanvas.height = displayH;
  }
  leftCanvas.style.width = `${thickness}px`;
  leftCanvas.style.height = `${displayH}px`;

  const isLight = document.body?.classList.contains("theme-light");
  const isWin98 = document.body?.classList.contains("theme-win98");
  const guidesSig = Array.isArray(state.rulerGuides) && state.rulerGuides.length
    ? state.rulerGuides.map((g) => `${g.axis}:${g.pos}`).join(",")
    : "";
  const symSig = isSymmetryActive()
    ? `${state.mirrorH ? 1 : 0}${state.mirrorV ? 1 : 0}${state.mirrorDiagMain ? 1 : 0}${state.mirrorDiagAnti ? 1 : 0}:${state.mirrorRadial || "none"}:${state.symmetryCenterMode || "edge"}:${state.symmetryAxisX ?? ""}:${state.symmetryAxisY ?? ""}`
    : "";
  const sig = `${displayW}x${displayH}:${state.zoom || 1}:${state.tiledMode || "none"}:${isLight ? 1 : 0}${isWin98 ? 1 : 0}:${state.cursorPos?.x ?? ""},${state.cursorPos?.y ?? ""}:${guidesSig}:${symSig}:${state.customGrid?.enabled ? `${state.customGrid.w}x${state.customGrid.h}` : ""}`;
  if (sig === lastRulerSig) return;
  lastRulerSig = sig;

  const tCtx = topCanvas.getContext("2d");
  const lCtx = leftCanvas.getContext("2d");
  const bg = isWin98 ? "#c0c0c0" : isLight ? "#E8DFCF" : "#18181B";
  const tickColor = isWin98 ? "#808080" : isLight ? "#A5947B" : "#52525B";
  const labelColor = isWin98 ? "#000000" : isLight ? "#574A3B" : "#8E8E98";
  const cursorHighlight = isWin98 ? "rgba(0, 0, 128, 0.28)" : "rgba(59, 130, 246, 0.35)";

  tCtx.fillStyle = bg;
  tCtx.fillRect(0, 0, displayW, thickness);
  lCtx.fillStyle = bg;
  lCtx.fillRect(0, 0, thickness, displayH);

  // Resaltar celda actual del cursor sobre ambas reglas
  if (state.cursorPos) {
    const cx = Math.floor(state.cursorPos.x * cellPx);
    const cw = Math.max(1, Math.floor((state.cursorPos.x + 1) * cellPx) - cx);
    tCtx.fillStyle = cursorHighlight;
    tCtx.fillRect(cx, 0, cw, thickness);

    const cy = Math.floor(state.cursorPos.y * cellPx);
    const ch = Math.max(1, Math.floor((state.cursorPos.y + 1) * cellPx) - cy);
    lCtx.fillStyle = cursorHighlight;
    lCtx.fillRect(0, cy, thickness, ch);
  }

  tCtx.strokeStyle = tickColor;
  tCtx.fillStyle = labelColor;
  tCtx.font = "9px monospace";
  tCtx.textBaseline = "top";

  lCtx.strokeStyle = tickColor;
  lCtx.fillStyle = labelColor;
  lCtx.font = "9px monospace";
  lCtx.textBaseline = "top";

  const totalCols = w * tilesX;
  const totalRows = h * tilesY;

  for (let i = 0; i <= totalCols; i++) {
    const localI = i % w;
    const isMajor = localI % stepX === 0;
    const isLabel = localI % labelStepX === 0;
    const isMinor = !isMajor && stepX >= 4 && localI % (stepX / 2) === 0;
    if (!isMajor && !isMinor) continue;

    const pos = Math.floor(i * cellPx) + 0.5;
    const tickLen = isLabel ? 8 : isMajor ? 6 : 4;

    tCtx.beginPath();
    tCtx.moveTo(pos, thickness);
    tCtx.lineTo(pos, thickness - tickLen);
    tCtx.stroke();
    if (isLabel && i < totalCols) {
      tCtx.fillText(String(localI), pos + 2, 2);
    }
  }

  for (let i = 0; i <= totalRows; i++) {
    const localI = i % h;
    const isMajor = localI % stepY === 0;
    const isLabel = localI % labelStepY === 0;
    const isMinor = !isMajor && stepY >= 4 && localI % (stepY / 2) === 0;
    if (!isMajor && !isMinor) continue;

    const pos = Math.floor(i * cellPx) + 0.5;
    const tickLen = isLabel ? 8 : isMajor ? 6 : 4;

    lCtx.beginPath();
    lCtx.moveTo(thickness, pos);
    lCtx.lineTo(thickness - tickLen, pos);
    lCtx.stroke();
    if (isLabel && i < totalRows) {
      lCtx.save();
      lCtx.translate(2, pos + 2);
      lCtx.fillText(String(localI), 0, 0);
      lCtx.restore();
    }
  }

  // Marca central rojiza ligeramente más larga en las reglas para ubicar el medio del lienzo
  if (state.showCenterRulerMarks !== false) {
    const centerTickColor = isLight ? "rgba(185, 28, 28, 0.9)" : "rgba(239, 68, 68, 0.8)";
    if (w >= 4) {
      const midCoordX = w % 2 === 0 ? w / 2 : Math.floor(w / 2) + 0.5;
      tCtx.strokeStyle = centerTickColor;
      tCtx.lineWidth = 1.5;
      for (let tx = 0; tx < tilesX; tx++) {
        const pos = Math.floor((tx * w + midCoordX) * cellPx) + 0.5;
        tCtx.beginPath();
        tCtx.moveTo(pos, thickness);
        tCtx.lineTo(pos, thickness - 13);
        tCtx.stroke();
      }
    }
    if (h >= 4) {
      const midCoordY = h % 2 === 0 ? h / 2 : Math.floor(h / 2) + 0.5;
      lCtx.strokeStyle = centerTickColor;
      lCtx.lineWidth = 1.5;
      for (let ty = 0; ty < tilesY; ty++) {
        const pos = Math.floor((ty * h + midCoordY) * cellPx) + 0.5;
        lCtx.beginPath();
        lCtx.moveTo(thickness, pos);
        lCtx.lineTo(thickness - 13, pos);
        lCtx.stroke();
      }
    }
  }

  // Marcadores de guías arrastradas desde las reglas
  const guides = Array.isArray(state.rulerGuides) ? state.rulerGuides : [];
  const drag = state.activeGuideDrag?.valid ? state.activeGuideDrag : null;
  const allGuides = drag ? [...guides, drag] : guides;
  const isTouchLike = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)")?.matches || window.innerWidth <= 860);
  const halfW = isTouchLike ? 7 : 5.5;
  const triH = isTouchLike ? 11 : 9;
  for (const g of allGuides) {
    if (g.axis === "v") {
      const pos = Math.floor((centerTx * w + g.pos) * cellPx) + 0.5;
      tCtx.fillStyle = "#10b981";
      tCtx.beginPath();
      tCtx.moveTo(pos - halfW, thickness - triH);
      tCtx.lineTo(pos + halfW, thickness - triH);
      tCtx.lineTo(pos, thickness);
      tCtx.closePath();
      tCtx.fill();
    } else {
      const pos = Math.floor((centerTy * h + g.pos) * cellPx) + 0.5;
      lCtx.fillStyle = "#10b981";
      lCtx.beginPath();
      lCtx.moveTo(thickness - triH, pos - halfW);
      lCtx.lineTo(thickness - triH, pos + halfW);
      lCtx.lineTo(thickness, pos);
      lCtx.closePath();
      lCtx.fill();
    }
  }

  // Marcadores de ejes de simetría (fuera del canvas, alto contraste sobre la regla, arrastrables directo)
  if (isSymmetryActive()) {
    const { axisX, axisY } = getSymmetryPivot(w, h);
    const { showX, showY, showDiagMain, showDiagAnti, showPivot } = getVisibleSymmetryAxesFlags(state);
    const hasDiagonal = showDiagMain || showDiagAnti;
    const dotColor = hasDiagonal
      ? (isLight ? "#7c3aed" : "#c084fc")
      : (isLight ? "#0284c7" : "#38bdf8");
    const strokeCol = isLight ? "#ffffff" : "#09090b";
    const radius = isTouchLike ? 5 : 4;
    const drawSymMarker = (rCtx, cx, cy, active) => {
      rCtx.save();
      rCtx.fillStyle = active ? "#fef08a" : dotColor;
      rCtx.strokeStyle = strokeCol;
      rCtx.lineWidth = 1.5;
      rCtx.beginPath();
      if (hasDiagonal) {
        const d = radius + 0.5;
        rCtx.moveTo(cx, cy - d);
        rCtx.lineTo(cx + d, cy);
        rCtx.lineTo(cx, cy + d);
        rCtx.lineTo(cx - d, cy);
        rCtx.closePath();
      } else {
        rCtx.arc(cx, cy, radius, 0, Math.PI * 2);
      }
      rCtx.fill();
      rCtx.stroke();
      rCtx.restore();
    };
    if (showX || showPivot) {
      const posX = Math.floor((centerTx * w + axisX) * cellPx) + 0.5;
      drawSymMarker(tCtx, posX, thickness - radius - 2, state.symmetryDragTarget === "x" || state.symmetryHoverTarget === "x");
    }
    if (showY || showPivot) {
      const posY = Math.floor((centerTy * h + axisY) * cellPx) + 0.5;
      drawSymMarker(lCtx, thickness - radius - 2, posY, state.symmetryDragTarget === "y" || state.symmetryHoverTarget === "y");
    }
  }
}
