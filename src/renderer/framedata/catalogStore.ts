import {
  emptyCatalog,
  importCatalog,
  parseCatalog,
  serializeCatalog,
  type CatalogImportResult,
  type CatalogStore,
} from './catalog.ts'

/**
 * Persistencia del catálogo técnico importado (`t8-catalog-v1`).
 *
 * Vive en su propia clave versionada (`t8_frame_catalog_v1`), separada de los
 * datos personales: favoritos técnicos, movimientos locales, ejercicios,
 * progreso y Matchups nunca se leen ni se escriben desde aquí.
 */
export const CATALOG_KEY = 't8_frame_catalog_v1'

export interface CatalogStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

type Listener = () => void
const listeners = new Set<Listener>()

/** Suscripción a cambios del catálogo persistido (para que la UI se actualice). */
export function subscribeCatalog(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notifyCatalogChanged(): void {
  for (const listener of [...listeners]) listener()
}

function defaultStorage(): CatalogStorage | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined
    return localStorage
  } catch {
    return undefined
  }
}

/** Lee el catálogo guardado; tolera ausencia, JSON corrupto u otra versión. */
export function loadCatalog(storage?: CatalogStorage): CatalogStore {
  const target = storage ?? defaultStorage()
  if (!target) return emptyCatalog()
  try {
    return parseCatalog(target.getItem(CATALOG_KEY))
  } catch {
    return emptyCatalog()
  }
}

/**
 * Importa un catálogo en almacenamiento sin tocar claves personales.
 * Solo escribe cuando hay movimientos nuevos o conflictos nuevos; reimportar
 * el mismo archivo no modifica el almacén (idempotente).
 */
export function importCatalogIntoStorage(
  raw: string,
  storage?: CatalogStorage,
): CatalogImportResult {
  const target = storage ?? defaultStorage()
  const current = target ? loadCatalog(target) : emptyCatalog()
  const result = importCatalog(current, raw)
  if (!result.ok) return result

  const changed = result.added > 0 || result.conflicts.length > 0
  if (changed && target) {
    try {
      target.setItem(CATALOG_KEY, serializeCatalog(result.store))
      notifyCatalogChanged()
    } catch (error) {
      console.error(`[catalog] no se pudo guardar ${CATALOG_KEY}:`, error)
    }
  }
  return result
}
