import type { ThrowBreakKind } from './throws'

/**
 * F4.26 — Progreso del Throw Break Trainer (dato DEL USUARIO).
 *
 * Clave propia y versionada, independiente de:
 * - favoritos de combos y aprendidos (Rust),
 * - favoritos técnicos (`t8_frame_favorites`),
 * - progreso del Punishment Trainer (`t8_punishment_progress_v1`),
 * - preferencias generales (`user-prefs.json`).
 *
 * Un intento NO VERIFICABLE (la ruptura correcta se desconoce) se guarda pero
 * queda fuera de los porcentajes: no cuenta como acierto ni como error.
 */

export const THROW_PROGRESS_KEY = 't8_throw_break_progress_v1'
export const THROW_PROGRESS_VERSION = 1

export interface ThrowProgressEntry {
  attacker: string
  defender: string
  throwId: string
  /** Categoría de ruptura del agarre (para estadísticas por categoría). */
  kind: ThrowBreakKind
  /** Intentos verificables (acierto + error). */
  attempts: number
  hits: number
  misses: number
  /** Intentos sin respuesta verificable: se guardan pero no puntúan. */
  unverifiable: number
  lastAttempted?: ThrowBreakKind
  lastAt: number
}

export interface ThrowProgress {
  version: number
  entries: Record<string, ThrowProgressEntry>
}

export const emptyThrowProgress = (): ThrowProgress => ({ version: THROW_PROGRESS_VERSION, entries: {} })

/** Clave estable del ejercicio. */
export function throwKey(attacker: string, defender: string, throwId: string): string {
  return `${attacker}|${defender}|${throwId}`
}

const KINDS: ThrowBreakKind[] = ['1', '2', '1+2', 'special', 'unknown']

const isKind = (value: unknown): value is ThrowBreakKind =>
  typeof value === 'string' && (KINDS as string[]).includes(value)

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0

/**
 * Interpreta el progreso guardado de forma tolerante: JSON corrupto, otra
 * versión o entradas inválidas se descartan sin romper la vista.
 */
export function parseThrowProgress(raw: string | null): ThrowProgress {
  if (!raw) return emptyThrowProgress()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyThrowProgress()
  }
  if (typeof parsed !== 'object' || parsed === null) return emptyThrowProgress()
  const data = parsed as { version?: unknown; entries?: unknown }
  if (data.version !== THROW_PROGRESS_VERSION) return emptyThrowProgress()
  const entries: Record<string, ThrowProgressEntry> = {}
  if (typeof data.entries === 'object' && data.entries !== null) {
    for (const [key, value] of Object.entries(data.entries as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue
      const entry = value as Partial<ThrowProgressEntry>
      if (
        typeof entry.attacker !== 'string' ||
        typeof entry.defender !== 'string' ||
        typeof entry.throwId !== 'string' ||
        !isKind(entry.kind) ||
        !isCount(entry.attempts) ||
        !isCount(entry.hits) ||
        !isCount(entry.misses) ||
        !isCount(entry.unverifiable) ||
        entry.hits + entry.misses !== entry.attempts
      ) {
        continue
      }
      entries[key] = {
        attacker: entry.attacker,
        defender: entry.defender,
        throwId: entry.throwId,
        kind: entry.kind,
        attempts: entry.attempts,
        hits: entry.hits,
        misses: entry.misses,
        unverifiable: entry.unverifiable,
        lastAttempted: isKind(entry.lastAttempted) ? entry.lastAttempted : undefined,
        lastAt: typeof entry.lastAt === 'number' ? entry.lastAt : 0,
      }
    }
  }
  return { version: THROW_PROGRESS_VERSION, entries }
}

export interface ThrowAttemptInput {
  attacker: string
  defender: string
  throwId: string
  kind: ThrowBreakKind
  /** Lo que el usuario intentó (registro manual). */
  attempted: ThrowBreakKind
  /** Respuesta correcta verificada, o `null` si se desconoce. */
  correct: ThrowBreakKind | null
  now?: number
}

/** Registra un intento manual y devuelve el progreso actualizado. */
export function recordThrowAttempt(progress: ThrowProgress, input: ThrowAttemptInput): ThrowProgress {
  const key = throwKey(input.attacker, input.defender, input.throwId)
  const previous: ThrowProgressEntry = progress.entries[key] ?? {
    attacker: input.attacker,
    defender: input.defender,
    throwId: input.throwId,
    kind: input.kind,
    attempts: 0,
    hits: 0,
    misses: 0,
    unverifiable: 0,
    lastAt: 0,
  }
  const verifiable = input.correct !== null
  const hit = verifiable && input.attempted === input.correct
  return {
    version: THROW_PROGRESS_VERSION,
    entries: {
      ...progress.entries,
      [key]: {
        ...previous,
        kind: input.kind,
        attempts: previous.attempts + (verifiable ? 1 : 0),
        hits: previous.hits + (hit ? 1 : 0),
        misses: previous.misses + (verifiable && !hit ? 1 : 0),
        unverifiable: previous.unverifiable + (verifiable ? 0 : 1),
        lastAttempted: input.attempted,
        lastAt: input.now ?? Date.now(),
      },
    },
  }
}

export interface ThrowStats {
  /** Solo intentos verificables. */
  attempts: number
  hits: number
  misses: number
  unverifiable: number
  /** Porcentaje de acierto sobre verificables (0 sin intentos). */
  rate: number
}

/** Agrega entradas; los no verificables se informan aparte y no alteran `rate`. */
export function statsOf(entries: ThrowProgressEntry[]): ThrowStats {
  const attempts = entries.reduce((sum, entry) => sum + entry.attempts, 0)
  const hits = entries.reduce((sum, entry) => sum + entry.hits, 0)
  const misses = entries.reduce((sum, entry) => sum + entry.misses, 0)
  const unverifiable = entries.reduce((sum, entry) => sum + entry.unverifiable, 0)
  return { attempts, hits, misses, unverifiable, rate: attempts > 0 ? Math.round((hits / attempts) * 100) : 0 }
}

/** Estadísticas por categoría de ruptura. */
export function statsByKind(progress: ThrowProgress): Array<{ kind: ThrowBreakKind; stats: ThrowStats }> {
  const groups = new Map<ThrowBreakKind, ThrowProgressEntry[]>()
  for (const entry of Object.values(progress.entries)) {
    groups.set(entry.kind, [...(groups.get(entry.kind) ?? []), entry])
  }
  return KINDS.filter((kind) => groups.has(kind)).map((kind) => ({ kind, stats: statsOf(groups.get(kind)!) }))
}

/** Estadísticas por personaje atacante. */
export function statsByAttacker(progress: ThrowProgress): Array<{ attacker: string; stats: ThrowStats }> {
  const groups = new Map<string, ThrowProgressEntry[]>()
  for (const entry of Object.values(progress.entries)) {
    groups.set(entry.attacker, [...(groups.get(entry.attacker) ?? []), entry])
  }
  return [...groups.entries()].map(([attacker, entries]) => ({ attacker, stats: statsOf(entries) }))
}
