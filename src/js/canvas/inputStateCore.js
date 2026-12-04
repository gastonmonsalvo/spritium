// @ts-check
/**
 * inputStateCore.js: Reglas puras de la máquina de estados de interacción del lienzo y atajos
 * (consolidación de selección flotante B5, cancelación de rAF en modificadores B4 y guardas de foco)
 * sin dependencias del DOM.
 */

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Indica si un evento `pointerdown` sobre el lienzo debe consolidar y limpiar `state.floatingSelection`
 * (Regresión B5: al pintar/editar fuera de `"move"`, nunca debe sobrevivir el parche flotante previo).
 * @param {string} currentTool
 * @param {number} button
 * @param {boolean} hasFloatingSelection
 * @returns {boolean}
 */
export function shouldClearFloatingSelectionOnPointerDown(currentTool, button, hasFloatingSelection) {
  if (!hasFloatingSelection) return false;
  if (currentTool === "move") return false;
  return button === 0 || button === 2;
}

/**
 * Indica si al presionar o soltar una tecla modificadora (`Shift`/`Alt`) durante un trazo activo
 * se debe cancelar el `rAF` coalescido pendiente antes de refrescar `activeStrategy.onMove` (Regresión B4).
 * @param {string} key
 * @param {boolean} hasActiveStrategy
 * @param {boolean} hasLastPointerPoint
 * @returns {boolean}
 */
export function shouldCancelMoveRafOnModifierKey(key, hasActiveStrategy, hasLastPointerPoint) {
  return Boolean(hasActiveStrategy && hasLastPointerPoint && (key === "Alt" || key === "Shift"));
}

/**
 * Indica si `Alt` debe interceptarse con `preventDefault()` para evitar que el menú nativo del navegador
 * robe foco durante el trazado de figuras geométricas o arrastres activos.
 * @param {string} key
 * @param {string} currentTool
 * @param {boolean} isDrawing
 * @param {Set<string>} altCenterShapeTools
 * @returns {boolean}
 */
export function shouldInterceptAltKey(key, currentTool, isDrawing, altCenterShapeTools) {
  if (key !== "Alt") return false;
  return Boolean(isDrawing || altCenterShapeTools?.has(currentTool));
}

/**
 * Determina si el destino de un evento de teclado es un elemento editable donde los atajos globales deben ceder.
 * @param {string | null | undefined} tagName
 * @param {boolean} [isContentEditable=false]
 * @returns {boolean}
 */
export function isEditableKeyboardTarget(tagName, isContentEditable = false) {
  if (isContentEditable) return true;
  if (!tagName) return false;
  return EDITABLE_TAGS.has(String(tagName).toUpperCase());
}
