/**
 * keyboardShortcuts.js: Undo/Redo, zonas de foco y atajos de teclado globales del editor.
 */

import { state, pushLayerState, undo, redo } from "./core/state.js";
import { renderAll, zoomAtLastPointer, fitZoomToViewport } from "./canvas/canvas.js";
import { startFreeTransform, commitFreeTransform, cancelFreeTransform } from "./tools/freeTransform.js";
import {
  addNewLayer,
  duplicateActiveLayer,
  deleteActiveLayer,
  copyLayerToClipboard,
  cutLayerToClipboard,
  pasteClipboardAsLayer,
  isActiveLayerLocked,
  renameActiveLayerInline,
} from "./workspace/layers.js";
import {
  addFrame,
  selectFrame,
  moveActiveFrame,
  copyActiveFrameToClipboard,
  pasteClipboardAsFrame,
  togglePlayAnimation,
  stopAnimation,
  deleteActiveFrame,
} from "./workspace/frames.js";
import { renameActiveTagInline } from "./workspace/timelineMatrix.js";
import { toggleTilesetPanel, reconcileActiveTilemapLayer } from "./workspace/tilemap.js";
import { clearSelection, selectAll } from "./tools/tools.js";
import { TOOL_STRATEGIES } from "./tools/toolStrategies.js";
import { copySelection, cutSelection, pasteClipboard, nudgeSprite } from "./tools/transforms.js";
import {
  setStatus,
  getRegisteredAction,
  setTool,
  setBrushSize,
  toggleMirrorH,
  toggleMirrorV,
  toggleGrid,
  togglePixelCursor,
  toggleWin98Theme,
} from "./ui/index.js";
import { syncCanvasColorsToPalette } from "./workspace/paletteManager.js";
import { saveProjectFile, saveProjectFileAs, openProjectWithPicker } from "./core/projectIO.js";
import { openImportModal } from "./workspace/importOptionsController.js";
import {
  CLOSE_MODAL_IDS,
  advanceWin98Sequence,
  resolveShortcutAction,
} from "./core/shortcutResolverCore.js";
import { isEditableKeyboardTarget } from "./canvas/inputStateCore.js";

export {
  CLOSE_MODAL_IDS,
  SINGLE_KEY_TOOL_MAP,
  ZOOM_KEY_PRESETS,
  WIN98_CODE_SEQUENCE,
  advanceWin98Sequence,
  resolveShortcutAction,
} from "./core/shortcutResolverCore.js";

let activeFocusZone = "canvas";

/** Devuelve la zona de foco activa ("canvas" | "layers" | "frames"). */
export function getActiveFocusZone() {
  return activeFocusZone;
}

/** Ejecuta deshacer sobre el historial de estados y actualiza el mensaje de estado. */
export function performUndo() {
  if (state.freeTransform) { cancelFreeTransform(); return; }
  if (TOOL_STRATEGIES.line?.isBending?.()) {
    if (TOOL_STRATEGIES.line.undoCurveStep) TOOL_STRATEGIES.line.undoCurveStep();
    else TOOL_STRATEGIES.line.cancelBend();
    return;
  }
  if (TOOL_STRATEGIES.polygon?.hasPendingSession?.()) { TOOL_STRATEGIES.polygon.cancelPolygon(); return; }
  if (undo()) {
    syncCanvasColorsToPalette();
    setStatus({ key: "log.undo_applied" }, false, "pixel");
  }
}

/** Ejecuta rehacer sobre el historial de estados y actualiza el mensaje de estado. */
export function performRedo() {
  if (state.freeTransform) { cancelFreeTransform(); return; }
  if (redo()) {
    syncCanvasColorsToPalette();
    setStatus({ key: "log.redo_applied" }, false, "pixel");
  }
}

function setFocusZone(zone) {
  activeFocusZone = zone;
  document.getElementById("layers-list")?.classList.toggle("layers-focused", zone === "layers");
  document.getElementById("frames-list")?.classList.toggle("frames-focused", zone === "frames");
}

function findOpenModalId() {
  for (const id of CLOSE_MODAL_IDS) {
    if (document.getElementById(id)?.classList.contains("open")) return id;
  }
  return null;
}

function handleDeleteContext() {
  if (activeFocusZone === "frames") { deleteActiveFrame(); return; }
  if (activeFocusZone === "layers") { deleteActiveLayer(); return; }
  if (isActiveLayerLocked()) { setStatus({ key: "log.layer_locked" }, true); return; }
  if (state.selection) {
    pushLayerState();
    if (clearSelection()) { reconcileActiveTilemapLayer(); renderAll(); setStatus({ key: "log.sel_cleared" }, false, "pixel"); }
  } else if (state.layers.length > 1) {
    deleteActiveLayer();
  } else {
    pushLayerState();
    for (let y = 0; y < state.grid.length; y++) state.grid[y].fill(0);
    reconcileActiveTilemapLayer();
    state.isDirtySinceImport = true;
    renderAll();
    setStatus({ key: "log.base_layer_cleared" }, false, "pixel");
  }
}

function dispatchShortcutAction(resolved, e) {
  if (!resolved) return;
  if (resolved.preventDefault) e.preventDefault();
  if (resolved.stopPropagation) e.stopPropagation();

  switch (resolved.action) {
    case "noop": break;
    case "renameInline":
      if (!(activeFocusZone === "frames" && renameActiveTagInline())) renameActiveLayerInline();
      break;
    case "openHelpModal": document.getElementById("helpModal")?.classList.add("open"); break;
    case "closeModal": document.getElementById(resolved.arg)?.classList.remove("open"); break;
    case "commitLineBend":
      if (TOOL_STRATEGIES.line.commitBend()) {
        if (state.layers?.[state.activeLayerIndex]?.type === "tilemap") reconcileActiveTilemapLayer();
        syncCanvasColorsToPalette();
      }
      break;
    case "cancelLineBend": TOOL_STRATEGIES.line.cancelBend(); break;
    case "deleteVectorCurveNode": TOOL_STRATEGIES.line.deleteSelectedCurveNode?.(); break;
    case "commitPolygon":
      if (TOOL_STRATEGIES.polygon.commitPolygon()) {
        if (state.layers?.[state.activeLayerIndex]?.type === "tilemap") reconcileActiveTilemapLayer();
        syncCanvasColorsToPalette();
      }
      break;
    case "cancelPolygon": TOOL_STRATEGIES.polygon.cancelPolygon(); break;
    case "undoPolygonVertex": TOOL_STRATEGIES.polygon.undoLastVertex(); break;
    case "commitFreeTransform": commitFreeTransform(); break;
    case "cancelFreeTransform": cancelFreeTransform(); break;
    case "cancelSelection":
      state.selection = null;
      state.floatingSelection = null;
      renderAll();
      setStatus({ key: "log.sel_cancelled" });
      break;
    case "deleteContext": handleDeleteContext(); break;
    case "saveProjectAs": saveProjectFileAs(); break;
    case "saveProject": saveProjectFile(); break;
    case "toggleTilesetPanel": toggleTilesetPanel(); break;
    case "startFreeTransform": startFreeTransform(); break;
    case "openProject": openProjectWithPicker(); break;
    case "undo": performUndo(); break;
    case "redo": performRedo(); break;
    case "altNew":
      if (activeFocusZone === "layers") addNewLayer();
      else if (activeFocusZone === "frames") addFrame({ duplicate: false });
      else getRegisteredAction("openNewDocModal")?.() ?? document.getElementById("newDocModal")?.classList.add("open");
      break;
    case "duplicateLayer": duplicateActiveLayer(); break;
    case "duplicateFrame": addFrame({ duplicate: true }); break;
    case "selectAll": selectAll(); renderAll(); setStatus({ key: "log.sel_all" }); break;
    case "copy":
      if (activeFocusZone === "layers") copyLayerToClipboard();
      else if (activeFocusZone === "frames") copyActiveFrameToClipboard();
      else { const { w, h } = copySelection(); setStatus({ key: "log.copied", params: { w, h } }, false, "pixel"); }
      break;
    case "cut":
      if (activeFocusZone === "layers") cutLayerToClipboard();
      else { const { w, h } = cutSelection(); setStatus({ key: "log.cut", params: { w, h } }, false, "pixel"); }
      break;
    case "paste":
      if (activeFocusZone === "layers") pasteClipboardAsLayer();
      else if (activeFocusZone === "frames") pasteClipboardAsFrame();
      break;
    case "togglePlayAnimation": togglePlayAnimation(); break;
    case "zoomPreset": zoomAtLastPointer(resolved.arg); break;
    case "fitZoom": fitZoomToViewport(); break;
    case "arrowHorizontal":
      if (activeFocusZone === "frames") {
        if (e.shiftKey || e.ctrlKey) moveActiveFrame(resolved.arg);
        else { stopAnimation(); selectFrame(Math.max(0, Math.min(state.frames.length - 1, state.activeFrameIndex + resolved.arg))); }
      } else nudgeSprite(resolved.arg, 0);
      break;
    case "nudge": nudgeSprite(resolved.arg[0], resolved.arg[1]); break;
    case "setTool": setTool(resolved.arg); break;
    case "toggleMirrorH": toggleMirrorH(); break;
    case "toggleMirrorV": toggleMirrorV(); break;
    case "toggleGrid": toggleGrid(); break;
    case "togglePixelCursor": togglePixelCursor(); break;
    case "brushSizeDelta": setBrushSize((state.brushSize || 1) + resolved.arg); break;
  }
}

let win98SeqState = { index: 0, lastKeyAt: 0 };

function handleWin98CodeKey(e) {
  const next = advanceWin98Sequence(win98SeqState, {
    key: e.key,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    now: Date.now(),
  });
  win98SeqState = { index: next.index, lastKeyAt: next.lastKeyAt };
  if (next.matched) {
    e.preventDefault();
    toggleWin98Theme();
    return true;
  }
  return false;
}

/** Registra atajos de teclado globales del editor. */
export function setupKeyboardShortcuts() {
  document.addEventListener("mousedown", (e) => {
    if (e.target.closest("#layers-list, #layersSection")) setFocusZone("layers");
    else if (e.target.closest("#frames-list, #timelineMatrixWrap, #timelineTagsRow")) setFocusZone("frames");
    else setFocusZone("canvas");
  }, { capture: true });

  window.addEventListener("keydown", (e) => {
    if (isEditableKeyboardTarget(e.target?.tagName, Boolean(e.target?.isContentEditable))) return;
    if (handleWin98CodeKey(e)) return;
    if (!document.getElementById("launcherOverlay")?.classList.contains("hidden")) return;

    const resolved = resolveShortcutAction({
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      focusZone: activeFocusZone,
      rgbaPopoverOpen: Boolean(document.getElementById("rgbaPickerPopover")?.classList.contains("open")),
      openModalId: findOpenModalId(),
      isLineBending: Boolean(TOOL_STRATEGIES.line?.isBending?.()),
      hasPendingPolygon: Boolean(TOOL_STRATEGIES.polygon?.hasPendingSession?.()),
      hasFreeTransform: Boolean(state.freeTransform),
      hasSelection: Boolean(state.selection),
    });
    dispatchShortcutAction(resolved, e);
  }, { capture: true });

  window.addEventListener("paste", (e) => {
    const target = e.target;
    if (isEditableKeyboardTarget(target?.tagName, Boolean(target?.isContentEditable))) return;
    if (!document.getElementById("launcherOverlay")?.classList.contains("hidden")) return;

    const items = Array.from(e.clipboardData?.items || []);
    const imageItem = items.find((item) => item.kind === "file" && item.type.startsWith("image/"));
    if (imageItem) {
      const file = imageItem.getAsFile();
      if (file) {
        e.preventDefault();
        openImportModal(file);
        return;
      }
    }

    if (activeFocusZone === "canvas" && pasteClipboard()) {
      e.preventDefault();
      setStatus({ key: "log.pasted_cursor" }, false, "pixel");
    }
  });
}
