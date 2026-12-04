# Changelog

All notable changes to **Spritium** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (pre-release beta tags).

> **Note on early history:** Public git history in this repository begins at `v0.9.0-beta.1` (`2026-11-21`), when Spritium was restructured into a zero-build, 100% client-side application. Earlier pre-beta milestones (the original Python backend architecture) are summarized in the [Pre-Beta Legacy](#pre-beta-legacy) section without fabricated dates.

---

## [0.9.0-beta.8] - 2026-12-04

### Added
- **Editable Multi-Node Bézier Vector Curve (`vectorCurveCore.js`, `toolStrategies.js`):** interactive cubic Bézier curve tool with draggable anchor/control handles, `Enter` confirmation, and clean `Ctrl+Z` undo.
- **Dockable Hue Shift Panel (`hueShiftCore.js`, `RightSidebarView.js`):** floating/dockable Hue Shift module with bidirectionally synced `DARK`/`LIGHT` range sliders and numeric inputs, lock toggle, and reset.
- **Visual Palette Picker & Perceptual OKLCH Sort/Resize (`palettePickerCore.js`, `paletteSortCore.js`):** searchable visual preset dropdown portaled to `body` (centered on mobile), perceptual OKLCH palette sorting (neutral hue = `0`), and palette resizing.
- **Solid Brush Tips (`square`, `circle`, `line`, `lineV`), Anchored Patterns & `Ctrl+Wheel` Size:** added vertical line tip (`lineV`), phase-anchored dithering patterns with live footprints, `Ctrl+Wheel` brush sizing, and automatic hiding of the brush-tip selector on non-brush tools.
- **Pixel-Art Aspect Resolution Presets & Integer Scaling Diagnostics (`resolutionPresetsCore.js`):** custom resolution presets with dimension swap, integer-scaling diagnostics, and exact export scales.
- **Floating/Resizable Preferences & Ruler Symmetry Handles:** Preferences modal is now floating, resizable, and viewport-clamped with a dedicated Symmetry tab; symmetry axes can be dragged directly from the rulers.

### Performance
- **Incremental Sandwich Layer Compositor (`layerCompositorCore.js`, `dirtyRectCore.js`, `canvas.js`):** caches below-active and above-active layer stacks by signature and composites only merged dirty sub-rects, eliminating lag when painting on lower layers beneath `multiply`, `overlay`, or `screen` blend layers, plus `64ms` `renderPreview()` throttling during active strokes.
- **Incremental 2× Mipmap Downscale Pyramid (`downscaleMipmapCore.js`, `canvas.js`, `canvas.css`):** fixes Nyquist downscale aliasing and disappearing quadrants on `1×1` dithering patterns at `< 100%` zoom (`75%`, `50%`) via incremental 2× mipmaps and `.canvas-downscale`, while preserving strict `image-rendering: pixelated` at `>= 100%` and `#paintCanvas`/`#overlayCanvas` sync (`B1`).
- **Unified `O(perimeter)` Engine for `256px` / `oct45` / Dithering / Shapes / Custom Brushes (`brushPathEngineCore.js`, `customBrushStampCore.js`, `shapes.js`, `tools.js`):** 9-direction frontier deltas, generational `Uint32Array` deduplication, contiguous circle/ellipse octant buckets, OKLab LUT shading, fast-paths for non-tiled/unselected canvases, `O(1)` `CanvasPattern`/`Path2D` hover previews, `boundsHint` history delta compaction, and `rAF` pointer coalescing.

### Changed & Fixed
- **Unified `768px` Mobile Breakpoint & Touch Decoupling (`viewport.js`):** separated touch-mode detection from viewport width so non-touch notebooks (`900×700`, `769×700`) keep desktop sidebars while mobile viewports (`375×667`) stay overflow-free; updated Win98 Easter Egg trigger to 8 clicks.
- **Tool, Canvas & Core Fixes:** preserved rectangular dimensions in `quantizeGrid`, clamped negative `tileCount` in `tilemapExportCore`, fixed open-polygon `Ctrl+Z` cancellation, contour solid-only mode with adaptive brush max, `1024×1024` resize preview clipping, zoom/overlay sync edge cases, and `Alt`-line symmetry/axis clamp guards.

---

## [0.9.0-beta.7] - 2026-11-29

### Added
- **Fixed `N×M` Base Grid & Adjustable Checkerboard Contrast** (`GridAndGuidesRenderer.js`, `themeCore.js`, `PreferencesModal.js`): adaptive vs. fixed `N×M` base grid step (`1–128`), configurable checkerboard contrast (`4–64`), customizable center guides (`color`, `autoColor`, `thickness`, `opacity`, `oddHalfLine`), and a unified reset button in Preferences.
- **Live Edge-Distance Guides (`Ctrl`) & `Alt` 1:1 Edge Canvas Resize** (`distanceMeasureOverlay.js`, `canvasResizeDrag.js`): hold `Ctrl` in move/selection tools to measure X/Y pixel distances to canvas edges; drag right, bottom, or corner canvas edges while holding `Alt` (`Shift` for `×8` snapping) to resize 1:1 without stretching pixels.
- **Configurable Ruler Step & Label Collision Guard** (`rulers.js`, `rulersCore.js`): auto or fixed ruler step (`1–64`) with automatic tick/label spacing guard to prevent overlapping numbers.

### Changed
- **Rebalanced Shortcuts Modal (`HelpModal.js`, `es.js`, `en.js`):** reorganized into 6 symmetric sections (`Drawing Tools`, `Selection & Transform`, `View, Zoom & Rulers`, `File, Edit & History`, `Mouse & Layers`, `Frames & Matrix`) with localized entries for all recent controls.
- **Functional Core / Imperative Shell Architecture (`*Core.js` + `EventBus`):** extracted 15 pure DOM-free `*Core.js` modules across UI, Canvas, Core, Tools, and Workspace, decoupled status notifications via `"status:show"` on `EventBus`, and expanded unit test coverage to `66` files / `272` tests with automated purity checks in `smoke-test.mjs`.

### Fixed
- **Type Narrowing on `state.lineStyle` (`stateStore.js`, `toolsUI.js`):** resolved `@ts-check` union type widening for `"solid" | "dotted" | "dashed" | "dashdot"`.

---

## [0.9.0-beta.6] - 2026-11-26

### Added
- **CS-Style Reticle Share Code (`SPR-XXXX-XXXX-XXXX`)** in Preferences (`reticleShareCode.js`): encode, decode, validate, copy, and apply mouse crosshair presets via shareable codes.
- **OS Clipboard Image Paste (`Ctrl+V`):** pasting an image from the system clipboard onto the canvas opens the non-destructive Import Modal (`openImportModal`), while internal sprite `Ctrl+C` → `Ctrl+V` preserves its own selection marker.
- **Symmetry Support for Paint Bucket (`floodFill`):** Bucket now fills across active symmetry axes (`getSymmetryPoints`) with `O(1)` short-circuiting for connected regions crossing an axis, plus live multi-region hover preview in `CursorPreviewOverlay`.
- **Direct Wheel Zoom-to-Cursor & `1–8` / `0` Zoom Presets:** mouse wheel now zooms directly toward the cursor without holding `Ctrl` (`Shift+Wheel` scrolls horizontally, `Alt+Wheel` scrolls vertically), and number keys `1`–`8` (`100%–1600%`) zoom toward the pointer while `0` fits the canvas to the viewport.
- **Independent 1:1 Preview Playback (`#btnPreviewPlay`):** when a project has multiple frames, a Play/Pause toggle in the 1:1 Preview header loops the animation inside the preview window without moving the main canvas.
- **Unified Ellipse / Circle (`C`) & Center-Out `Alt` Drawing:** implemented Zingl/Midpoint `drawMidpointEllipse` for free-aspect ellipses, holding `Shift` locks 1:1 circles/squares, and holding `Alt` draws shapes from the center across Rect, Ellipse/Circle, and Triangle (`resolveShapeBox`).
- **Top & Bottom Docking for Frames (`#moduleFrames`):** Frames/Timeline can now dock at the top (below document tabs) or bottom of the workspace with `--accent-primary` violet drop highlights, automatically inverting the matrix resizer direction, collapse/reopen button placement, and chevron orientation.
- **GIF Nearest-Neighbor Auto-Scale (`exportModal.js`):** added `10×` scale preset and automatic recommended integer scaling (`>= 256px`) when switching to GIF export.
- **Advanced Outline Modal (`OutlineModal.js`, `morphologyOps.js`):** Aseprite-style 8-way neighborhood matrix, directional presets, `outside` / `inside` / `erode` modes, thickness `1–4`, and custom RGBA popover (`rgbaPopover.js`), replacing the old `+1px`/`-1px` split buttons.
- **Interactive Preview Zoom & Pan (`previewZoom.js`):** mouse-wheel zoom (`1×–8×`), drag panning, double-click reset, and subtle hint text on modal preview canvases (`Outline`, `HSL`, `Drop Shadow`, `Noise`, `Import`).
- **Zoom Tool (`Z`):** dedicated magnifying-glass tool in the toolbar (`left-click` zoom in, `right-click` zoom out toward cursor).
- **Custom Sub-Grid (`N×M`), Snap, Lock Cell, Auto-Contrast & Thickness:** configurable `N×M` sub-grid (`16×16` default) with adaptive light/dark auto-color, adjustable line thickness (`1–3 px`), tool snapping (Selection/Shapes/Line/Move), and Lock-to-Cell painting (Pencil/Eraser/Bucket/Spray/Filters), plus direct configuration shortcut in `View → Guides & Grid`.
- **Context-Sensitive Action Availability (`actionAvailability.js`):** declarative `ACTION_GUARDS` that automatically disable invalid actions (empty canvas, locked/folder layer, empty undo/redo stack, single frame/layer, no selection) with explanatory tooltips.
- **Documentation & Showcase:** added app screenshot (`src/assets/screenshot.jpg`), browser/Android support table, collapsible `<details>` FAQ, MIT/Discord/Browser badges, and VS Code Live Server local setup instructions in `README.md` & `README.es.md`.

### Changed
- **4×4 Toolbar Grid & Grouped Pencil / Spray (`ToolbarConfig.js`, `toolsUI.js`):** grouped `Spray` inside the `Pencil` slot with a contextual `Pencil | Spray` selector, restoring a clean 4×4 (16-button) toolbar grid with Win98 sprite support.
- **Grouped Top Menus (`TopMenuConfig.js`, `menus.js`):** nested Export formats under `File → Export ▸` and organized `View` into `Guides & Grid ▸`, `Symmetry & Tiled ▸`, `Zoom ▸`, and `Panels & Interface ▸`, with smart viewport-edge submenu flipping.
- **Preferences Modal (`PreferencesModal.js`):** reorganized into a 2-column category sidebar (`General`, `Mouse Reticle`, `Pixel Cursor`, `Canvas & Guides`) with complete Windows 98 modal/input styling.
- **Contextual Diagonal Pattern Direction (`customBrushStore.js`, `customBrushesUI.js`):** kept the 4-button pattern row (`solid`, `checker`, `diag`, `dots`) and added a contextual `╱` | `╲` direction sub-row when Diagonal is active.
- **Palette Labels:** renamed `DMG-01 (Game Boy)` → `DMG-01 (Classic Handheld)` / `DMG-01 (Portátil Clásica)` and `Indexed (16)` → `Starter 16 (Base Palette)` / `Starter 16 (Paleta Base)` without altering internal IDs.

### Fixed
- **Even-Sized Brush Centering (`canvas.js`):** `pencil` and `eraser` brushes with even pixel sizes (`2, 4, 6, ...`) now center on pixel intersections (`Math.round(raw / cellSize) - 1`) instead of feeling offset.
- **Free Transform Pivot Tracking (`freeTransform.js`):** auto-centered pivot now follows `ft.corners` across move, scale, rotate, and skew; manually moved pivots (`pivotCustom`) scale proportionally inside the bounding box and reset to center on double-click.
- **Floating 1:1 Preview (`#modulePreview`) Layout & Container Query:** locked floating bounds (`144px × 136px` minimum, `152px` default), prevented header icon overflow via `overflow: hidden`, and added a CSS Container Query that cleanly switches `"1:1 Preview"` / `"Vista 1:1"` to `"1:1"` at compact widths.
- **Docking Drag Offset, Reset & Frames Dragging:** scaled `offsetX` proportionally on first drag frame when floating modules resize, cleared inline dimensions/anchors on **View → Reset Panels**, wired `#btnFloatFrames` outside `#framesModuleHeader`, added side-edge highlight feedback, and made dragging `#timelineResizer` from collapsed expand smoothly from `0px`.

---

## [0.9.0-beta.5] - 2026-11-25

### Added
- **Polygon (`N`) & Contour (`O`) Tools:** vertex-by-vertex Polygon (45° snap, close on vertex 1 / double-click / `Enter`) and freehand closed Contour with Scanline Even-Odd fill.
- **Grouped Selection Tools:** Rectangle, Ellipse, and new Triangle selection unified under `#toolSelect`, preserving the 4×4 tool grid.
- **Direct Disk Save (`Alt+S`) & Save As (`Alt+Shift+S`):** File System Access API integration to overwrite linked `.spritium` files directly on supported desktop browsers (retains unsaved indicator if cancelled, with download fallback elsewhere).
- **RGBA Workspace Background Picker:** live RGBA/Alpha picker with Checkerboard ↔ Solid toggle and zero-lag preview updates.
- **Noise Brush Modes:** Monochrome, RGB Color, and B&W Luminance modes, plus live preview and grayscale option in the Noise Filter modal.
- **Document Tab Context Menu:** right-click tab actions (Duplicate, Rename, Save, Batch Close) backed by in-app modals.

### Fixed
- **Scanline Polygon Fill & Light/Win98 Themes:** fixed horizontal-edge parity in `scanlineFillPolygon`, Light Theme CSS cascade, Win98 retro green Save/Export accent, and mobile `LogHistory` window sizing.
- **Mobile Quick Pan & Vitest Config:** added dynamic pan/tool swap toggle in mobile dock and excluded `private_backup` from Vitest discovery.

---

## [0.9.0-beta.4] - 2026-11-23

### Added
- **Win98 / MS Paint Easter Egg Theme:** session-only retro Win98 theme with custom SVG icons (triggerable from *About Spritium* or by typing `win98`).
- **Official MIT Licensing & Notices:** added `LICENSE` (MIT) and `THIRD_PARTY_NOTICES.md`.
- **Feedback Character Counters:** live character counters in the Feedback form and safer `.spritium` snapshot handling.
- **Custom Canvas Dimensions:** custom `N × M` resolution support up to `1024` (later clamped to `512` max grid dim) and `docs/index.html` included in GitHub Pages deploy.

### Changed & Refactored
- **Modular Core Extraction & Vitest Suite:** split core/UI/workspace facades (`apiCore`, `imageProcessorCore`, `projectSnapshotCore`, `flightRecorderCore`, `customBrushCore`, `docTabsCore`, `paletteCore`, `framePlaybackCore`, `timelineTagsAndCelsCore`) and set up comprehensive Vitest unit + smoke tests.

### Fixed
- **Hardened Mobile & Touch Experience:** two-finger pinch-to-zoom now rolls back accidental initial dot strokes and locks painting until both fingers lift; hidden destructive `×` palette swatch delete button on touch devices; viewport-aware dropdown menus (`View`, etc.) with dynamic `▾` scroll hint.

---

## [0.9.0-beta.3] - 2026-11-22

### Added
- **Normal Map Studio & Live 2D Lighting:** tangent-space Normal Map generator (OpenGL/DirectX) with auto-orbiting light, visual light gizmo, and independent-tab editing.
- **Pixel Snapper (4-step):** quantization, edge profiles, walk cuts, and resampling for reconstructing blurry or mixel-heavy pixel art imports.
- **HSL Adjustment & Cast Shadow:** new Canvas filters with live in-modal preview.

### Fixed
- **Modal & Touch UX:** native in-app canvas-expand confirmation on large imports, drag-select protection against accidental backdrop closes, larger ruler guide triangles/touch hit radius, touch selection context menu, symmetry support on Blur/Jumble/Noise, and Noise brush strength/i18n fixes.
- **Mobile Docking:** kept Preview and modules docked cleanly on mobile screens and fixed closing the last document tab.

---

## [0.9.0-beta.2] - 2026-11-21

### Added
- **Mobile & Touch SOTA:** Pointer Events pipeline, 2-finger Pinch-to-Zoom & Pan, mobile bottom dock (`Tools`, `Colors` tap + hold `1°⇄2°`, `Layers`, `Frames`), auto-return Eyedropper, and adaptive Help.
- **Custom Rotation Pivot (`Shift+T`):** draggable gold pivot crosshair (`Alt+Click` or drag) to rotate around any joint.
- **Global Color Replace:** `Shift+Click` with Bucket or right-click / long-press palette swatch to replace a color across the project.
- **Out-of-Bounds Layer Import:** import images larger than the canvas (`96×96` into `64×64`) without clipping border pixels.
- **Pixel-Art Noise Filter & Brush (`Canvas → Noise Filter...`):** OKLab palette-quantized texture with live preview.
- **Device Telemetry:** feedback reports include device form factor, OS, browser, and input mode (`mouse`/`touch`/`pen`).

### Fixed
- **Ruler Guides & UI Polish:** theme-aware center guides, `Alt+Drag` ruler guides, HTML title default, and light-theme import modal fixes.

---

## [0.9.0-beta.1] - 2026-11-21

### Added
- **Initial Public Beta Architecture:** 100% client-side zero-build ESNext + HTML5 Canvas 2D pixel art studio with local IndexedDB persistence.
- **Tilemap Importer (`PNG + JSON` / Tiled `.tmj`):** import tileset sheets or full tilemaps with instant deduplication and Drag & Drop tile reordering.
- **Live Image Import Preview & Non-Destructive Re-adjust:** preview OKLab quantization, Bayer dithering, background removal, and downscaling in real time, and tweak anytime via `File → Re-adjust imported image`.
- **Active-Color Pixel Preview (`V`) & Alpha Slider:** preview active paint color opacity before drawing and delete palette swatches along with matching pixels.
- **Grid Coordinates Overlay (`View → Grid Coordinates`)** and native `512×512` canvas preset.
- **In-App Feedback & Flight Recorder (`Help → Send Feedback`):** reproducible action traces attached directly to bug reports.

### Fixed
- **Resolution Change + `Ctrl+Z`:** changing canvas resolution preserves Tilemap grids and syncs zoom on Undo/Redo.

---

## Pre-Beta Legacy

*(Pre-repository history prior to `v0.9.0-beta.1`)*

- **Python Backend Era:** Spritium originally began as a local tool backed by a Python server and experimental AI model/quantization experiments.
- **Migration to 100% Client-Side:** Replaced the Python server and AI runtime dependencies with pure browser-native **OKLab** perceptual quantization, K-Means++ palette reduction, client-side **LZW GIF encoding**, **IndexedDB** checkpoints, and **Zero-Build ES Modules**, enabling instant deployment on GitHub Pages.

[Unreleased]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.6...dev
[0.9.0-beta.6]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.5...v0.9.0-beta.6
[0.9.0-beta.5]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.4...v0.9.0-beta.5
[0.9.0-beta.4]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.3...v0.9.0-beta.4
[0.9.0-beta.3]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.2...v0.9.0-beta.3
[0.9.0-beta.2]: https://github.com/gastonmonsalvo/spritium/compare/v0.9.0-beta.1...v0.9.0-beta.2
[0.9.0-beta.1]: https://github.com/gastonmonsalvo/spritium/releases/tag/v0.9.0-beta.1
