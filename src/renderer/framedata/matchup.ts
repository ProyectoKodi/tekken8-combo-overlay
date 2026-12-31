import { CHARACTER_NAMES } from '../types/combo.ts'
import { punishableMoves, punishOptions } from './punishment.ts'
import type { MoveRecord } from './types.ts'
import { throwPackForCharacter } from './throws.ts'
import type { ThrowRecord } from './throws.ts'

/**
 * F4.27 — Matchup Database.
 *
 * Separa SIEMPRE:
 * - Técnico original: MoveRecord/ThrowRecord (F4.24/F4.26), nunca copiados.
 * - Derivado: castigos calculados con `punishOptions` (F4.25).
 * - Personal: estrategia, notas y movimientos peligrosos escritos por el usuario.
 *
 * Los datos personales llevan `infoClass` y jamás se presentan como oficiales:
 * una nota solo es `verified` si declara fuente y versión.
 */

export const MATCHUP_KEY = 't8_matchup_database_v1'
export const MATCHUP_VERSION = 1

/** Clasificación obligatoria de cada información. */
export type InfoClass = 'verified' | 'personal' | 'pending' | 'derived'

export interface MatchupNote {
  id: string
  text: string
  infoClass: InfoClass
  source?: string
  version?: string
  at: number
}

export interface DangerousMove {
  id: string
  name: string
  command: string
  startup?: number
  onBlock?: number
  properties: string[]
  response?: string
  infoClass: InfoClass
  source?: string
  version?: string
  at: number
}

/** Estrategia personal del enfrentamiento. */
export interface MatchupStrategy {
  tips: string
  favorable: string
  dangerous: string
  mistakes: string
  gameplan: string
  freeNotes: string
}

export const EMPTY_STRATEGY: MatchupStrategy = {
  tips: '',
  favorable: '',
  dangerous: '',
  mistakes: '',
  gameplan: '',
  freeNotes: '',
}

export interface MatchupRecord {
  id: string
  ownCharacter: string
  rivalCharacter: string
  /** Dificultad percibida 1-5 (0 = sin valorar). */
  difficulty: number
  /** Confianza/experiencia 0-100. */
  confidence: number
  favorite: boolean
  strategy: MatchupStrategy
  dangerousMoves: DangerousMove[]
  notes: MatchupNote[]
  history: Array<{ at: number; text: string }>
  createdAt: number
  updatedAt: number
}

export interface MatchupDatabase {
  version: number
  records: Record<string, MatchupRecord>
}

export const emptyMatchupDatabase = (): MatchupDatabase => ({ version: MATCHUP_VERSION, records: {} })

const KNOWN_CHARACTERS = new Set(CHARACTER_NAMES)

export const isKnownCharacter = (name: string): boolean => KNOWN_CHARACTERS.has(name)

export const matchupId = (own: string, rival: string): string => `${own}|${rival}`

export type MatchupError = 'invalid_character' | 'same_character' | 'exists' | 'not_found' | 'verified_needs_source' | 'empty_text'

export type MatchupResult = { ok: true; db: MatchupDatabase; record?: MatchupRecord } | { ok: false; error: MatchupError }

const fail = (error: MatchupError): MatchupResult => ({ ok: false, error })

/** Crea la ficha de un enfrentamiento (idempotente: si existe, se devuelve). */
export function createMatchup(db: MatchupDatabase, own: string, rival: string, now: number = Date.now()): MatchupResult {
  if (!isKnownCharacter(own) || !isKnownCharacter(rival)) return fail('invalid_character')
  if (own === rival) return fail('same_character')
  const id = matchupId(own, rival)
  const existing = db.records[id]
  if (existing) return { ok: true, db, record: existing }
  const record: MatchupRecord = {
    id,
    ownCharacter: own,
    rivalCharacter: rival,
    difficulty: 0,
    confidence: 0,
    favorite: false,
    strategy: { ...EMPTY_STRATEGY },
    dangerousMoves: [],
    notes: [],
    history: [{ at: now, text: 'Ficha creada' }],
    createdAt: now,
    updatedAt: now,
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: record } }, record }
}

export type MatchupPatch = Partial<Pick<MatchupRecord, 'difficulty' | 'confidence' | 'favorite'>> & {
  strategy?: Partial<MatchupStrategy>
}

/** Aplica un cambio y actualiza fecha e historial. */
export function updateMatchup(db: MatchupDatabase, id: string, patch: MatchupPatch, now: number = Date.now()): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const next: MatchupRecord = {
    ...current,
    ...(patch.difficulty !== undefined ? { difficulty: Math.min(5, Math.max(0, Math.round(patch.difficulty))) } : {}),
    ...(patch.confidence !== undefined ? { confidence: Math.min(100, Math.max(0, Math.round(patch.confidence))) } : {}),
    ...(patch.favorite !== undefined ? { favorite: patch.favorite } : {}),
    strategy: patch.strategy ? { ...current.strategy, ...patch.strategy } : current.strategy,
    updatedAt: now,
    history: [...current.history, { at: now, text: 'Ficha actualizada' }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

/** Elimina la ficha. */
export function deleteMatchup(db: MatchupDatabase, id: string): MatchupResult {
  if (!db.records[id]) return fail('not_found')
  const records = { ...db.records }
  delete records[id]
  return { ok: true, db: { version: MATCHUP_VERSION, records } }
}

/** Alterna el favorito. */
export function toggleMatchupFavorite(db: MatchupDatabase, id: string, now: number = Date.now()): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  return updateMatchup(db, id, { favorite: !current.favorite }, now)
}

let sequence = 0
const newId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(sequence++).toString(36)}`

/**
 * Añade una nota personal. Si se declara `verified` sin fuente y versión, se
 * rechaza: una nota personal no se convierte en dato técnico automáticamente.
 */
export function addMatchupNote(
  db: MatchupDatabase,
  id: string,
  input: { text: string; infoClass: InfoClass; source?: string; version?: string },
  now: number = Date.now(),
): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const text = input.text.trim()
  if (!text) return fail('empty_text')
  const source = input.source?.trim()
  const version = input.version?.trim()
  if (input.infoClass === 'verified' && (!source || !version)) return fail('verified_needs_source')
  const note: MatchupNote = {
    id: newId('note'),
    text,
    infoClass: input.infoClass,
    ...(source ? { source } : {}),
    ...(version ? { version } : {}),
    at: now,
  }
  const next: MatchupRecord = {
    ...current,
    notes: [note, ...current.notes],
    updatedAt: now,
    history: [...current.history, { at: now, text: `Nota ${input.infoClass} añadida` }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

export interface MatchupNotePatch {
  text: string
  infoClass: InfoClass
  source?: string
  version?: string
}

/** Edita una nota personal conservando su id y su clasificación. */
export function updateMatchupNote(
  db: MatchupDatabase,
  id: string,
  noteId: string,
  input: MatchupNotePatch,
  now: number = Date.now(),
): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const existing = current.notes.find((note) => note.id === noteId)
  if (!existing) return fail('not_found')
  const text = input.text.trim()
  if (!text) return fail('empty_text')
  const source = input.source?.trim()
  const version = input.version?.trim()
  if (input.infoClass === 'verified' && (!source || !version)) return fail('verified_needs_source')
  const note: MatchupNote = {
    id: noteId,
    text,
    infoClass: input.infoClass,
    ...(source ? { source } : {}),
    ...(version ? { version } : {}),
    at: existing.at,
  }
  const next: MatchupRecord = {
    ...current,
    notes: current.notes.map((item) => (item.id === noteId ? note : item)),
    updatedAt: now,
    history: [...current.history, { at: now, text: `Nota ${input.infoClass} editada` }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

/** Elimina una nota personal de la ficha. */
export function deleteMatchupNote(
  db: MatchupDatabase,
  id: string,
  noteId: string,
  now: number = Date.now(),
): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  if (!current.notes.some((note) => note.id === noteId)) return fail('not_found')
  const next: MatchupRecord = {
    ...current,
    notes: current.notes.filter((note) => note.id !== noteId),
    updatedAt: now,
    history: [...current.history, { at: now, text: 'Nota eliminada' }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

/** Añade un movimiento peligroso (personal, pendiente o verificado con fuente). */
export function addDangerousMove(
  db: MatchupDatabase,
  id: string,
  input: { name: string; command: string; response?: string; infoClass: InfoClass; source?: string; version?: string },
  now: number = Date.now(),
): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const command = input.command.trim()
  if (!command) return fail('empty_text')
  const source = input.source?.trim()
  const version = input.version?.trim()
  if (input.infoClass === 'verified' && (!source || !version)) return fail('verified_needs_source')
  const move: DangerousMove = {
    id: newId('move'),
    name: input.name.trim(),
    command,
    properties: [],
    infoClass: input.infoClass,
    ...(input.response?.trim() ? { response: input.response.trim() } : {}),
    ...(source ? { source } : {}),
    ...(version ? { version } : {}),
    at: now,
  }
  const next: MatchupRecord = {
    ...current,
    dangerousMoves: [move, ...current.dangerousMoves],
    updatedAt: now,
    history: [...current.history, { at: now, text: `Movimiento peligroso añadido (${input.infoClass})` }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

export interface DangerousMovePatch {
  name: string
  command: string
  response?: string
  infoClass: InfoClass
  source?: string
  version?: string
}

/** Edita un movimiento peligroso conservando su id y sus propiedades. */
export function updateDangerousMove(
  db: MatchupDatabase,
  id: string,
  moveId: string,
  input: DangerousMovePatch,
  now: number = Date.now(),
): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const existing = current.dangerousMoves.find((move) => move.id === moveId)
  if (!existing) return fail('not_found')
  const command = input.command.trim()
  if (!command) return fail('empty_text')
  const source = input.source?.trim()
  const version = input.version?.trim()
  if (input.infoClass === 'verified' && (!source || !version)) return fail('verified_needs_source')
  const response = input.response?.trim()
  const move: DangerousMove = {
    id: moveId,
    name: input.name.trim(),
    command,
    properties: [...existing.properties],
    infoClass: input.infoClass,
    ...(response ? { response } : {}),
    ...(source ? { source } : {}),
    ...(version ? { version } : {}),
    ...(existing.startup !== undefined ? { startup: existing.startup } : {}),
    ...(existing.onBlock !== undefined ? { onBlock: existing.onBlock } : {}),
    at: existing.at,
  }
  const next: MatchupRecord = {
    ...current,
    dangerousMoves: current.dangerousMoves.map((item) => (item.id === moveId ? move : item)),
    updatedAt: now,
    history: [...current.history, { at: now, text: `Movimiento peligroso editado (${input.infoClass})` }].slice(-50),
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

/** Quita un movimiento peligroso. */
export function removeDangerousMove(db: MatchupDatabase, id: string, moveId: string, now: number = Date.now()): MatchupResult {
  const current = db.records[id]
  if (!current) return fail('not_found')
  const next: MatchupRecord = {
    ...current,
    dangerousMoves: current.dangerousMoves.filter((move) => move.id !== moveId),
    updatedAt: now,
  }
  return { ok: true, db: { version: MATCHUP_VERSION, records: { ...db.records, [id]: next } }, record: next }
}

export interface MatchupFilter {
  query?: string
  character?: string
  onlyFavorites?: boolean
}

/** Fichas guardadas, filtradas y ordenadas por última actualización. */
export function listMatchups(db: MatchupDatabase, filter: MatchupFilter = {}): MatchupRecord[] {
  const query = (filter.query ?? '').trim().toLowerCase()
  return Object.values(db.records)
    .filter((record) => {
      if (filter.character && record.ownCharacter !== filter.character && record.rivalCharacter !== filter.character) return false
      if (filter.onlyFavorites && !record.favorite) return false
      if (!query) return true
      return (
        record.ownCharacter.toLowerCase().includes(query) ||
        record.rivalCharacter.toLowerCase().includes(query) ||
        record.strategy.freeNotes.toLowerCase().includes(query) ||
        record.notes.some((note) => note.text.toLowerCase().includes(query))
      )
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

// ---------------------------------------------------------------------------
// Integración con F4.24–F4.26 (solo lectura, sin duplicar registros)
// ---------------------------------------------------------------------------

export interface DerivedPunishment {
  rival: MoveRecord
  options: Array<{ response: MoveRecord; startup: number; window: number }>
}

/** Castigos calculados con la lógica de F4.25 (clasificación: derivado). */
export function derivedPunishments(ownMoves: MoveRecord[], rivalMoves: MoveRecord[]): DerivedPunishment[] {
  return punishableMoves(rivalMoves).map((rival) => ({
    rival,
    options: punishOptions(rival, ownMoves).map((option) => ({
      response: option.response,
      startup: option.startup,
      window: option.window,
    })),
  }))
}

/** Agarres verificados del rival (F4.26), sin copiar los registros. */
export function rivalThrows(rivalCharacter: string): ThrowRecord[] {
  return throwPackForCharacter(rivalCharacter)?.throws ?? []
}

// ---------------------------------------------------------------------------
// Persistencia tolerante
// ---------------------------------------------------------------------------

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isInfoClass = (value: unknown): value is InfoClass =>
  value === 'verified' || value === 'personal' || value === 'pending' || value === 'derived'

function parseStrategy(value: unknown): MatchupStrategy {
  const data = isObject(value) ? value : {}
  const text = (key: keyof MatchupStrategy) => (typeof data[key] === 'string' ? (data[key] as string) : '')
  return {
    tips: text('tips'),
    favorable: text('favorable'),
    dangerous: text('dangerous'),
    mistakes: text('mistakes'),
    gameplan: text('gameplan'),
    freeNotes: text('freeNotes'),
  }
}

/**
 * Interpreta la base guardada: JSON corrupto, versión desconocida o fichas
 * inválidas se descartan sin bloquear la aplicación.
 */
export function parseMatchupDatabase(raw: string | null): MatchupDatabase {
  if (!raw) return emptyMatchupDatabase()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyMatchupDatabase()
  }
  if (!isObject(parsed) || parsed.version !== MATCHUP_VERSION || !isObject(parsed.records)) {
    return emptyMatchupDatabase()
  }
  const records: Record<string, MatchupRecord> = {}
  for (const [id, value] of Object.entries(parsed.records)) {
    if (!isObject(value)) continue
    const own = value.ownCharacter
    const rival = value.rivalCharacter
    if (typeof own !== 'string' || typeof rival !== 'string' || !isKnownCharacter(own) || !isKnownCharacter(rival) || own === rival) continue
    if (id !== matchupId(own, rival)) continue
    const notes = Array.isArray(value.notes)
      ? value.notes.filter((note): note is MatchupNote => isObject(note) && typeof note.text === 'string' && isInfoClass(note.infoClass)).map((note) => ({
          id: typeof note.id === 'string' ? note.id : 'note',
          text: note.text,
          infoClass: note.infoClass,
          ...(typeof note.source === 'string' ? { source: note.source } : {}),
          ...(typeof note.version === 'string' ? { version: note.version } : {}),
          at: typeof note.at === 'number' ? note.at : 0,
        }))
      : []
    const dangerousMoves = Array.isArray(value.dangerousMoves)
      ? value.dangerousMoves.filter((move): move is DangerousMove => isObject(move) && typeof move.command === 'string' && isInfoClass(move.infoClass)).map((move) => ({
          id: typeof move.id === 'string' ? move.id : 'move',
          name: typeof move.name === 'string' ? move.name : '',
          command: move.command,
          properties: Array.isArray(move.properties) ? move.properties.filter((p): p is string => typeof p === 'string') : [],
          infoClass: move.infoClass,
          ...(typeof move.response === 'string' ? { response: move.response } : {}),
          ...(typeof move.source === 'string' ? { source: move.source } : {}),
          ...(typeof move.version === 'string' ? { version: move.version } : {}),
          at: typeof move.at === 'number' ? move.at : 0,
        }))
      : []
    records[id] = {
      id,
      ownCharacter: own,
      rivalCharacter: rival,
      difficulty: typeof value.difficulty === 'number' ? Math.min(5, Math.max(0, value.difficulty)) : 0,
      confidence: typeof value.confidence === 'number' ? Math.min(100, Math.max(0, value.confidence)) : 0,
      favorite: value.favorite === true,
      strategy: parseStrategy(value.strategy),
      dangerousMoves,
      notes,
      history: Array.isArray(value.history)
        ? value.history.filter((h): h is { at: number; text: string } => isObject(h) && typeof h.text === 'string').map((h) => ({ at: typeof h.at === 'number' ? h.at : 0, text: h.text }))
        : [],
      createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
      updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    }
  }
  return { version: MATCHUP_VERSION, records }
}
