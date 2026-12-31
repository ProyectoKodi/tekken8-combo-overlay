import { CHARACTER_NAMES, CHARACTER_SLUGS } from '../types/combo.ts'
import type {
  CatalogVerificationStatus,
  DataSourceRef,
  HitLevel,
  MoveRecord,
} from './types'
import { packForCharacter } from './registry.ts'

export type { CatalogVerificationStatus }

/** Versión del formato de archivo/exportación aceptado por el importador. */
export const CATALOG_FORMAT_VERSION = 't8-catalog-v1'
/** Versión del almacén persistido en almacenamiento local. */
export const CATALOG_STORE_VERSION = 1

/** Registro de un conflicto entre fuentes para un campo concreto. */
export interface ConflictRecord {
  field: string
  /** id de la primera fuente (p. ej. "td-v1") */
  sourceA: string
  /** id de la segunda fuente (p. ej. "wavu-v1") */
  sourceB: string
  valueA: unknown
  valueB: unknown
  resolution: 'Pendiente' | 'Aceptada' | 'Rechazada'
}

/** Un movimiento técnico en el catálogo versionado (F4.40). */
export interface CatalogMove extends Omit<
  Partial<MoveRecord>,
  'id' | 'character' | 'command' | 'properties' | 'sourceId' | 'verificationStatus'
> {
  id: string
  character: string
  command: string
  properties: string[]
  sourceId: string
  verificationStatus: CatalogVerificationStatus
  /** Campos que tienen conflictos entre fuentes documentadas. */
  conflicts?: ConflictRecord[]
  /** Tags (heredados de TD: bbr, js, intr, chp, fs, etc.). */
  tags?: string[]
  /** RecuperaciónState, transitions, etc. */
  recoveryState?: string | null
  transitions?: string[]
}

/** Almacén local del catálogo importado, separado de los datos personales. */
export interface CatalogStore {
  version: number
  sources: DataSourceRef[]
  moves: CatalogMove[]
}

export type CatalogError = 'json' | 'version' | 'format'

export type CatalogImportResult =
  | {
      ok: true
      /** Movimientos nuevos aceptados. */
      added: number
      /** Duplicados idénticos omitidos (mismo id o clave semántica). */
      skipped: number
      /** Movimientos inválidos (personaje desconocido, comando vacío, no objeto). */
      rejected: number
      /** Conflictos nuevos detectados entre fuentes (no sobrescriben el dato previo). */
      conflicts: ConflictRecord[]
      store: CatalogStore
    }
  | { ok: false; error: CatalogError }

export const emptyCatalog = (): CatalogStore => ({
  version: CATALOG_STORE_VERSION,
  sources: [],
  moves: [],
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// --- Resolución de personajes ------------------------------------------------

const CHARACTER_BY_KEY = new Map<string, string>()
for (const name of CHARACTER_NAMES) {
  CHARACTER_BY_KEY.set(name.toLowerCase(), name)
  const slug = CHARACTER_SLUGS[name]
  if (slug) CHARACTER_BY_KEY.set(slug.toLowerCase(), name)
}

function normalizeCharacter(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return CHARACTER_BY_KEY.get(trimmed.toLowerCase())
}

// --- Normalización de campos -------------------------------------------------

const VALID_HIT_LEVELS: HitLevel[] = ['high', 'mid', 'low', 'special', 'throw']
const LETTER_HIT_LEVELS: Record<string, HitLevel> = { h: 'high', m: 'mid', l: 'low', t: 'throw' }

function hitLevelFromText(value: unknown): { hitLevel?: HitLevel; hitLevelText?: string } {
  if (typeof value !== 'string') return {}
  const text = value.trim()
  if (!text) return {}
  const lower = text.toLowerCase()
  if (/^[hmlt]!?$/.test(lower)) return { hitLevel: LETTER_HIT_LEVELS[lower[0]], hitLevelText: text }
  if ((VALID_HIT_LEVELS as string[]).includes(lower)) return { hitLevel: lower as HitLevel }
  return { hitLevelText: text }
}

function parseStartupFields(move: Record<string, unknown>): Pick<CatalogMove, 'startup' | 'startupText'> {
  const explicit = typeof move.startupText === 'string' ? move.startupText.trim() : ''
  const raw = move.startup
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 999) {
    return { startup: raw, ...(explicit ? { startupText: explicit } : {}) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return explicit ? { startupText: explicit } : {}
    const withI = /^i(\d+)$/i.exec(text)
    if (withI) return { startup: Number(withI[1]), startupText: explicit || text }
    if (/^\d+$/.test(text)) {
      const value = Number(text)
      if (value <= 999) return { startup: value, startupText: explicit || text }
    }
    return { startupText: explicit || text }
  }
  return explicit ? { startupText: explicit } : {}
}

function parseSignedField(
  raw: unknown,
  explicitText: unknown,
): { value?: number; text?: string } {
  const explicit = typeof explicitText === 'string' ? explicitText.trim() : ''
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= -999 && raw <= 999) {
    return { value: raw, ...(explicit ? { text: explicit } : {}) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return explicit ? { text: explicit } : {}
    if (/^[+-]?\d+$/.test(text)) {
      const value = Number(text)
      if (Number.isInteger(value) && value >= -999 && value <= 999) {
        return { value, text: explicit || text }
      }
    }
    return { text: explicit || text }
  }
  return explicit ? { text: explicit } : {}
}

function parseDamageFields(move: Record<string, unknown>): Pick<CatalogMove, 'damage' | 'damageText'> {
  const explicit = typeof move.damageText === 'string' ? move.damageText.trim() : ''
  const raw = move.damage
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 999) {
    return { damage: raw, ...(explicit ? { damageText: explicit } : {}) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return explicit ? { damageText: explicit } : {}
    if (/^\d+$/.test(text)) {
      const value = Number(text)
      if (value <= 999) return { damage: value, damageText: explicit || text }
    }
    return { damageText: explicit || text }
  }
  return explicit ? { damageText: explicit } : {}
}

function parseRecoveryFields(move: Record<string, unknown>): Pick<CatalogMove, 'recovery' | 'recoveryText'> {
  const explicit = typeof move.recoveryText === 'string' ? move.recoveryText.trim() : ''
  const raw = move.recovery
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 999) {
    return { recovery: raw, ...(explicit ? { recoveryText: explicit } : {}) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return explicit ? { recoveryText: explicit } : {}
    const withR = /^r(\d+)$/i.exec(text)
    if (withR) {
      const value = Number(withR[1])
      if (value <= 999) return { recovery: value, recoveryText: explicit || text }
    }
    if (/^\d+$/.test(text)) {
      const value = Number(text)
      if (value <= 999) return { recovery: value, recoveryText: explicit || text }
    }
    return { recoveryText: explicit || text }
  }
  return explicit ? { recoveryText: explicit } : {}
}

function parseProperties(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
  }
  return out
}

function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
  return out.length > 0 ? out : undefined
}

/**
 * Estado de verificación para movimientos que llegan de un JSON externo.
 * Un catálogo importado no puede acreditarse a sí mismo como `Verificado`:
 * solo se conservan `Fuente comunitaria` y `Pendiente`; cualquier intento de
 * declarar `Verificado` (o un valor desconocido) se degrada sin confiar en él.
 */
function normalizeVerificationStatus(value: unknown): CatalogVerificationStatus {
  if (value === 'Pendiente' || value === 'Verificado') return 'Pendiente'
  // 'Fuente comunitaria', 'Personal' u otro valor no acreditable quedan como comunitarios.
  return 'Fuente comunitaria'
}

/**
 * Estado de verificación al cargar el catálogo importado persistido.
 * Los estados `Verificado` heredados de versiones anteriores tampoco se
 * mantienen: el almacén del catálogo importado solo puede contener estados
 * comunitarios o pendientes. Los packs del proyecto no pasan por aquí.
 */
function normalizeStoredVerificationStatus(value: unknown): CatalogVerificationStatus {
  if (value === 'Pendiente' || value === 'Verificado') return 'Pendiente'
  return 'Fuente comunitaria'
}

function semanticKeyMove(move: { character: string; command: string; name?: string }): string {
  const norm = (value: string | undefined) =>
    (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  return `${norm(move.character)}\u0000${norm(move.command)}\u0000${norm(move.name)}`
}

function slugFor(character: string): string {
  return CHARACTER_SLUGS[character] ?? character.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function hashString(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

function generateCatalogId(character: string, command: string, name?: string): string {
  const key = semanticKeyMove({ character, command, name })
  return `cat-${slugFor(character)}-${hashString(key)}`
}

// --- Validación de sobre -----------------------------------------------------

function parseSource(value: unknown): DataSourceRef | undefined {
  if (!isRecord(value)) return undefined
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  const license = typeof value.license === 'string' ? value.license.trim() : ''
  const gameVersion = typeof value.gameVersion === 'string' ? value.gameVersion.trim() : ''
  if (!id || !name || !license || !gameVersion) return undefined
  const url = typeof value.url === 'string' && value.url.trim() ? value.url.trim() : undefined
  const licenseUrl = typeof value.licenseUrl === 'string' && value.licenseUrl.trim() ? value.licenseUrl.trim() : undefined
  const retrievedAt = typeof value.retrievedAt === 'string' && value.retrievedAt.trim() ? value.retrievedAt.trim() : undefined
  return {
    id,
    name,
    ...(url ? { url } : {}),
    license,
    ...(licenseUrl ? { licenseUrl } : {}),
    gameVersion,
    ...(retrievedAt ? { retrievedAt } : {}),
  }
}

// --- Importación -------------------------------------------------------------

const CONFLICT_FIELDS = [
  'command',
  'name',
  'startup',
  'startupText',
  'onBlock',
  'onBlockText',
  'onHit',
  'onHitText',
  'recovery',
  'recoveryText',
  'damage',
  'damageText',
  'hitLevel',
  'hitLevelText',
  'originalNotation',
] as const

function fieldConflicts(existing: CatalogMove, incoming: CatalogMove, sourceB: string): ConflictRecord[] {
  const sourceA = existing.sourceId
  const out: ConflictRecord[] = []
  for (const field of CONFLICT_FIELDS) {
    const valueA = existing[field]
    const valueB = incoming[field]
    if (valueA === undefined || valueA === null || valueB === undefined || valueB === null) continue
    if (valueA !== valueB) {
      out.push({
        field,
        sourceA,
        sourceB,
        valueA,
        valueB,
        resolution: 'Pendiente',
      })
    }
  }
  return out
}

function conflictAlreadyRecorded(existing: CatalogMove, conflict: ConflictRecord): boolean {
  return (existing.conflicts ?? []).some(
    (record) =>
      record.field === conflict.field &&
      record.sourceB === conflict.sourceB &&
      record.valueB === conflict.valueB,
  )
}

/**
 * Importa un catálogo `t8-catalog-v1` desde un string JSON.
 *
 * - Valida la versión y la procedencia de la fuente.
 * - Normaliza personajes (nombre canónico o slug) y campos de texto/número.
 * - Es idempotente: reimportar el mismo catálogo omite los duplicados.
 * - Detecta conflictos entre fuentes sin sobrescribir el dato previo y los
 *   marca como `Pendiente` hasta revisión.
 */
export function importCatalog(store: CatalogStore, raw: string): CatalogImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'json' }
  }
  if (!isRecord(parsed)) return { ok: false, error: 'format' }
  if (parsed.version !== CATALOG_FORMAT_VERSION) return { ok: false, error: 'version' }

  const source = parseSource(parsed.source)
  if (!source) return { ok: false, error: 'format' }
  if (!Array.isArray(parsed.moves)) return { ok: false, error: 'format' }

  const base = store && Array.isArray(store.moves)
    ? store
    : emptyCatalog()
  const sources: DataSourceRef[] = Array.isArray(base.sources)
    ? base.sources.map((item) => ({ ...item }))
    : []
  const moves: CatalogMove[] = base.moves.map((move) => ({
    ...move,
    ...(move.properties ? { properties: [...move.properties] } : { properties: [] }),
    ...(move.conflicts ? { conflicts: move.conflicts.map((item) => ({ ...item })) } : {}),
  }))
  const byId = new Map<string, CatalogMove>()
  const byKey = new Map<string, CatalogMove>()
  for (const move of moves) {
    byId.set(move.id, move)
    byKey.set(semanticKeyMove(move), move)
  }

  let added = 0
  let skipped = 0
  let rejected = 0
  let sourceUsed = false
  const conflicts: ConflictRecord[] = []

  for (const moveIn of parsed.moves) {
    if (!isRecord(moveIn)) {
      rejected += 1
      continue
    }
    const character = normalizeCharacter(moveIn.character)
    const command = typeof moveIn.command === 'string' ? moveIn.command.trim() : ''
    if (!character || !command) {
      rejected += 1
      continue
    }
    const name = typeof moveIn.name === 'string' && moveIn.name.trim() ? moveIn.name.trim() : undefined
    const startup = parseStartupFields(moveIn)
    const onBlock = parseSignedField(moveIn.onBlock, moveIn.onBlockText)
    const onHit = parseSignedField(moveIn.onHit, moveIn.onHitText)
    const damage = parseDamageFields(moveIn)
    const recovery = parseRecoveryFields(moveIn)

    let hitLevel: Pick<CatalogMove, 'hitLevel' | 'hitLevelText'> = {}
    const explicitHitText = typeof moveIn.hitLevelText === 'string' ? moveIn.hitLevelText.trim() : undefined
    if (moveIn.hitLevel !== undefined && moveIn.hitLevel !== null && moveIn.hitLevel !== '') {
      const fromRaw = hitLevelFromText(moveIn.hitLevel)
      hitLevel = {
        ...(fromRaw.hitLevel ? { hitLevel: fromRaw.hitLevel } : {}),
        ...(fromRaw.hitLevelText || explicitHitText ? { hitLevelText: explicitHitText || fromRaw.hitLevelText } : {}),
      }
    } else if (explicitHitText) {
      hitLevel = { hitLevelText: explicitHitText }
    }

    const rawId = typeof moveIn.id === 'string' && moveIn.id.trim() ? moveIn.id.trim() : undefined
    const originalNotation = typeof moveIn.originalNotation === 'string' && moveIn.originalNotation.trim()
      ? moveIn.originalNotation.trim()
      : undefined
    const tags = parseStringArray(moveIn.tags)
    const recoveryState = typeof moveIn.recoveryState === 'string'
      ? moveIn.recoveryState
      : moveIn.recoveryState === null
        ? null
        : undefined
    const transitions = parseStringArray(moveIn.transitions)

    const incoming: CatalogMove = {
      ...(rawId ? { id: rawId } : { id: '' }),
      character,
      ...(name ? { name } : {}),
      command,
      ...startup,
      ...(onBlock.value !== undefined ? { onBlock: onBlock.value } : {}),
      ...(onBlock.text ? { onBlockText: onBlock.text } : {}),
      ...(onHit.value !== undefined ? { onHit: onHit.value } : {}),
      ...(onHit.text ? { onHitText: onHit.text } : {}),
      ...(recovery.recovery !== undefined ? { recovery: recovery.recovery } : {}),
      ...(recovery.recoveryText ? { recoveryText: recovery.recoveryText } : {}),
      ...(damage.damage !== undefined ? { damage: damage.damage } : {}),
      ...(damage.damageText ? { damageText: damage.damageText } : {}),
      ...hitLevel,
      ...(originalNotation ? { originalNotation } : {}),
      verificationStatus: normalizeVerificationStatus(moveIn.verificationStatus),
      properties: parseProperties(moveIn.properties),
      sourceId: source.id,
      ...(tags ? { tags } : {}),
      ...(recoveryState !== undefined ? { recoveryState } : {}),
      ...(transitions ? { transitions } : {}),
    }

    const key = semanticKeyMove(incoming)
    const byIdMatch = rawId ? byId.get(rawId) : undefined
    const byKeyMatch = byKey.get(key)
    let matched: CatalogMove | undefined
    if (byIdMatch && byKeyMatch && byIdMatch.id !== byKeyMatch.id) {
      // Id y clave semántica apuntan a movimientos distintos: no se adivina.
      skipped += 1
      continue
    }
    matched = byIdMatch ?? byKeyMatch

    if (matched) {
      const detected = fieldConflicts(matched, incoming, source.id)
      if (detected.length > 0) {
        const fresh = detected.filter((item) => !conflictAlreadyRecorded(matched, item))
        if (fresh.length === 0) {
          skipped += 1
          continue
        }
        matched.conflicts = [...(matched.conflicts ?? []), ...fresh]
        matched.verificationStatus = 'Pendiente'
        conflicts.push(...fresh)
        sourceUsed = true
        continue
      }
      skipped += 1
      continue
    }

    if (!incoming.id) {
      let generated = generateCatalogId(character, command, name)
      let suffix = 2
      while (byId.has(generated)) {
        generated = `${generateCatalogId(character, command, name)}-${suffix}`
        suffix += 1
      }
      incoming.id = generated
    } else if (byId.has(incoming.id)) {
      // Colisión de id con otro movimiento ya existente que no comparte clave.
      skipped += 1
      continue
    }

    moves.push(incoming)
    byId.set(incoming.id, incoming)
    byKey.set(key, incoming)
    added += 1
    sourceUsed = true
  }

  if (sourceUsed && !sources.some((item) => item.id === source.id)) {
    sources.push(source)
  }

  return {
    ok: true,
    added,
    skipped,
    rejected,
    conflicts,
    store: {
      version: CATALOG_STORE_VERSION,
      sources,
      moves,
    },
  }
}

// --- Serialización y resolución ---------------------------------------------

/** Serializa el catálogo a JSON para persistencia o exportación. */
export function serializeCatalog(store: CatalogStore): string {
  return JSON.stringify(store)
}

/** Parsea un catálogo serializado; tolera datos corruptos u otra versión. */
export function parseCatalog(raw: string | null | undefined): CatalogStore {
  if (!raw) return emptyCatalog()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyCatalog()
  }
  if (!isRecord(parsed)) return emptyCatalog()
  if (parsed.version !== CATALOG_STORE_VERSION) return emptyCatalog()
  if (!Array.isArray(parsed.sources) || !Array.isArray(parsed.moves)) return emptyCatalog()

  const sources: DataSourceRef[] = []
  const sourceIds = new Set<string>()
  for (const item of parsed.sources) {
    const source = parseSource(item)
    if (!source || sourceIds.has(source.id)) continue
    sourceIds.add(source.id)
    sources.push(source)
  }

  const moves: CatalogMove[] = []
  const ids = new Set<string>()
  for (const item of parsed.moves) {
    if (!isRecord(item)) continue
    if (typeof item.id !== 'string' || !item.id || ids.has(item.id)) continue
    if (typeof item.character !== 'string' || typeof item.command !== 'string') continue
    if (typeof item.sourceId !== 'string' || typeof item.verificationStatus !== 'string') continue
    ids.add(item.id)
    moves.push({
      ...(item as unknown as CatalogMove),
      verificationStatus: normalizeStoredVerificationStatus(item.verificationStatus),
      properties: parseProperties(item.properties),
    })
  }
  return { version: CATALOG_STORE_VERSION, sources, moves }
}

function catalogMoveToRecord(move: CatalogMove): MoveRecord {
  return {
    id: move.id,
    character: move.character,
    ...(move.name ? { name: move.name } : {}),
    command: move.command,
    ...(move.startup !== undefined ? { startup: move.startup } : {}),
    ...(move.startupText ? { startupText: move.startupText } : {}),
    ...(move.onBlock !== undefined ? { onBlock: move.onBlock } : {}),
    ...(move.onBlockText ? { onBlockText: move.onBlockText } : {}),
    ...(move.onHit !== undefined ? { onHit: move.onHit } : {}),
    ...(move.onHitText ? { onHitText: move.onHitText } : {}),
    ...(move.recovery !== undefined ? { recovery: move.recovery } : {}),
    ...(move.recoveryText ? { recoveryText: move.recoveryText } : {}),
    ...(move.damage !== undefined ? { damage: move.damage } : {}),
    ...(move.damageText ? { damageText: move.damageText } : {}),
    ...(move.hitLevel ? { hitLevel: move.hitLevel } : {}),
    ...(move.hitLevelText ? { hitLevelText: move.hitLevelText } : {}),
    ...(move.originalNotation ? { originalNotation: move.originalNotation } : {}),
    ...(move.verificationStatus ? { verificationStatus: move.verificationStatus } : {}),
    properties: [...move.properties],
    sourceId: move.sourceId,
  }
}

/**
 * Movimientos disponibles para un personaje: primero los packs verificados del
 * registro y después los importados en el catálogo, sin pisar los verificados.
 */
export function movesForCharacter(character: string, store: CatalogStore = emptyCatalog()): MoveRecord[] {
  const pack = packForCharacter(character)
  const verified = pack?.moves ?? []
  const verifiedIds = new Set(verified.map((move) => move.id))
  const verifiedKeys = new Set(verified.map((move) => semanticKeyMove(move)))
  const imported = store.moves
    .filter((move) => move.character === character)
    .filter((move) => !verifiedIds.has(move.id) && !verifiedKeys.has(semanticKeyMove(move)))
    .map(catalogMoveToRecord)
  return [...verified, ...imported]
}

/** Procedencia de un movimiento: pack verificado, catálogo importado o local (sin fuente). */
export function sourceForMove(
  move: Pick<MoveRecord, 'character' | 'sourceId'>,
  store: CatalogStore = emptyCatalog(),
): DataSourceRef | undefined {
  if (!move.sourceId || move.sourceId === 'local') return undefined
  const pack = packForCharacter(move.character)
  const fromPack = pack?.sources.find((source) => source.id === move.sourceId)
  if (fromPack) return fromPack
  return store.sources.find((source) => source.id === move.sourceId)
}

/** Compatibilidad: convierte un movimiento a `CatalogMove` con estado explícito. */
export function mapMoveToCatalogMove(
  move: MoveRecord,
  status: CatalogVerificationStatus = 'Fuente comunitaria',
): CatalogMove {
  return {
    ...move,
    properties: [...move.properties],
    verificationStatus: status,
  }
}
