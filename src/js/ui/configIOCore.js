// @ts-check
/**
 * configIOCore.js: Lógica pura de construcción, parsing y validación de archivos de configuración
 * de usuario (`user_config`) de Spritium sin dependencias del DOM ni `localStorage`.
 */

export const USER_CONFIG_VERSION = 1;
export const DEFAULT_RESET_CANVAS_BG = Object.freeze({ percent: 12, color: null, checker: true });

function safeParseJson(raw, fallback) {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Construye el payload JSON exportable de configuración de usuario.
 * @param {{
 *   theme?: string | null,
 *   canvasBg?: Record<string, any> | null,
 *   layoutJson?: string | null,
 *   customPalettesJson?: string | null,
 *   preferences?: Record<string, any> | null,
 *   exportedAt?: string,
 * }} params
 * @returns {Record<string, any>}
 */
export function buildUserConfigPayload({
  theme = "dark",
  canvasBg = null,
  layoutJson = null,
  customPalettesJson = null,
  preferences = {},
  exportedAt = new Date().toISOString(),
} = {}) {
  const layout = safeParseJson(layoutJson, null);
  const parsedPalettes = safeParseJson(customPalettesJson, {});
  const customPalettes =
    parsedPalettes && typeof parsedPalettes === "object" && !Array.isArray(parsedPalettes)
      ? parsedPalettes
      : {};

  return {
    app: "Spritium",
    type: "user_config",
    version: USER_CONFIG_VERSION,
    exportedAt,
    theme: theme || "dark",
    canvasBg,
    layout,
    customPalettes,
    preferences: preferences && typeof preferences === "object" ? preferences : {},
  };
}

/**
 * Parsea y valida un texto JSON de configuración de usuario de Spritium.
 * Lanza `Error` si el JSON es inválido o si `type !== "user_config"`.
 * @param {string} rawText
 * @returns {{
 *   theme: "light" | "dark" | null,
 *   layout: Record<string, any> | null,
 *   customPalettes: Record<string, any> | null,
 *   preferences: Record<string, any> | null,
 *   canvasBg: Record<string, any> | null,
 * }}
 */
export function parseAndValidateUserConfig(rawText) {
  const data = JSON.parse(rawText);
  if (!data || typeof data !== "object" || data.type !== "user_config") {
    throw new Error("El archivo no es una configuración válida de Spritium.");
  }

  const theme = data.theme === "light" || data.theme === "dark" ? data.theme : null;
  const layout = data.layout && typeof data.layout === "object" ? data.layout : null;
  const customPalettes =
    data.customPalettes && typeof data.customPalettes === "object" && !Array.isArray(data.customPalettes)
      ? data.customPalettes
      : null;
  const preferences =
    data.preferences && typeof data.preferences === "object" && !Array.isArray(data.preferences)
      ? data.preferences
      : null;
  const canvasBg =
    data.canvasBg && typeof data.canvasBg === "object" && !Array.isArray(data.canvasBg)
      ? data.canvasBg
      : null;

  return { theme, layout, customPalettes, preferences, canvasBg };
}
