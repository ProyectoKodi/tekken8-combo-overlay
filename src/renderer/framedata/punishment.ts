import type { FrameDataPack, MoveRecord, PunisherCategory, PunisherRelation } from './types'
import { filterMoves, punishmentFrames } from './derived.ts'

/**
 * F4.25 — Lógica de castigos (Punishment Trainer).
 *
 * Fórmula documentada y única:
 *   Un movimiento rival con `onBlock = -N` (N > 0) puede ser castigado por una
 *   respuesta cuyo `startup <= N`.
 *
 * Nunca se deduce el startup de un movimiento, ni se propone una respuesta que
 * no exista en los datos verificados. Si falta un dato, el resultado es `null`
 * (desconocido), no `false` (no castigable).
 */

/** ¿La respuesta llega a tiempo? `null` si se desconoce el startup. */
export function canPunish(window: number, startup: number | undefined): boolean | null {
  if (startup === undefined) return null
  if (!Number.isFinite(window) || window <= 0) return false
  return startup <= window
}

/** Movimientos rivales castigables: tienen onBlock negativo y conocido. */
export function punishableMoves(rivalMoves: MoveRecord[]): MoveRecord[] {
  return rivalMoves.filter((move) => punishmentFrames(move.onBlock) !== null)
}

export interface PunishableFilter {
  query?: string
  /** Magnitud exacta de la ventana (N de onBlock = -N); null/undefined no filtra. */
  magnitude?: number | null
}

/**
 * Filtra movimientos castigables por texto (id, comando o nombre) y ventana
 * exacta. No fabrica movimientos: solo selecciona de los datos presentes.
 */
export function filterPunishableMoves(moves: MoveRecord[], filter: PunishableFilter): MoveRecord[] {
  const punishable = punishableMoves(moves)
  const withMagnitude =
    filter.magnitude == null
      ? punishable
      : punishable.filter((move) => move.onBlock !== undefined && -move.onBlock === filter.magnitude)
  return filterMoves(withMagnitude, { query: filter.query })
}

export interface PunishOption {
  response: MoveRecord
  /** Ventana rival en magnitud (N de -N). */
  window: number
  /** Startup real de la respuesta. */
  startup: number
  /** true si startup <= ventana (siempre true en las opciones devueltas). */
  feasible: boolean
}

/**
 * Respuestas del personaje del jugador que realmente castigan al movimiento
 * rival. Solo entran movimientos con startup conocido y suficiente.
 */
export function punishOptions(rivalMove: MoveRecord, playerMoves: MoveRecord[]): PunishOption[] {
  const window = punishmentFrames(rivalMove.onBlock)
  if (window === null) return []
  return playerMoves
    .filter((move): move is MoveRecord & { startup: number } => move.startup !== undefined)
    .filter((move) => canPunish(window, move.startup) === true)
    .map((move) => ({ response: move, window, startup: move.startup, feasible: true }))
    .sort((a, b) => a.startup - b.startup || a.response.command.localeCompare(b.response.command))
}

/**
 * Magnitudes de desventaja presentes realmente en los datos (para chips de
 * filtro). Sin datos devuelve una lista vacía: no se inventan rangos.
 */
export function disadvantageMagnitudes(moves: MoveRecord[]): number[] {
  const values = new Set<number>()
  for (const move of moves) {
    const window = punishmentFrames(move.onBlock)
    if (window !== null) values.add(window)
  }
  return [...values].sort((a, b) => a - b)
}

export interface SourcePunisher {
  relation: PunisherRelation
  move: MoveRecord
}

/**
 * Castigos que la fuente declara explícitamente para una ventana exacta.
 * Solo usa `punisherRelations` del pack; no deduce ni generaliza relaciones a
 * ventanas distintas ni a movimientos ausentes.
 */
export function sourcePunishersForWindow(
  pack: FrameDataPack | undefined | null,
  window: number,
): SourcePunisher[] {
  if (!pack || !Number.isInteger(window) || window <= 0) return []
  const relations = pack.punisherRelations ?? []
  if (relations.length === 0) return []
  const byId = new Map(pack.moves.map((move) => [move.id, move]))
  const out: SourcePunisher[] = []
  for (const relation of relations) {
    if (relation.enemyDisadvantage !== -window) continue
    const move = byId.get(relation.punisherMoveId)
    if (!move) continue
    out.push({ relation, move })
  }
  return out
}

export const PUNISHER_CATEGORIES: PunisherCategory[] = [
  'standing',
  'crouching',
  'backTurnedOpponent',
  'groundedOpponent',
]

/** Clave de traducción para la categoría de la tabla de castigos de la fuente. */
export function punisherCategoryKey(category: PunisherCategory): string {
  switch (category) {
    case 'standing':
      return 'punishment.source_standing'
    case 'crouching':
      return 'punishment.source_crouching'
    case 'backTurnedOpponent':
      return 'punishment.source_back'
    case 'groundedOpponent':
      return 'punishment.source_grounded'
  }
}
