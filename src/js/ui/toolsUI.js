/**
 * toolsUI.js: Estado visual de herramientas, grosor, modo línea/curva y opciones contextuales.
 */

import { state, getGridDims, notify, subscribe } from "../core/state.js";
import { renderAll } from "../canvas/canvas.js";
import { commitFreeTransform } from "../tools/freeTransform.js";
import { setStatus, refreshIcons } from "./status.js";
import { i18n } from "../i18n/I18nService.js";
import { getToolCursorCss } from "./cursors.js";
import {
  TILEMAP_PLACE_TOOLS,
  BRUSH_SIZE_TOOLS,
  LINE_STYLE_TOOLS,
  TOOL_BUTTON_IDS,
  computeMinBrushSize,
  computeMaxBrushSize,
  computeBrushSizeStep,
  clampBrushSize,
  normalizeLineMode,
  clampCurveControlPoints,
  normalizeNoiseBrushMode,
  normalizeLineStyle,
} from "../tools/toolStateCore.js";

let lastSyncedBrushBoundsSig = "";
let brushBoundsSubscribed = false;


let lastPencilTool = "pencil";
let lastShapeTool = "rect";
let lastSelectTool = "select";
let lastPolyTool = "polygon";
let lastFilterTool = "blur";

/**
 * Activa la última herramienta de pincel usada (Lápiz o Spray).
 */
export function selectActivePencilTool() {
  setTool(lastPencilTool);
}

/**
 * Activa la última herramienta geométrica usada (rectángulo, círculo o triángulo).
 */
export function selectActiveShapeTool() {
  setTool(lastShapeTool);
}

/**
 * Activa la última herramienta de selección geométrica usada (rectangular, circular o triangular).
 */
export function selectActiveSelectTool() {
  setTool(lastSelectTool);
}

/**
 * Activa la última herramienta poligonal usada (Polígono o Contorno).
 */
export function selectActivePolyTool() {
  setTool(lastPolyTool);
}

/**
 * Activa la última herramienta de filtro usada (Blur o Jumble).
 */
export function selectActiveFilterTool() {
  setTool(lastFilterTool);
}

/**
 * Devuelve el grosor mínimo (en px) permitido para la herramienta y patrón activos.
 * @returns {number}
 */
export function getMinBrushSize() {
  return computeMinBrushSize({
    currentTool: state.currentTool,
    activeCustomBrushId: state.activeCustomBrushId,
    activeBrushPattern: state.activeBrushPattern,
  });
}

/**
 * Actualiza el grosor reutilizable (en px) respetando el mínimo de la herramienta/patrón
 * y el techo adaptativo al lado corto del lienzo activo.
 * @param {number} size
 * @param {boolean} [announce=true]
 */
export function setBrushSize(size, announce = true) {
  const minSize = getMinBrushSize();
  const step = computeBrushSizeStep({
    currentTool: state.currentTool,
    activeCustomBrushId: state.activeCustomBrushId,
    activeBrushPattern: state.activeBrushPattern,
  });
  const { w: gridW, h: gridH } = getGridDims();
  const maxSize = computeMaxBrushSize({ gridW, gridH, minSize, step });
  const clamped = clampBrushSize(size, minSize, step, state.brushSize, maxSize);
  state.brushSize = clamped;
  lastSyncedBrushBoundsSig = `${gridW}x${gridH}|${minSize}|${step}`;

  const numInput = typeof document !== "undefined" ? document.getElementById("brushSizeNumber") : null;
  if (numInput) {
    numInput.min = String(minSize);
    numInput.max = String(maxSize);
    numInput.step = String(step);
    if (Number(numInput.value) !== clamped) {
      numInput.value = String(clamped);
    }
  }

  const slider = typeof document !== "undefined" ? document.getElementById("brushSizeInput") : null;
  if (slider) {
    slider.min = String(minSize);
    slider.max = String(maxSize);
    slider.step = String(step);
    if (Number(slider.value) !== clamped) {
      slider.value = String(clamped);
    }
  }

  if (announce) {
    setStatus({ key: "log.brush_size", params: { size: clamped } });
  }
  notify("polygon:refreshPreview");
  notify("curve:refreshPreview");
  if (state.showPixelCursor) renderAll();
}

function syncBrushSizeBoundsIfNeeded() {
  if (typeof document === "undefined") return;
  const minSize = getMinBrushSize();
  const step = computeBrushSizeStep({
    currentTool: state.currentTool,
    activeCustomBrushId: state.activeCustomBrushId,
    activeBrushPattern: state.activeBrushPattern,
  });
  const { w: gridW, h: gridH } = getGridDims();
  const sig = `${gridW}x${gridH}|${minSize}|${step}`;
  if (sig === lastSyncedBrushBoundsSig) return;
  setBrushSize(state.brushSize, false);
}

/** Cambia el modo de la herramienta de línea (straight o curve).
 * @param {string} mode */
export function setLineMode(mode) {
  const prev = state.lineMode || "straight";
  const next = normalizeLineMode(mode);
  if (prev === "curve" && next !== "curve") {
    notify("curve:commit");
  }
  state.lineMode = next;
  updateToolOptionsUI(state.currentTool);
  setStatus(
    state.lineMode === "curve"
      ? { key: "log.line_curve_vector" }
      : { key: "log.line_straight" },
  );
}

/** Define la cantidad de puntos de control Bézier (1 a 3).
 * @param {number} count */
export function setCurveControlPoints(count) {
  state.curveControlPoints = clampCurveControlPoints(count);
  updateToolOptionsUI(state.currentTool);
  setStatus({ key: "log.curve_pts", params: { pts: state.curveControlPoints } });
}

/** Define el modo del pincel de Ruido ("monochrome" | "rgb" | "grayscale").
 * @param {string} mode */
export function setNoiseBrushMode(mode) {
  state.noiseBrushMode = normalizeNoiseBrushMode(mode);
  updateToolOptionsUI(state.currentTool);
  setStatus({ key: `log.noise_mode_${state.noiseBrushMode}` });
}

/** Define el patrón de trazo para líneas.
 * @param {string} style */
export function setLineStyle(style) {
  state.lineStyle = normalizeLineStyle(style);
  updateToolOptionsUI(state.currentTool);
  const labels = {
    solid: "Sólida",
    dotted: "Punteada",
    dashed: "Discontinua",
    dashdot: "Punto y guión",
  };
  setStatus({ key: "log.line_style", params: { style: i18n.t(`log.line_style_${state.lineStyle}`) } });
  notify("polygon:refreshPreview");
  notify("curve:refreshPreview");
  if (state.showPixelCursor) renderAll();
}

/**
 * Muestra u oculta las opciones contextuales según la herramienta seleccionada.
 * @param {string} toolName
 */
export function updateToolOptionsUI(toolName = state.currentTool) {
  if (typeof document === "undefined") return;
  const box = document.getElementById("toolOptionsBox");
  const optLine = document.getElementById("optLineOptions");
  const optShapes = document.getElementById("optShapeSelector");
  const optSelectShapes = document.getElementById("optSelectShapeSelector");
  const optPoly = document.getElementById("optPolySelector");
  const optPolygonActions = document.getElementById("optPolygonActions");
  const optFilter = document.getElementById("optFilterSelector");
  const optNoiseBrush = document.getElementById("optNoiseBrushOptions");
  const optRadius = document.getElementById("optCircleRadius");
  const optFill = document.getElementById("optFillShapes");
  const optFillPolygons = document.getElementById("optFillPolygons");
  const optPP = document.getElementById("optPixelPerfect");
  const optBrushSize = document.getElementById("optBrushSize");
  const optCustomBrushes = document.getElementById("optCustomBrushes");
  const optMagic = document.getElementById("optMagicWand");
  const optSpray = document.getElementById("optSprayOptions");
  const optFT = document.getElementById("optFreeTransform");
  const optPencil = document.getElementById("optPencilSelector");

  const ftActive = Boolean(state.freeTransform);
  if (toolName !== "move" && state.floatingSelection) {
    state.floatingSelection = null;
  }
  if (optFT) {
    optFT.style.display = ftActive ? "flex" : "none";
    if (ftActive) {
      const mode = state.freeTransform.mode || "scale";
      document.getElementById("ftModeScale")?.classList.toggle("active", mode === "scale");
      document.getElementById("ftModePerspective")?.classList.toggle("active", mode === "perspective");
      document.getElementById("ftModeSymmetric")?.classList.toggle("active", mode === "symmetric");
    }
  }

  const isPencilGroup = toolName === "pencil" || toolName === "spray";
  const isShape = toolName === "rect" || toolName === "circle" || toolName === "triangle";
  const isSelectShape = toolName === "select" || toolName === "ellipseSelect" || toolName === "triangleSelect";
  const isPoly = toolName === "polygon" || toolName === "contour";
  const isFilter = toolName === "blur" || toolName === "jumble" || toolName === "noise";
  const activeLayer = state.layers?.[state.activeLayerIndex];
  const inTilemapPlaceMode =
    activeLayer?.type === "tilemap" &&
    state.tilemapMode === "tiles" &&
    TILEMAP_PLACE_TOOLS.has(toolName);
  const supportsBrushSize = BRUSH_SIZE_TOOLS.has(toolName);
  const showBrushSize = supportsBrushSize && !inTilemapPlaceMode;
  const showAny = ftActive || isShape || isSelectShape || isPoly || isFilter || showBrushSize || toolName === "magicSelect";

  if (box) box.style.display = showAny ? "flex" : "none";
  if (!ftActive) {
    const paintCanvas = document.getElementById("paintCanvas");
    if (paintCanvas) paintCanvas.style.cursor = getToolCursorCss(toolName);
  }
  if (optLine) {
    const showLineOpts = !inTilemapPlaceMode && LINE_STYLE_TOOLS.has(toolName);
    optLine.style.display = showLineOpts ? "flex" : "none";
    if (showLineOpts) {
      const mode = state.lineMode || "straight";
      const style = state.lineStyle || "solid";
      const modeRow = document.getElementById("optLineModeRow");
      if (modeRow) modeRow.style.display = toolName === "line" ? "flex" : "none";
      document.getElementById("lineModeStraight")?.classList.toggle("active", mode === "straight");
      document.getElementById("lineModeCurve")?.classList.toggle("active", mode === "curve");
      document.getElementById("lineStyleSolid")?.classList.toggle("active", style === "solid");
      document.getElementById("lineStyleDotted")?.classList.toggle("active", style === "dotted");
      document.getElementById("lineStyleDashed")?.classList.toggle("active", style === "dashed");
      document.getElementById("lineStyleDashdot")?.classList.toggle("active", style === "dashdot");
      const curveActionsRow = document.getElementById("optVectorCurveActions");
      if (curveActionsRow) curveActionsRow.style.display = toolName === "line" && mode === "curve" ? "flex" : "none";
      if (toolName === "line") {
        const lineBtn = document.getElementById("toolLine");
        if (lineBtn) {
          const iconName = mode === "curve" ? "spline" : "slash";
          lineBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
          refreshIcons(lineBtn);
        }
      }
    }
  }
  if (optPencil) optPencil.style.display = isPencilGroup ? "flex" : "none";
  if (optShapes) optShapes.style.display = isShape ? "flex" : "none";
  if (optSelectShapes) optSelectShapes.style.display = isSelectShape ? "flex" : "none";
  if (optPoly) optPoly.style.display = isPoly ? "flex" : "none";
  if (optPolygonActions) optPolygonActions.style.display = !inTilemapPlaceMode && toolName === "polygon" ? "flex" : "none";
  if (optFilter) optFilter.style.display = isFilter ? "flex" : "none";
  if (optNoiseBrush) {
    optNoiseBrush.style.display = toolName === "noise" ? "flex" : "none";
    const nMode = state.noiseBrushMode || "monochrome";
    document.getElementById("noiseModeMono")?.classList.toggle("active", nMode === "monochrome");
    document.getElementById("noiseModeRgb")?.classList.toggle("active", nMode === "rgb");
    document.getElementById("noiseModeLuma")?.classList.toggle("active", nMode === "grayscale");
  }
  if (optFill) {
    optFill.style.display = isShape ? "flex" : "none";
    const chkFill = document.getElementById("chkFillShapes");
    if (chkFill) chkFill.checked = Boolean(state.fillShapes);
  }
  if (optFillPolygons) {
    const isVectorCurve = toolName === "line" && (state.lineMode || "straight") === "curve";
    optFillPolygons.style.display = !inTilemapPlaceMode && (isPoly || isVectorCurve) ? "flex" : "none";
    const chkFillPoly = document.getElementById("chkFillPolygons");
    if (chkFillPoly) chkFillPoly.checked = state.fillPolygons !== false;
  }
  if (optRadius) {
    optRadius.style.display = !inTilemapPlaceMode && toolName === "circle" ? "flex" : "none";
    const radInput = document.getElementById("circleRadiusInput");
    if (radInput) radInput.value = String(Math.max(0, Math.min(64, Math.round(Number(state.circleRadius) || 0))));
  }
  if (optPP) {
    optPP.style.display = !inTilemapPlaceMode && toolName === "pencil" ? "flex" : "none";
    const chkPP = document.getElementById("chkPixelPerfect");
    if (chkPP) chkPP.checked = state.pixelPerfect !== false;
  }
  if (optBrushSize) optBrushSize.style.display = showBrushSize ? "flex" : "none";
  if (showBrushSize) {
    setBrushSize(state.brushSize, false);
  }
  if (optCustomBrushes) {
    optCustomBrushes.style.display =
      !inTilemapPlaceMode && (toolName === "pencil" || toolName === "line" || isShape || isPoly) ? "flex" : "none";
  }
  const shapeRow = document.getElementById("brushSolidShapeRow");
  if (shapeRow && (!showBrushSize || toolName === "spray")) {
    shapeRow.style.display = "none";
  }
  if (optMagic) {
    optMagic.style.display = toolName === "magicSelect" ? "flex" : "none";
    const tolInput = document.getElementById("magicToleranceInput");
    if (tolInput) tolInput.value = String(Math.max(0, Math.min(64, Math.round(Number(state.magicTolerance) || 0))));
    const chkContig = document.getElementById("chkMagicContiguous");
    if (chkContig) chkContig.checked = state.magicContiguous !== false;
  }
  if (optSpray) {
    optSpray.style.display = toolName === "spray" ? "flex" : "none";
    const sprayInput = document.getElementById("sprayDensityInput");
    if (sprayInput) {
      const pct = Math.round(Math.max(0.1, Math.min(1, Number(state.sprayDensity ?? 0.3))) * 100);
      sprayInput.value = String(pct);
    }
  }

  if (isPencilGroup) {
    lastPencilTool = toolName;
    const pencilBtn = document.getElementById("toolPencil");
    const iconName = toolName === "spray" ? "spray-can" : "pencil";
    if (pencilBtn) {
      pencilBtn.setAttribute("data-active-tool", toolName);
      pencilBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
      refreshIcons(pencilBtn);
    }
    document.getElementById("pencilBtnPencil")?.classList.toggle("active", toolName === "pencil");
    document.getElementById("pencilBtnSpray")?.classList.toggle("active", toolName === "spray");
  }
  if (isShape) {
    lastShapeTool = toolName;
    const shapeBtn = document.getElementById("toolShapes");
    const iconName = toolName === "circle" ? "circle" : toolName === "triangle" ? "triangle" : "square";
    if (shapeBtn) {
      shapeBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
      refreshIcons(shapeBtn);
    }
    ["shapeBtnRect", "shapeBtnCircle", "shapeBtnTriangle"].forEach((id) => {
      const b = document.getElementById(id);
      if (!b) return;
      const match =
        (id === "shapeBtnRect" && toolName === "rect") ||
        (id === "shapeBtnCircle" && toolName === "circle") ||
        (id === "shapeBtnTriangle" && toolName === "triangle");
      b.classList.toggle("active", match);
    });
  }
  if (isSelectShape) {
    lastSelectTool = toolName;
    const selBtn = document.getElementById("toolSelect");
    const iconName =
      toolName === "ellipseSelect" ? "circle-dashed" : toolName === "triangleSelect" ? "triangle" : "box-select";
    if (selBtn) {
      selBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
      refreshIcons(selBtn);
    }
    document.getElementById("selBtnRect")?.classList.toggle("active", toolName === "select");
    document.getElementById("selBtnEllipse")?.classList.toggle("active", toolName === "ellipseSelect");
    document.getElementById("selBtnTriangle")?.classList.toggle("active", toolName === "triangleSelect");
  }
  if (isPoly) {
    lastPolyTool = toolName;
    const polyBtn = document.getElementById("toolPolyGroup");
    const iconName = toolName === "contour" ? "pen-tool" : "pentagon";
    if (polyBtn) {
      polyBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
      refreshIcons(polyBtn);
    }
    document.getElementById("polyBtnPolygon")?.classList.toggle("active", toolName === "polygon");
    document.getElementById("polyBtnContour")?.classList.toggle("active", toolName === "contour");
  }
  if (isFilter) {
    lastFilterTool = toolName;
    const filterBtn = document.getElementById("toolFilterBrush");
    const iconName = toolName === "jumble" ? "shuffle" : toolName === "noise" ? "grip" : "droplet";
    if (filterBtn) {
      filterBtn.dataset.activeSubtool = toolName;
      filterBtn.innerHTML = `<i data-lucide="${iconName}" class="ui-icon"></i>`;
      refreshIcons(filterBtn);
    }
    document.getElementById("filterBtnBlur")?.classList.toggle("active", toolName === "blur");
    document.getElementById("filterBtnJumble")?.classList.toggle("active", toolName === "jumble");
    document.getElementById("filterBtnNoise")?.classList.toggle("active", toolName === "noise");
  }
  notify("tool:changed", toolName);
}

const MOBILE_TOOL_ICONS = {
  pencil: "pencil",
  eraser: "eraser",
  bucket: "paint-bucket",
  eyedropper: "pipette",
  pan: "hand",
  move: "move",
  line: "slash",
  rect: "square",
  circle: "circle",
  triangle: "triangle",
  polygon: "pentagon",
  contour: "pen-tool",
  select: "square-dashed",
  ellipseSelect: "circle",
  triangleSelect: "triangle",
  lasso: "lasso",
  magicSelect: "wand-sparkles",
  spray: "spray-can",
  shading: "sun-dim",
  blur: "droplet",
  jumble: "shuffle",
  noise: "grip",
  backgroundEraser: "sparkles",
};

let previousToolBeforeEyedropper = "pencil";
let previousToolBeforePan = "pencil";

const MOBILE_TOOL_LABEL_KEYS = {
  pencil: "tool.pencil",
  eraser: "tool.eraser",
  bucket: "tool.bucket",
  eyedropper: "tool.eyedropper",
  move: "tool.move",
  line: "tool.line",
  rect: "tool.shapes",
  circle: "tool.shapes",
  triangle: "tool.shapes",
  polygon: "tool.poly_short",
  contour: "tool.contour_short",
  select: "tool.select",
  ellipseSelect: "tool.ellipse_select",
  triangleSelect: "tool.triangle_select",
  lasso: "tool.lasso",
  magicSelect: "tool.magic_select",
  spray: "tool.spray",
  shading: "tool.shading",
  backgroundEraser: "tool.bg_eraser",
};

function setMobileBtnIcon(btn, iconName) {
  const iconEl = btn.querySelector("i, svg");
  if (!iconEl) return;
  const nextIcon = document.createElement("i");
  nextIcon.setAttribute("data-lucide", iconName);
  nextIcon.className = "ui-icon-sm";
  iconEl.replaceWith(nextIcon);
  refreshIcons(btn);
}

function syncMobilePanButton(toolName) {
  const panBtn = document.getElementById("btnMobilePan");
  if (!panBtn) return;
  const isPan = toolName === "pan";
  panBtn.classList.toggle("active", isPan);
  const labelEl = panBtn.querySelector("span");
  if (isPan) {
    const returnTool = previousToolBeforePan && previousToolBeforePan !== "pan" ? previousToolBeforePan : "pencil";
    setMobileBtnIcon(panBtn, MOBILE_TOOL_ICONS[returnTool] || "pencil");
    if (labelEl) {
      const fullLabel = i18n.t(MOBILE_TOOL_LABEL_KEYS[returnTool] || "tool.pencil");
      labelEl.textContent = fullLabel.split(/[\s(—/]/)[0] || i18n.t("mobile.pan");
    }
  } else {
    setMobileBtnIcon(panBtn, "hand");
    if (labelEl) {
      labelEl.textContent = i18n.t("mobile.pan");
    }
  }
}

function syncMobileToolButtonIcon(toolName) {
  syncMobilePanButton(toolName);
  const btn = document.getElementById("btnMobileTools");
  if (!btn) return;
  setMobileBtnIcon(btn, MOBILE_TOOL_ICONS[toolName] || "paintbrush");
}

/**
 * Alterna rápidamente entre la herramienta Mano (`pan`) y la herramienta previa desde el dock móvil.
 */
export function toggleMobilePanTool() {
  if (state.currentTool === "pan") {
    const nextTool = previousToolBeforePan && previousToolBeforePan !== "pan" ? previousToolBeforePan : "pencil";
    setTool(nextTool);
    return;
  }
  setTool("pan");
}

/**
 * Vuelve automáticamente a la herramienta previa luego de usar el Gotero en pantallas táctiles.
 */
export function restorePreviousToolAfterEyedropper() {
  const nextTool = previousToolBeforeEyedropper && previousToolBeforeEyedropper !== "eyedropper"
    ? previousToolBeforeEyedropper
    : "pencil";
  setTool(nextTool);
}

/**
 * Cambia la herramienta activa, actualiza botones, opciones contextuales y estado.
 * @param {string} toolName
 */
export function setTool(toolName) {
  if (state.currentTool === "polygon" && toolName !== "polygon") {
    notify("tool:cancelPending");
  }
  if (state.currentTool === "line" && toolName !== "line") {
    notify("curve:commit");
  }
  if (toolName === "eyedropper" && state.currentTool && state.currentTool !== "eyedropper") {
    previousToolBeforeEyedropper = state.currentTool;
  }
  if (toolName === "pan" && state.currentTool && state.currentTool !== "pan") {
    previousToolBeforePan = state.currentTool;
  }
  if (state.freeTransform) {
    commitFreeTransform();
  }
  if (toolName !== "move") {
    state.floatingSelection = null;
  }
  state.currentTool = toolName;
  if (typeof document !== "undefined") {
    document
      .querySelectorAll("#tools .tool-btn")
      .forEach((b) => b.classList.remove("active"));

    const targetId = TOOL_BUTTON_IDS[toolName];
    if (targetId) {
      document.getElementById(targetId)?.classList.add("active");
    }
    updateToolOptionsUI(toolName);
    syncMobileToolButtonIcon(toolName);
  }
  setStatus({ key: "log.tool_selected", params: { toolKey: toolName, tool: toolName } });
}

let toolOptionsBound = false;

/**
 * Conecta los controles de opciones contextuales de herramientas con `state`.
 */
export function initToolOptionsControls() {
  if (toolOptionsBound) return;
  toolOptionsBound = true;

  const chkFill = document.getElementById("chkFillShapes");
  if (chkFill) {
    chkFill.checked = Boolean(state.fillShapes);
    chkFill.addEventListener("change", (e) => {
      state.fillShapes = Boolean(e.target.checked);
      setStatus({ key: state.fillShapes ? "log.fill_on" : "log.fill_off" });
    });
  }

  const chkFillPoly = document.getElementById("chkFillPolygons");
  if (chkFillPoly) {
    chkFillPoly.checked = state.fillPolygons !== false;
    chkFillPoly.addEventListener("change", (e) => {
      state.fillPolygons = Boolean(e.target.checked);
      notify("polygon:refreshPreview");
      setStatus({ key: state.fillPolygons ? "log.fill_poly_on" : "log.fill_poly_off" });
    });
  }

  const radInput = document.getElementById("circleRadiusInput");
  if (radInput) {
    radInput.value = String(Math.max(0, Math.min(64, Math.round(Number(state.circleRadius) || 0))));
    const updateRadius = () => {
      if (radInput.value === "") return;
      const val = Math.max(0, Math.min(64, Math.round(Number(radInput.value) || 0)));
      state.circleRadius = val;
      radInput.value = String(val);
    };
    radInput.addEventListener("input", updateRadius);
    radInput.addEventListener("change", () => {
      updateRadius();
      setStatus(state.circleRadius > 0 ? { key: "log.circle_fixed", params: { r: state.circleRadius } } : { key: "log.circle_free" });
    });
  }

  const chkPP = document.getElementById("chkPixelPerfect");
  if (chkPP) {
    chkPP.checked = state.pixelPerfect !== false;
    chkPP.addEventListener("change", (e) => {
      state.pixelPerfect = Boolean(e.target.checked);
      setStatus({ key: state.pixelPerfect ? "log.pp_on" : "log.pp_off" });
    });
  }

  const sprayInput = document.getElementById("sprayDensityInput");
  if (sprayInput) {
    const syncSpray = (announce = false) => {
      if (sprayInput.value === "") return;
      const pct = Math.max(10, Math.min(100, Math.round(Number(sprayInput.value) || 30)));
      state.sprayDensity = pct / 100;
      sprayInput.value = String(pct);
      if (announce) setStatus({ key: "log.spray_density", params: { pct } });
      if (state.showPixelCursor) renderAll();
    };
    sprayInput.value = String(Math.round(Math.max(0.1, Math.min(1, Number(state.sprayDensity ?? 0.3))) * 100));
    sprayInput.addEventListener("input", () => syncSpray(false));
    sprayInput.addEventListener("change", () => syncSpray(true));
  }

  const tolInput = document.getElementById("magicToleranceInput");
  if (tolInput) {
    const syncTol = (announce = false) => {
      if (tolInput.value === "") return;
      const val = Math.max(0, Math.min(64, Math.round(Number(tolInput.value) || 0)));
      state.magicTolerance = val;
      tolInput.value = String(val);
      if (announce) setStatus({ key: "log.magic_tol", params: { val } });
    };
    tolInput.value = String(Math.max(0, Math.min(64, Math.round(Number(state.magicTolerance) || 0))));
    tolInput.addEventListener("input", () => syncTol(false));
    tolInput.addEventListener("change", () => syncTol(true));
  }

  const chkContig = document.getElementById("chkMagicContiguous");
  if (chkContig) {
    chkContig.checked = state.magicContiguous !== false;
    chkContig.addEventListener("change", (e) => {
      state.magicContiguous = Boolean(e.target.checked);
      setStatus({ key: state.magicContiguous ? "log.magic_contig" : "log.magic_global" });
    });
  }

  if (!brushBoundsSubscribed) {
    brushBoundsSubscribed = true;
    subscribe("doc:changed", syncBrushSizeBoundsIfNeeded);
    subscribe("history", syncBrushSizeBoundsIfNeeded);
    subscribe("canvas:rendered", syncBrushSizeBoundsIfNeeded);
  }
  syncBrushSizeBoundsIfNeeded();
}

/**
 * Muestra u oculta el panel lateral izquierdo.
 */
