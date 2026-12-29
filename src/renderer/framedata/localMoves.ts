import type { HitLevel, MoveRecord } from './types'
import {
  cleanText,
  isKnownCharacter,
  isRecord,
  limitedText,
  optionalText,
  parseOptionalInteger,
  parseProperties,
  parseStoredJson,
  type OptionalIntegerInput,
} from './localStore.ts'

/**
 * F4.39 — Movimientos locales introducidos por el usuario (Frame Data Explorer).
 *
 * Son datos PERSONALES, no verificados: no sustituyen ni ensucian el registro
 * vacío de paquetes con fuente (`registry.ts`). Se guardan en su propia clave
 * versionada y la interfaz los marca siempre como «Local». Los campos que el
 * usuario no rellena quedan ausentes: nunca se rellenan con 0.
 */

export const LOCAL_MOVES_KEY = 't8_framedata_local_v1'
export const LOCAL_MOVES_VERSION = 1
/** `sourceId` con el que se convierten a `MoveRecord` para reutilizar filtros. */
export const LOCAL_SOURCE_ID = 'local'

export const HIT_LEVELS: HitLevel[] = ['high', 'mid', 'low', 'special', 'throw']

export interface LocalMove {
  id: string
  character: string
  name?: string
  command: string
  startup?: number
  onBlock?: number
  onHit?: number
  recovery?: number
  damage?: number
  hitLevel?: HitLevel
  properties: string[]
  updatedAt: number
}

export interface LocalMoveStore {
  version: number
  moves: LocalMove[]
}

export const emptyLocalMoves = (): LocalMoveStore => ({ version: LOCAL_MOVES_VERSION, moves: [] })

export type LocalMoveError =
  | 'character'
  | 'command'
  | 'startup'
  | 'onBlock'
  | 'onHit'
  | 'recovery'
  | 'damage'
  | 'hitLevel'
  | 'duplicate'
  | 'not_found'

export interface LocalMoveInput {
  id?: string
  character: string
  name?: string
  command: string
  startup?: OptionalIntegerInput
  onBlock?: OptionalIntegerInput
  onHit?: OptionalIntegerInput
  recovery?: OptionalIntegerInput
  damage?: OptionalIntegerInput
  hitLevel?: HitLevel | '' | null
  properties?: string[] | string
  updatedAt?: number
}

export type LocalMoveResult =
  | { ok: true; store: LocalMoveStore; move: LocalMove }
  | { ok: false; errors: LocalMoveError[] }

let sequence = 0

function newLocalMoveId(): string {
  sequence += 1
  return `lm-${Date.now().toString(36)}-${sequence.toString(36)}`
}

function semanticKey(move: Pick<LocalMove, 'character' | 'command' | 'name'>): string {
  return `${move.character.toLowerCase()}\u0000${move.command.toLowerCase()}\u0000${(move.name ?? '').toLowerCase()}`
}

type NormalizedMove = Omit<LocalMove, 'id' | 'updatedAt'>

function normalizeInput(input: LocalMoveInput): { ok: true; value: NormalizedMove } | { ok: false; errors: LocalMoveError[] } {
  const errors: LocalMoveError[] = []
  const character = cleanText(input.character)
  if (!isKnownCharacter(character)) errors.push('character')
  const command = cleanText(input.command)
  if (!command || command.length > 120) errors.push('command')

  const num = (value: OptionalIntegerInput, min: number, max: number, field: LocalMoveError): number | undefined => {
    const parsed = parseOptionalInteger(value, min, max)
    if (!parsed.ok) {
      errors.push(field)
      return undefined
    }
    return parsed.value
  }

  const startup = num(input.startup, 0, 999, 'startup')
  const onBlock = num(input.onBlock, -999, 999, 'onBlock')
  const onHit = num(input.onHit, -999, 999, 'onHit')
  const recovery = num(input.recovery, 0, 999, 'recovery')
  const damage = num(input.damage, 0, 999, 'damage')

  let hitLevel: HitLevel | undefined
  if (input.hitLevel !== undefined && input.hitLevel !== null && input.hitLevel !== '') {
    if (!HIT_LEVELS.includes(input.hitLevel)) errors.push('hitLevel')
    else hitLevel = input.hitLevel
  }

  if (errors.length > 0) return { ok: false, errors }
  return {
    ok: true,
    value: {
      character,
      ...(optionalText(input.name) ? { name: limitedText(input.name, 80) } : {}),
      command: limitedText(input.command, 120) ?? command,
      ...(startup !== undefined ? { startup } : {}),
      ...(onBlock !== undefined ? { onBlock } : {}),
      ...(onHit !== undefined ? { onHit } : {}),
      ...(recovery !== undefined ? { recovery } : {}),
      ...(damage !== undefined ? { damage } : {}),
      ...(hitLevel ? { hitLevel } : {}),
      properties: parseProperties(input.properties),
    },
  }
}

/** Crea o actualiza un movimiento local. Valida sin inventar valores ausentes. */
export function upsertLocalMove(
  store: LocalMoveStore,
  input: LocalMoveInput,
  now: number = Date.now(),
): LocalMoveResult {
  const normalized = normalizeInput(input)
  if (!normalized.ok) return normalized

  const existing = input.id ? store.moves.find((move) => move.id === input.id) : undefined
  if (input.id && !existing) return { ok: false, errors: ['not_found'] }

  const duplicate = store.moves.some(
    (move) => move.id !== existing?.id && semanticKey(move) === semanticKey(normalized.value),
  )
  if (duplicate) return { ok: false, errors: ['duplicate'] }

  let id = existing?.id ?? cleanText(input.id)
  if (!id) {
    id = newLocalMoveId()
    while (store.moves.some((move) => move.id === id)) id = newLocalMoveId()
  }

  const move: LocalMove = {
    ...normalized.value,
    id,
    updatedAt: existing ? now : typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) ? input.updatedAt : now,
  }
  const moves = existing
    ? store.moves.map((item) => (item.id === existing.id ? move : item))
    : [...store.moves, move]
  return { ok: true, store: { version: LOCAL_MOVES_VERSION, moves }, move }
}

/** Elimina un movimiento local por id. */
export function removeLocalMove(store: LocalMoveStore, id: string): LocalMoveStore {
  return { version: LOCAL_MOVES_VERSION, moves: store.moves.filter((move) => move.id !== id) }
}

/** Movimientos locales de un personaje (cualquier personaje conocido). */
export function localMovesForCharacter(store: LocalMoveStore, character: string): LocalMove[] {
  return store.moves.filter((move) => move.character === character)
}

/** Convierte un registro local a `MoveRecord` para reutilizar filtros y lógica. */
export function localMoveToRecord(move: LocalMove): MoveRecord {
  return {
    id: move.id,
    character: move.character,
    ...(move.name ? { name: move.name } : {}),
    command: move.command,
    ...(move.startup !== undefined ? { startup: move.startup } : {}),
    ...(move.onBlock !== undefined ? { onBlock: move.onBlock } : {}),
    ...(move.onHit !== undefined ? { onHit: move.onHit } : {}),
    ...(move.recovery !== undefined ? { recovery: move.recovery } : {}),
    ...(move.damage !== undefined ? { damage: move.damage } : {}),
    ...(move.hitLevel ? { hitLevel: move.hitLevel } : {}),
    properties: [...move.properties],
    sourceId: LOCAL_SOURCE_ID,
  }
}

export function localRecordsForCharacter(store: LocalMoveStore, character: string): MoveRecord[] {
  return localMovesForCharacter(store, character).map(localMoveToRecord)
}

export function isLocalMoveRecord(move: Pick<MoveRecord, 'sourceId'>): boolean {
  return move.sourceId === LOCAL_SOURCE_ID
}

/** Interpreta el almacén guardado de forma tolerante. */
export function parseLocalMoves(raw: string | null): LocalMoveStore {
  const parsed = parseStoredJson(raw)
  if (!isRecord(parsed) || parsed.version !== LOCAL_MOVES_VERSION || !Array.isArray(parsed.moves)) {
    return emptyLocalMoves()
  }
  const moves: LocalMove[] = []
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const item of parsed.moves) {
    if (!isRecord(item)) continue
    const id = cleanText(item.id)
    const character = cleanText(item.character)
    const command = cleanText(item.command)
    if (!id || ids.has(id) || !isKnownCharacter(character) || !command || command.length > 120) continue
    const name = limitedText(item.name, 80)
    const key = semanticKey({ character, command: command.slice(0, 120), ...(name ? { name } : {}) })
    if (keys.has(key)) continue

    const pick = (field: string, min: number, max: number): number | undefined => {
      const value = item[field]
      if (typeof value !== 'number') return undefined
      const parsedNumber = parseOptionalInteger(value, min, max)
      return parsedNumber.ok ? parsedNumber.value : undefined
    }
    const startup = pick('startup', 0, 999)
    const onBlock = pick('onBlock', -999, 999)
    const onHit = pick('onHit', -999, 999)
    const recovery = pick('recovery', 0, 999)
    const damage = pick('damage', 0, 999)
    const hitLevel = typeof item.hitLevel === 'string' && HIT_LEVELS.includes(item.hitLevel as HitLevel)
      ? (item.hitLevel as HitLevel)
      : undefined

    ids.add(id)
    keys.add(key)
    moves.push({
      id,
      character,
      ...(name ? { name } : {}),
      command: command.slice(0, 120),
      ...(startup !== undefined ? { startup } : {}),
      ...(onBlock !== undefined ? { onBlock } : {}),
      ...(onHit !== undefined ? { onHit } : {}),
      ...(recovery !== undefined ? { recovery } : {}),
      ...(damage !== undefined ? { damage } : {}),
      ...(hitLevel ? { hitLevel } : {}),
      properties: parseProperties(item.properties),
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
    })
  }
  return { version: LOCAL_MOVES_VERSION, moves }
}

export function serializeLocalMoves(store: LocalMoveStore): string {
  return JSON.stringify(store)
}

export type LocalMoveImportResult =
  | { ok: true; store: LocalMoveStore; added: number; skipped: number; invalid: number }
  | { ok: false; error: 'json' | 'format' | 'version' }

/**
 * Importa movimientos locales desde JSON (`{ version, moves }` o un array).
 * Se validan uno a uno, los inválidos se informan y los duplicados se omiten
 * para que importar dos veces el mismo archivo no cree registros repetidos.
 */
export function importLocalMoves(store: LocalMoveStore, raw: string, now: number = Date.now()): LocalMoveImportResult {
  const parsed = parseStoredJson(raw)
  if (parsed === undefined) return { ok: false, error: 'json' }

  let list: unknown[]
  if (Array.isArray(parsed)) {
    list = parsed
  } else if (isRecord(parsed) && Array.isArray(parsed.moves)) {
    if (parsed.version !== undefined && parsed.version !== LOCAL_MOVES_VERSION) return { ok: false, error: 'version' }
    list = parsed.moves
  } else {
    return { ok: false, error: 'format' }
  }

  let current: LocalMoveStore = {
    version: LOCAL_MOVES_VERSION,
    moves: store.moves.map((move) => ({ ...move, properties: [...move.properties] })),
  }
  const keys = new Set(current.moves.map((move) => semanticKey(move)))
  const ids = new Set(current.moves.map((move) => move.id))
  let added = 0
  let skipped = 0
  let invalid = 0

  for (const item of list) {
    if (!isRecord(item)) {
      invalid += 1
      continue
    }
    const normalized = normalizeInput({
      character: typeof item.character === 'string' ? item.character : '',
      command: typeof item.command === 'string' ? item.command : '',
      name: typeof item.name === 'string' ? item.name : undefined,
      startup: item.startup as OptionalIntegerInput,
      onBlock: item.onBlock as OptionalIntegerInput,
      onHit: item.onHit as OptionalIntegerInput,
      recovery: item.recovery as OptionalIntegerInput,
      damage: item.damage as OptionalIntegerInput,
      hitLevel: item.hitLevel as HitLevel | '' | null | undefined,
      properties: item.properties as string[] | string | undefined,
    })
    if (!normalized.ok) {
      invalid += 1
      continue
    }
    const key = semanticKey(normalized.value)
    if (keys.has(key)) {
      skipped += 1
      continue
    }
    let id = cleanText(item.id)
    if (!id || ids.has(id)) {
      id = newLocalMoveId()
      while (ids.has(id)) id = newLocalMoveId()
    }
    ids.add(id)
    keys.add(key)
    const updatedAt = typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : now
    current = {
      version: LOCAL_MOVES_VERSION,
      moves: [...current.moves, { ...normalized.value, id, updatedAt }],
    }
    added += 1
  }

  return { ok: true, store: current, added, skipped, invalid }
}
