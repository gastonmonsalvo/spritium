// @ts-check
/**
 * projectCodecCore.js: Serialización, validación y normalización pura del formato
 * nativo `.spritium` sin dependencias del DOM ni File System Access API.
 */

export const SPRITIUM_FILE_PICKER_TYPES = [
  {
    description: "Spritium Project (.spritium)",
    accept: { "application/json": [".spritium"] },
  },
];

/**
 * Verifica si el nombre de archivo tiene extensión `.spritium`.
 * @param {string} fileName
 * @returns {boolean}
 */
export function isSpritiumFileName(fileName) {
  return /\.spritium$/i.test(String(fileName || ""));
}

/**
 * Limpia la extensión `.spritium` y espacios del nombre de proyecto.
 * @param {string | null | undefined} rawName
 * @param {string} [fallback="nuevo_proyecto"]
 * @returns {string}
 */
export function sanitizeSpritiumProjectName(rawName, fallback = "nuevo_proyecto") {
  const clean = String(rawName || "").trim().replace(/\.spritium$/i, "").trim();
  return clean || fallback;
}

/**
 * Serializa el payload de proyecto `.spritium` a texto JSON.
 * @param {any} payload
 * @returns {string}
 */
export function serializeSpritiumProject(payload) {
  return JSON.stringify(payload);
}

/**
 * Parsea y valida un texto JSON `.spritium`, resolviendo nombre y dimensiones.
 * Lanza un `Error` descriptivo si el formato es inválido.
 * @param {string} text
 * @param {string} [fileName=""]
 */
export function parseAndValidateSpritiumProject(text, fileName = "") {
  const data = JSON.parse(text);
  if (!data || data.app !== "Spritium" || !Array.isArray(data.frames) || !data.gridSize) {
    throw new Error("El archivo no tiene un formato .spritium válido.");
  }
  const baseFromFile = sanitizeSpritiumProjectName(fileName, "");
  const resolvedName = String(data.name || baseFromFile || "").trim() || "nuevo_proyecto";
  data.name = resolvedName;
  return {
    data,
    resolvedName,
    logParams: {
      name: fileName,
      w: data.gridWidth || data.gridSize,
      h: data.gridHeight || data.gridSize,
      frames: data.frames.length,
    },
  };
}
