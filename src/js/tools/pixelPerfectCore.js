// @ts-check
/**
 * pixelPerfectCore.js: Algoritmo incremental O(1) de filtro Pixel-Perfect (eliminación de codos en L)
 * sin clonado ni restauración completa de la grilla (sin dependencias del DOM).
 */

/**
 * Crea una sesión incremental de Pixel-Perfect iniciada en `(startX, startY)`.
 * @param {number} startX
 * @param {number} startY
 * @returns {{ points: Array<{ x: number, y: number }>, savedColors: Map<number, number>, paintedCounts: Map<number, number> }}
 */
export function createPixelPerfectSession(startX, startY) {
  return {
    points: [{ x: startX, y: startY }],
    savedColors: new Map(),
    paintedCounts: new Map(),
  };
}

/**
 * Evalúa un nuevo punto `(x, y)` contra los últimos 2 puntos aceptados en `session`.
 * Si el punto intermedio forma un codo en L redundante, lo remueve en O(1) y lo devuelve en `removed`.
 * @param {{ points: Array<{ x: number, y: number }> }} session
 * @param {number} x
 * @param {number} y
 * @returns {{ skipped: boolean, removed: { x: number, y: number } | null, added: { x: number, y: number } | null }}
 */
export function stepPixelPerfectSession(session, x, y) {
  const pts = session.points;
  const len = pts.length;
  if (len > 0) {
    const last = pts[len - 1];
    if (last.x === x && last.y === y) {
      return { skipped: true, removed: null, added: null };
    }
  }

  let removed = null;
  if (len >= 2) {
    const prev = pts[len - 2];
    const curr = pts[len - 1];
    const isDiag = Math.abs(prev.x - x) === 1 && Math.abs(prev.y - y) === 1;
    const isCorner = (curr.x === prev.x && curr.y === y) || (curr.y === prev.y && curr.x === x);
    if (isDiag && isCorner) {
      removed = pts.pop() || null;
    }
  }

  const added = { x, y };
  pts.push(added);
  return { skipped: false, removed, added };
}
