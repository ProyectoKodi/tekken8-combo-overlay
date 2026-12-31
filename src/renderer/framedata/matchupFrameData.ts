import {
  emptyCatalog,
  movesForCharacter,
  sourceForMove,
  type CatalogStore,
} from './catalog.ts'
import {
  filterMoves,
  formatDamage,
  formatFrameText,
  formatRecovery,
  formatStartup,
} from './derived.ts'
import type { CatalogVerificationStatus, MoveRecord } from './types'

/**
 * F5.2 - Consulta técnica de Frame Data desde Matchup.
 *
 * Módulo de solo lectura: reutiliza el catálogo comunitario existente
 * (`movesForCharacter`, `sourceForMove`) y los formateadores de `derived.ts`.
 * No lee ni escribe la ficha personal de Matchup (`t8_matchup_database_v1`).
 */

export const MOVE_COMPLETENESS_FIELDS = ['startup', 'onBlock', 'onHit', 'damage', 'hitLevel', 'recovery'] as const

export type MoveCompletenessField = (typeof MOVE_COMPLETENESS_FIELDS)[number]
export type MoveCompleteness = 'complete' | 'partial'

export interface MoveCompletenessInfo {
  completeness: MoveCompleteness
  missingFields: MoveCompletenessField[]
}

export interface MatchupMoveView {
  move: MoveRecord
  completeness: MoveCompleteness
  missingFields: MoveCompletenessField[]
  startup: string
  onBlock: string
  onHit: string
  damage: string
  recovery: string
  hitLevel: string
  verificationStatus: CatalogVerificationStatus | null
  sourceName: string | null
  sourceLicense: string | null
  properties: string[]
}

export interface MatchupFrameQuery {
  character: string
  total: number
  matches: MatchupMoveView[]
}

export type MatchupFramePackStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error'

export type MatchupFrameViewState = 'loading' | 'error' | 'missing' | 'empty' | 'not_found' | 'ready'

type MoveCompletenessSource = Pick<
  MoveRecord,
  | 'startup'
  | 'startupText'
  | 'onBlock'
  | 'onBlockText'
  | 'onHit'
  | 'onHitText'
  | 'damage'
  | 'damageText'
  | 'hitLevel'
  | 'hitLevelText'
  | 'recovery'
  | 'recoveryText'
>

const hasText = (value: string | undefined): boolean => (value ?? '').trim().length > 0

function hasField(move: MoveCompletenessSource, field: MoveCompletenessField): boolean {
  switch (field) {
    case 'startup':
      return move.startup !== undefined || hasText(move.startupText)
    case 'onBlock':
      return move.onBlock !== undefined || hasText(move.onBlockText)
    case 'onHit':
      return move.onHit !== undefined || hasText(move.onHitText)
    case 'damage':
      return move.damage !== undefined || hasText(move.damageText)
    case 'hitLevel':
      return move.hitLevel !== undefined || hasText(move.hitLevelText)
    case 'recovery':
      return move.recovery !== undefined || hasText(move.recoveryText)
  }
}

/** Completo solo si los seis campos tienen valor numérico o texto original. */
export function completenessOfMove(move: MoveCompletenessSource): MoveCompletenessInfo {
  const missingFields = MOVE_COMPLETENESS_FIELDS.filter((field) => !hasField(move, field))
  return {
    completeness: missingFields.length === 0 ? 'complete' : 'partial',
    missingFields,
  }
}

function formatHitLevel(move: Pick<MoveRecord, 'hitLevel' | 'hitLevelText'>): string {
  const original = (move.hitLevelText ?? '').trim()
  if (original) return original
  if (move.hitLevel) return move.hitLevel
  return '-'
}

/** Vista de solo lectura de un movimiento, con procedencia y formato original. */
export function toMatchupMoveView(move: MoveRecord, catalog: CatalogStore = emptyCatalog()): MatchupMoveView {
  const source = sourceForMove(move, catalog)
  const { completeness, missingFields } = completenessOfMove(move)
  return {
    move,
    completeness,
    missingFields,
    startup: formatStartup(move),
    onBlock: formatFrameText(move.onBlock, move.onBlockText),
    onHit: formatFrameText(move.onHit, move.onHitText),
    damage: formatDamage(move),
    recovery: formatRecovery(move),
    hitLevel: formatHitLevel(move),
    verificationStatus: move.verificationStatus ?? null,
    sourceName: source?.name ?? null,
    sourceLicense: source?.license ?? null,
    properties: [...move.properties],
  }
}

/** Consulta de movimientos del catálogo para un personaje, sin escribir nada. */
export function queryMatchupMoves(
  character: string,
  query: string,
  catalog: CatalogStore = emptyCatalog(),
): MatchupFrameQuery {
  const moves = movesForCharacter(character, catalog)
  const filtered = filterMoves(moves, { query })
  return {
    character,
    total: moves.length,
    matches: filtered.map((move) => toMatchupMoveView(move, catalog)),
  }
}

export interface MatchupFrameStateInput {
  packStatus: MatchupFramePackStatus
  total: number
  matchCount: number
  query: string
}

/** Estado visible de la consulta: carga, error, sin pack, vacío, no encontrado o lista. */
export function matchupFrameViewState(input: MatchupFrameStateInput): MatchupFrameViewState {
  if (input.packStatus === 'idle' || input.packStatus === 'loading') return 'loading'
  if (input.packStatus === 'error') return 'error'
  if (input.matchCount > 0) return 'ready'
  if (input.packStatus === 'missing' && input.total === 0) return 'missing'
  if (input.total === 0) return 'empty'
  return input.query.trim() ? 'not_found' : 'empty'
}
