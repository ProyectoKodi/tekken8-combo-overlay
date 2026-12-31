import type { HitLevel, MoveRecord } from './types'

/**
 * F4.24 — Datos derivados: solo cálculos con fórmula válida y documentada.
 * Nunca se rellenan valores que la fuente no publica.
 */

/**
 * Ventana de castigo (punishment) de un movimiento.
 *
 * Fórmula: si `onBlock` existe y es negativo, la ventana es `-onBlock`
 * frames (el atacante queda en desventaja ese número de frames). Si el
 * movimiento es seguro (>= 0) o se desconoce, no hay ventana:
 * se devuelve `null` en lugar de 0.
 */
export function punishmentFrames(onBlock: number | undefined): number | null {
  if (onBlock === undefined || onBlock >= 0) return null
  return -onBlock
}

/** Formatea una ventaja de frames con signo. `undefined` → null (sin dato). */
export function formatFrame(value: number | undefined): string | null {
  if (value === undefined) return null
  return value > 0 ? `+${value}` : String(value)
}

/** Formatea un entero o conserva la notación original; sin dato devuelve «—». */
export function formatFrameText(value: number | undefined, text: string | undefined): string {
  if (value !== undefined) return formatFrame(value) ?? String(value)
  const original = (text ?? '').trim()
  return original || '—'
}

/** Startup: entero si existe; si no, notación original; si falta, «—». */
export function formatStartup(move: Pick<MoveRecord, 'startup' | 'startupText'>): string {
  if (move.startup !== undefined) return String(move.startup)
  const original = (move.startupText ?? '').trim()
  return original || '—'
}

/** Daño: entero si la fuente lo da exacto; si no, texto original; si falta, «—». */
export function formatDamage(move: Pick<MoveRecord, 'damage' | 'damageText'>): string {
  if (move.damage !== undefined) return String(move.damage)
  const original = (move.damageText ?? '').trim()
  return original || '—'
}

/** Recuperación: entero si existe; si no, notación original; si falta, «—». */
export function formatRecovery(move: Pick<MoveRecord, 'recovery' | 'recoveryText'>): string {
  if (move.recovery !== undefined) return String(move.recovery)
  const original = (move.recoveryText ?? '').trim()
  return original || '—'
}

export interface MoveFilter {
  query?: string
  hitLevel?: HitLevel | ''
  property?: string
  onlyFavorites?: boolean
  favoriteIds?: ReadonlySet<string>
}

/** Filtra movimientos por texto (identificador, nombre o comando), tipo de golpe y propiedades. */
export function filterMoves(moves: MoveRecord[], filter: MoveFilter): MoveRecord[] {
  const query = (filter.query ?? '').trim().toLowerCase()
  return moves.filter((move) => {
    if (filter.hitLevel && move.hitLevel !== filter.hitLevel) return false
    if (filter.property && !move.properties.includes(filter.property)) return false
    if (filter.onlyFavorites && !filter.favoriteIds?.has(move.id)) return false
    if (!query) return true
    return (
      move.command.toLowerCase().includes(query) ||
      (move.name ?? '').toLowerCase().includes(query) ||
      move.id.toLowerCase().includes(query)
    )
  })
}

/** Niveles de golpe presentes realmente en un conjunto de movimientos. */
export function hitLevelsOf(moves: MoveRecord[]): HitLevel[] {
  return [...new Set(moves.map((move) => move.hitLevel).filter((level): level is HitLevel => Boolean(level)))]
}

/** Propiedades presentes realmente en un conjunto de movimientos. */
export function propertiesOf(moves: MoveRecord[]): string[] {
  return [...new Set(moves.flatMap((move) => move.properties))].sort()
}

/** Alterna un id en una lista de favoritos (devuelve una lista nueva). */
export function toggleFavorite(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id]
}
