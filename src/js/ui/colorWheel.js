/**
 * colorWheel.js: Rueda de Color HSV interactiva con generador de armonías cromáticas
 * (Complementario, Análogo, Tríada, Complementario Dividido y Tétrada).
 */

import { setStatus } from "./status.js";
import { syncRgbaPickerPreview } from "./rgbaPopover.js";
import {
  hsvToRgb,
  rgbToHsv,
  rgbToHex,
  hexToRgba,
  getHarmonyAngles,
  getWheelGeometry as getGeometry,
  hitTestColorWheel,
  computeWheelPickFromPoint,
} from "./colorWheelCore.js";

let wheelCanvas = null;
let currentH = 350; // 0..360
let currentS = 0.85; // 0..1
let currentV = 1.0; // 0..1
let currentAlpha = 255; // 0..255
let dragZone = null; // "ring" | "box" | null
let onColorPicked = null;

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderColorWheel() {
  if (!wheelCanvas) return;
  const ctx = wheelCanvas.getContext("2d");
  const size = wheelCanvas.width;
  const { cx, cy, outerR, innerR, boxHalf } = getGeometry(size);

  ctx.clearRect(0, 0, size, size);

  // 1. Anillo fino de matiz (Hue) con borde sutil
  const midR = (outerR + innerR) / 2;
  const ringW = outerR - innerR;
  for (let deg = 0; deg < 360; deg += 1) {
    const a0 = ((deg - 0.6) * Math.PI) / 180;
    const a1 = ((deg + 1.2) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(cx, cy, midR, a0, a1);
    ctx.strokeStyle = `hsl(${deg}, 88%, 54%)`;
    ctx.lineWidth = ringW;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // 2. Cuadrado interior Saturación (X) / Valor (Y) con esquinas redondeadas
  const bx = cx - boxHalf;
  const by = cy - boxHalf;
  const bw = boxHalf * 2;

  ctx.save();
  drawRoundedRectPath(ctx, bx, by, bw, bw, 5);
  ctx.clip();

  const alphaNorm = Math.max(0, Math.min(1, currentAlpha / 255));
  if (alphaNorm < 1) {
    const chk = 6;
    for (let cy0 = by; cy0 < by + bw; cy0 += chk) {
      for (let cx0 = bx; cx0 < bx + bw; cx0 += chk) {
        const even = ((Math.floor((cx0 - bx) / chk) + Math.floor((cy0 - by) / chk)) & 1) === 0;
        ctx.fillStyle = even ? "#d4d4d8" : "#71717a";
        ctx.fillRect(cx0, cy0, chk, chk);
      }
    }
    ctx.globalAlpha = alphaNorm;
  }

  const [hr, hg, hb] = hsvToRgb(currentH, 1, 1);
  ctx.fillStyle = rgbToHex(hr, hg, hb);
  ctx.fillRect(bx, by, bw, bw);

  const whiteGrad = ctx.createLinearGradient(bx, by, bx + bw, by);
  whiteGrad.addColorStop(0, "rgba(255,255,255,1)");
  whiteGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(bx, by, bw, bw);

  const blackGrad = ctx.createLinearGradient(bx, by, bx, by + bw);
  blackGrad.addColorStop(0, "rgba(0,0,0,0)");
  blackGrad.addColorStop(1, "rgba(0,0,0,1)");
  ctx.fillStyle = blackGrad;
  ctx.fillRect(bx, by, bw, bw);
  ctx.restore();

  drawRoundedRectPath(ctx, bx, by, bw, bw, 5);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 3. Marcadores minimalistas de armonía en el anillo
  const mode = document.getElementById("colorHarmonySelect")?.value || "triad";
  const angles = getHarmonyAngles(currentH, mode);

  angles.forEach((ang, idx) => {
    const rad = (ang * Math.PI) / 180;
    const mx = cx + Math.cos(rad) * midR;
    const my = cy + Math.sin(rad) * midR;
    ctx.beginPath();
    ctx.arc(mx, my, idx === 0 ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${ang}, 90%, 54%)`;
    ctx.fill();
    ctx.lineWidth = idx === 0 ? 2 : 1.25;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  });

  // 4. Cursor dentro del cuadrado SV
  const sx = bx + currentS * bw;
  const sy = by + (1 - currentV) * bw;
  ctx.beginPath();
  ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = currentV > 0.55 && currentS < 0.35 ? "#18181b" : "#ffffff";
  ctx.stroke();
}

/** Renderiza las muestras de armonía cromática derivadas del matiz actual. */
export function renderHarmonySwatches() {
  const container = document.getElementById("harmonySwatches");
  if (!container) return;
  const mode = document.getElementById("colorHarmonySelect")?.value || "triad";
  const angles = getHarmonyAngles(currentH, mode);
  container.innerHTML = "";

  const alphaNorm = Math.max(0, Math.min(1, currentAlpha / 255));
  for (const ang of angles) {
    const [r, g, b] = hsvToRgb(ang, currentS, currentV);
    const rgbaHex = rgbToHex(r, g, b, currentAlpha);
    const cssRgba = `rgba(${r}, ${g}, ${b}, ${alphaNorm.toFixed(2)})`;
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "harmony-swatch";
    sw.style.backgroundColor = cssRgba;
    sw.title = `${cssRgba} · ${rgbaHex} (Clic Izq: Color 1° · Clic Der: Color 2°)`;
    sw.addEventListener("click", () => {
      if (onColorPicked) onColorPicked(rgbaHex, false);
      setStatus({ key: "log.harmony_1", params: { color: cssRgba } });
    });
    sw.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (onColorPicked) onColorPicked(rgbaHex, true);
      setStatus({ key: "log.harmony_2", params: { color: cssRgba } });
    });
    container.appendChild(sw);
  }
}

/** Sincroniza la rueda HSV y sus armonías a partir de un color hexadecimal.
 * @param {string} hex */
export function syncWheelFromHex(hex) {
  const rgba = hexToRgba(hex);
  if (!rgba) return;
  const [h, s, v] = rgbToHsv(rgba[0], rgba[1], rgba[2]);
  currentH = h;
  currentS = s;
  currentV = v;
  currentAlpha = rgba[3];
  renderColorWheel();
  renderHarmonySwatches();
}

function handlePointer(e) {
  if (!wheelCanvas) return;
  const rect = wheelCanvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * wheelCanvas.width;
  const y = ((e.clientY - rect.top) / rect.height) * wheelCanvas.height;

  if (!dragZone) {
    dragZone = hitTestColorWheel(x, y, wheelCanvas.width);
    if (!dragZone) return;
  }

  const picked = computeWheelPickFromPoint({
    x,
    y,
    size: wheelCanvas.width,
    zone: dragZone,
    currentH,
    currentS,
    currentV,
  });
  currentH = picked.h;
  currentS = picked.s;
  currentV = picked.v;

  const alphaEl = document.getElementById("colorAlphaInput");
  if (alphaEl) {
    currentAlpha = Math.max(0, Math.min(255, Math.round(Number(alphaEl.value))));
  }
  const [r, g, b] = hsvToRgb(currentH, currentS, currentV);
  const rgbaHex = rgbToHex(r, g, b, currentAlpha);
  const pickerEl = document.getElementById("customColorPicker");
  if (pickerEl) pickerEl.value = rgbToHex(r, g, b).toLowerCase();
  const hexInputEl = document.getElementById("hexColorInput");
  if (hexInputEl && document.activeElement !== hexInputEl) hexInputEl.value = rgbaHex;
  syncRgbaPickerPreview(rgbaHex);
  renderColorWheel();
  renderHarmonySwatches();
  if (onColorPicked) onColorPicked(rgbaHex, false);
}

/** Inicializa los listeners de la rueda cromática HSV.
 * @param {{onSelectColor: Function}} options */
export function initColorWheel({ onSelectColor }) {
  onColorPicked = onSelectColor;
  wheelCanvas = document.getElementById("colorWheelCanvas");
  if (!wheelCanvas) return;

  wheelCanvas.style.touchAction = "none";
  wheelCanvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch" || e.pointerType === "pen") e.preventDefault();
    dragZone = null;
    handlePointer(e);
  });
  window.addEventListener("pointermove", (e) => {
    if (!dragZone) return;
    handlePointer(e);
  });
  window.addEventListener("pointerup", () => {
    dragZone = null;
  });
  window.addEventListener("pointercancel", () => {
    dragZone = null;
  });

  const harmonySelect = document.getElementById("colorHarmonySelect");
  harmonySelect?.addEventListener("change", () => {
    renderColorWheel();
    renderHarmonySwatches();
  });

  renderColorWheel();
  renderHarmonySwatches();
}

/** Muestra u oculta el panel colapsable de la rueda cromática HSV. */
export function toggleColorWheelPanel() {
  const panel = document.getElementById("colorWheelCollapse");
  const btn = document.getElementById("btnToggleColorWheel");
  if (!panel) return;
  const open = panel.style.display === "none";
  panel.style.display = open ? "flex" : "none";
  btn?.classList.toggle("active", open);
  if (open) {
    renderColorWheel();
    renderHarmonySwatches();
  }
}
