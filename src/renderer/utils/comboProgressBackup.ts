/**
 * Copia del progreso de combos (favoritos y aprendidos). Solo IDs: no incluye claves ni datos de APPDATA.
 */
export const COMBO_PROGRESS_FORMAT = 'tekken8-combo-progress'
export const COMBO_PROGRESS_VERSION = 1

export interface ComboProgressBackup {
  format: typeof COMBO_PROGRESS_FORMAT
  version: number
  exportedAt: string
  favorites: string[]
  learned: string[]
}

export function buildComboProgress(favorites: Iterable<string>, learned: Iterable<string>, now: Date = new Date()): ComboProgressBackup {
  return {
    format: COMBO_PROGRESS_FORMAT,
    version: COMBO_PROGRESS_VERSION,
    exportedAt: now.toISOString(),
    favorites: [...favorites],
    learned: [...learned],
  }
}

/** Valida el texto de una copia. Lanza Error si no es una copia válida. */
export function parseComboProgress(text: string): ComboProgressBackup {
  const data: unknown = JSON.parse(text)
  const b = data as Partial<ComboProgressBackup> | null
  if (!b || b.format !== COMBO_PROGRESS_FORMAT || typeof b.version !== 'number' || b.version > COMBO_PROGRESS_VERSION) {
    throw new Error('invalid combo progress backup')
  }
  const ids = (list: unknown): string[] => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string' && id.length > 0) : [])
  return { format: COMBO_PROGRESS_FORMAT, version: b.version, exportedAt: String(b.exportedAt ?? ''), favorites: ids(b.favorites), learned: ids(b.learned) }
}
