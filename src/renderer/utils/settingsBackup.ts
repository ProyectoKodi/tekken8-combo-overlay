/**
 * Copia de seguridad de los ajustes locales (claves `t8_*` de localStorage).
 * Solo copia preferencias: no incluye claves, tokens ni datos de APPDATA.
 */
export const BACKUP_FORMAT = 'tekken8-settings-backup'
export const BACKUP_VERSION = 1
const PREFIX = 't8_'
const SECRET_HINT = /key|token|secret|password/i

export interface SettingsBackup {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  items: Record<string, string>
}

export function buildBackup(storage: Storage, now: Date = new Date()): SettingsBackup {
  const items: Record<string, string> = {}
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key || !key.startsWith(PREFIX) || SECRET_HINT.test(key)) continue
    const value = storage.getItem(key)
    if (value !== null) items[key] = value
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), items }
}

/** Valida el texto de un archivo de copia. Lanza Error si no es una copia válida. */
export function parseBackup(text: string): SettingsBackup {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('invalid-json') }
  const b = data as Partial<SettingsBackup>
  if (!b || b.format !== BACKUP_FORMAT || typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    throw new Error('invalid-format')
  }
  if (!b.items || typeof b.items !== 'object') throw new Error('invalid-format')
  const items: Record<string, string> = {}
  for (const [key, value] of Object.entries(b.items)) {
    if (key.startsWith(PREFIX) && !SECRET_HINT.test(key) && typeof value === 'string') items[key] = value
  }
  return { format: BACKUP_FORMAT, version: b.version, exportedAt: String(b.exportedAt ?? ''), items }
}

/** Escribe los ajustes de la copia. Devuelve cuántas claves se aplicaron. */
export function applyBackup(storage: Storage, backup: SettingsBackup): number {
  const entries = Object.entries(backup.items)
  for (const [key, value] of entries) storage.setItem(key, value)
  return entries.length
}
