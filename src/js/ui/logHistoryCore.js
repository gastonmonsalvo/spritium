// @ts-check
/**
 * logHistoryCore.js: Lógica pura de almacenamiento de logs aislados por documento/pestaña
 * y resolución de estado temporal para Time-Travel.
 */

export const DEFAULT_DOC_LOG_BUCKET = "default";
export const MAX_LOG_HISTORY = 200;

/**
 * Normaliza el identificador de documento para usarlo como clave de bucket de logs.
 * @param {string | null | undefined} docId
 * @returns {string}
 */
export function normalizeDocId(docId) {
  return docId && typeof docId === "string" ? docId : DEFAULT_DOC_LOG_BUCKET;
}

/**
 * Crea un store puro de logs segmentado por `docId`.
 * @returns {{ buckets: Map<string, any[]>, activeDocId: string, nextLogId: number }}
 */
export function createLogStore() {
  return {
    buckets: new Map([[DEFAULT_DOC_LOG_BUCKET, []]]),
    activeDocId: DEFAULT_DOC_LOG_BUCKET,
    nextLogId: 1,
  };
}

/**
 * Obtiene o inicializa el bucket de logs de un documento.
 * @param {{ buckets: Map<string, any[]> }} store
 * @param {string | null | undefined} docId
 * @returns {any[]}
 */
export function ensureDocBucket(store, docId) {
  const key = normalizeDocId(docId);
  let bucket = store.buckets.get(key);
  if (!bucket) {
    bucket = [];
    store.buckets.set(key, bucket);
  }
  return bucket;
}

/**
 * Devuelve la lista de logs del documento indicado (o del activo).
 * @param {{ buckets: Map<string, any[]>, activeDocId: string }} store
 * @param {string | null | undefined} [docId]
 * @returns {any[]}
 */
export function getDocLogs(store, docId = store.activeDocId) {
  return ensureDocBucket(store, docId);
}

/**
 * Agrega una entrada al inicio del bucket del documento respetando `MAX_LOG_HISTORY`.
 * @param {{ buckets: Map<string, any[]>, activeDocId: string, nextLogId: number }} store
 * @param {string | null | undefined} docId
 * @param {{ message?: string, category?: string, actionId?: number | null, meta?: any, time?: string }} payload
 * @returns {any | null}
 */
export function pushDocLogEntry(store, docId, payload = {}) {
  const { message = "", category = "ui", actionId = null, meta = null, time = "" } = payload;
  const cleanMsg = String(message || "").trim();
  if (!cleanMsg && !meta) return null;

  const bucket = ensureDocBucket(store, docId);
  const entry = {
    id: store.nextLogId++,
    message: cleanMsg,
    category,
    time,
    actionId,
    meta,
  };
  bucket.unshift(entry);
  if (bucket.length > MAX_LOG_HISTORY) {
    bucket.length = MAX_LOG_HISTORY;
  }
  return entry;
}

/**
 * Elimina del bucket los logs de píxeles expirados tras ramificar el historial.
 * @param {{ buckets: Map<string, any[]> }} store
 * @param {string | null | undefined} docId
 * @param {(actionId: number) => string} getStatusFn
 */
export function pruneExpiredPixelLogs(store, docId, getStatusFn) {
  const bucket = ensureDocBucket(store, docId);
  for (let i = bucket.length - 1; i >= 0; i--) {
    const it = bucket[i];
    if (it.category === "pixel" && typeof it.actionId === "number" && getStatusFn(it.actionId) === "expired") {
      bucket.splice(i, 1);
    }
  }
}

/**
 * Limpia únicamente los logs del documento indicado.
 * @param {{ buckets: Map<string, any[]> }} store
 * @param {string | null | undefined} docId
 */
export function clearDocLogs(store, docId) {
  const bucket = ensureDocBucket(store, docId);
  bucket.length = 0;
}

/**
 * Elimina el bucket de un documento cerrado para evitar fugas de memoria.
 * @param {{ buckets: Map<string, any[]> }} store
 * @param {string | null | undefined} docId
 */
export function deleteDocLogs(store, docId) {
  const key = normalizeDocId(docId);
  if (key === DEFAULT_DOC_LOG_BUCKET) {
    clearDocLogs(store, key);
    return;
  }
  store.buckets.delete(key);
}

/**
 * Mueve las entradas de un bucket origen hacia un bucket destino (p. ej. al inicializar la primera pestaña).
 * @param {{ buckets: Map<string, any[]> }} store
 * @param {string | null | undefined} fromDocId
 * @param {string | null | undefined} toDocId
 */
export function renameDocLogs(store, fromDocId, toDocId) {
  const fromKey = normalizeDocId(fromDocId);
  const toKey = normalizeDocId(toDocId);
  if (fromKey === toKey) return;
  const fromBucket = store.buckets.get(fromKey);
  if (!fromBucket || fromBucket.length === 0) return;
  const target = ensureDocBucket(store, toKey);
  target.push(...fromBucket);
  if (target.length > MAX_LOG_HISTORY) {
    target.length = MAX_LOG_HISTORY;
  }
  if (fromKey === DEFAULT_DOC_LOG_BUCKET) {
    fromBucket.length = 0;
  } else {
    store.buckets.delete(fromKey);
  }
}

/**
 * Cambia el documento activo del store y devuelve su bucket.
 * @param {{ buckets: Map<string, any[]>, activeDocId: string }} store
 * @param {string | null | undefined} nextDocId
 * @returns {any[]}
 */
export function switchActiveDocLogs(store, nextDocId) {
  const key = normalizeDocId(nextDocId);
  store.activeDocId = key;
  return ensureDocBucket(store, key);
}

/**
 * Calcula el estado temporal de un `actionId` respecto al estado del documento activo.
 * @param {number | null | undefined} actionId
 * @param {{ currentHistoryActionId?: number, undoStack?: any[], redoStack?: any[] }} stateObj
 * @returns {"none" | "current" | "past" | "future" | "expired"}
 */
export function computeTimelineStatus(actionId, stateObj) {
  if (typeof actionId !== "number") return "none";
  if (stateObj?.currentHistoryActionId === actionId) return "current";
  if (Array.isArray(stateObj?.undoStack) && stateObj.undoStack.some((s) => s.actionId === actionId)) return "past";
  if (Array.isArray(stateObj?.redoStack) && stateObj.redoStack.some((s) => s.actionId === actionId)) return "future";
  return "expired";
}

/**
 * Filtra las entradas visibles según si se muestran los logs informativos de UI.
 * @param {any[]} entries
 * @param {boolean} showUiLogs
 * @returns {any[]}
 */
export function filterVisibleLogs(entries, showUiLogs) {
  return showUiLogs ? entries : entries.filter((item) => item.category !== "ui");
}
