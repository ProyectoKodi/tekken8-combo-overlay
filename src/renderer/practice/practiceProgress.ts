/**
 * F5.3 — Progreso, ejercicios y sesiones de la tira de práctica.
 *
 * Datos PERSONALES del usuario: viven en una clave propia y versionada de
 * localStorage (`t8_practice_progress_v1`), separada de:
 * - `practiceStats` de `user-prefs.json` (tiempo diario y racha, sin migrar),
 * - favoritos técnicos (`t8_frame_favorites`),
 * - ejercicios/progreso de Punishment (`t8_punishment_exercises_v1`,
 *   `t8_punishment_progress_v1`),
 * - Matchup (`t8_matchup_database_v1`) y catálogo (`t8_frame_catalog_v1`).
 *
 * La lectura es tolerante: JSON corrupto, versión desconocida o entradas
 * incompletas se descartan sin lanzar ni borrar claves ajenas.
 */

export const PRACTICE_PROGRESS_KEY = 't8_practice_progress_v1'
export const PRACTICE_PROGRESS_VERSION = 1

const MAX_SESSIONS = 100
const MAX_ATTEMPT_IDS = 500
const MAX_ID = 200
const MAX_CHARACTER = 80
const MAX_NOTATION = 500

export interface PracticeExerciseStats {
  character: string
  exerciseId: string
  notation?: string
  attempts: number
  hits: number
  /** Epoch ms del último intento registrado. */
  lastAt: number
}

export type PracticeSessionStatus = 'active' | 'completed' | 'abandoned'

export interface PracticeSession {
  id: string
  character: string
  exerciseId: string
  notation?: string
  startedAt: number
  endedAt?: number
  status: PracticeSessionStatus
  attempts: number
  hits: number
  /** Identificadores de intento ya contabilizados (protección contra doble registro). */
  attemptIds: string[]
}

export interface PracticeProgress {
  version: number
  exercises: Record<string, PracticeExerciseStats>
  sessions: PracticeSession[]
}

export interface PracticeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface PracticeAttemptLike {
  attempts: number
  hits: number
}

export type PracticeError =
  | 'invalid_character'
  | 'invalid_exercise'
  | 'invalid_attempt'
  | 'no_active_session'

export interface BeginPracticeInput {
  character: string
  exerciseId: string
  notation?: string
}

export interface BeginPracticeOptions {
  now?: number
  id?: string
}

export type BeginPracticeResult =
  | { ok: true; progress: PracticeProgress; session: PracticeSession; created: boolean }
  | { ok: false; error: PracticeError }

export type RecordAttemptResult =
  | {
      ok: true
      progress: PracticeProgress
      session: PracticeSession
      entry: PracticeExerciseStats | undefined
      duplicate: boolean
    }
  | { ok: false; error: PracticeError }

export type EndPracticeResult =
  | { ok: true; progress: PracticeProgress; session: PracticeSession; changed: boolean }
  | { ok: false; error: PracticeError }

export const emptyPracticeProgress = (): PracticeProgress => ({
  version: PRACTICE_PROGRESS_VERSION,
  exercises: {},
  sessions: [],
})

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function normalizeCharacter(value: string): string {
  return value.trim().toLowerCase()
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isStatus(value: unknown): value is PracticeSessionStatus {
  return value === 'active' || value === 'completed' || value === 'abandoned'
}

function hasNotation(notation: string): boolean {
  return notation.length > 0
}

/** Clave estable de ejercicio: personaje normalizado + identificador de combo. */
export function practiceExerciseKey(character: string, exerciseId: string): string {
  return `${cleanText(character, MAX_CHARACTER).toLowerCase()}::${cleanText(exerciseId, MAX_ID)}`
}

/** Porcentaje de acierto; 0 si no hay intentos (nunca NaN). */
export function hitRate(entry: PracticeAttemptLike | undefined): number {
  if (!entry || entry.attempts <= 0) return 0
  return Math.round((entry.hits / entry.attempts) * 100)
}

export function activePracticeSession(
  progress: PracticeProgress,
  character?: string,
  exerciseId?: string,
): PracticeSession | undefined {
  const wantedCharacter = character === undefined ? undefined : normalizeCharacter(character)
  const wantedExercise = exerciseId === undefined ? undefined : exerciseId.trim()
  return progress.sessions.find((session) =>
    session.status === 'active' &&
    (wantedCharacter === undefined || normalizeCharacter(session.character) === wantedCharacter) &&
    (wantedExercise === undefined || session.exerciseId === wantedExercise),
  )
}

let sessionSequence = 0

function newSessionId(now: number, used: Set<string>): string {
  let id = ''
  do {
    sessionSequence += 1
    id = `ps-${now.toString(36)}-${sessionSequence.toString(36)}`
  } while (used.has(id))
  return id
}

/**
 * Abre una sesión activa para un combo. Si ya hay una activa para el mismo
 * personaje/combo, la reutiliza (recuperación); si es de otro, la marca como
 * abandonada sin borrar sus intentos.
 */
export function beginPracticeSession(
  progress: PracticeProgress,
  input: BeginPracticeInput,
  options: BeginPracticeOptions = {},
): BeginPracticeResult {
  const now = options.now ?? Date.now()
  const character = cleanText(input.character, MAX_CHARACTER)
  const exerciseId = cleanText(input.exerciseId, MAX_ID)
  const notation = cleanText(input.notation, MAX_NOTATION)
  if (!character) return { ok: false, error: 'invalid_character' }
  if (!exerciseId) return { ok: false, error: 'invalid_exercise' }

  const active = activePracticeSession(progress, character, exerciseId)
  if (active) {
    return { ok: true, progress, session: active, created: false }
  }

  const abandoned = progress.sessions.map((session) =>
    session.status === 'active'
      ? { ...session, status: 'abandoned' as const, endedAt: now }
      : session,
  )
  const usedIds = new Set(abandoned.map((session) => session.id))
  const requestedId = cleanText(options.id, MAX_ID)
  const id = requestedId && !usedIds.has(requestedId) ? requestedId : newSessionId(now, usedIds)
  const session: PracticeSession = {
    id,
    character,
    exerciseId,
    ...(hasNotation(notation) ? { notation } : {}),
    startedAt: now,
    status: 'active',
    attempts: 0,
    hits: 0,
    attemptIds: [],
  }
  const sessions = [...abandoned, session].slice(-MAX_SESSIONS)
  return {
    ok: true,
    progress: { ...progress, sessions },
    session,
    created: true,
  }
}

/**
 * Registra un intento en una sesión activa. `attemptId` hace la operación
 * idempotente: repetir el mismo intento no suma otra vez.
 */
export function recordPracticeAttempt(
  progress: PracticeProgress,
  sessionId: string,
  attemptId: string,
  success: boolean,
  now: number = Date.now(),
): RecordAttemptResult {
  const id = cleanText(sessionId, MAX_ID)
  const attempt = cleanText(attemptId, MAX_ID)
  if (!attempt) return { ok: false, error: 'invalid_attempt' }
  const index = progress.sessions.findIndex((session) => session.id === id && session.status === 'active')
  if (index < 0) return { ok: false, error: 'no_active_session' }

  const session = progress.sessions[index]
  const key = practiceExerciseKey(session.character, session.exerciseId)
  if (session.attemptIds.includes(attempt)) {
    return {
      ok: true,
      progress,
      session,
      entry: progress.exercises[key],
      duplicate: true,
    }
  }

  const nextSession: PracticeSession = {
    ...session,
    attempts: session.attempts + 1,
    hits: session.hits + (success ? 1 : 0),
    attemptIds: [...session.attemptIds, attempt].slice(-MAX_ATTEMPT_IDS),
  }
  const previous = progress.exercises[key]
  const notation = previous?.notation ?? session.notation
  const entry: PracticeExerciseStats = {
    character: session.character,
    exerciseId: session.exerciseId,
    ...(notation ? { notation } : {}),
    attempts: (previous?.attempts ?? 0) + 1,
    hits: (previous?.hits ?? 0) + (success ? 1 : 0),
    lastAt: now,
  }
  const sessions = progress.sessions.map((item, itemIndex) =>
    itemIndex === index ? nextSession : item,
  )
  return {
    ok: true,
    progress: {
      ...progress,
      exercises: { ...progress.exercises, [key]: entry },
      sessions,
    },
    session: nextSession,
    entry,
    duplicate: false,
  }
}

function endPracticeSession(
  progress: PracticeProgress,
  sessionId: string,
  status: 'completed' | 'abandoned',
  now: number,
): EndPracticeResult {
  const id = cleanText(sessionId, MAX_ID)
  const index = progress.sessions.findIndex((session) => session.id === id)
  if (index < 0) return { ok: false, error: 'no_active_session' }
  const session = progress.sessions[index]
  if (session.status !== 'active') {
    return { ok: true, progress, session, changed: false }
  }
  const ended: PracticeSession = { ...session, status, endedAt: now }
  const sessions = progress.sessions.map((item, itemIndex) =>
    itemIndex === index ? ended : item,
  )
  return {
    ok: true,
    progress: { ...progress, sessions },
    session: ended,
    changed: true,
  }
}

export function completePracticeSession(
  progress: PracticeProgress,
  sessionId: string,
  now: number = Date.now(),
): EndPracticeResult {
  return endPracticeSession(progress, sessionId, 'completed', now)
}

export function abandonPracticeSession(
  progress: PracticeProgress,
  sessionId: string,
  now: number = Date.now(),
): EndPracticeResult {
  return endPracticeSession(progress, sessionId, 'abandoned', now)
}

export function totalsForExercise(
  progress: PracticeProgress,
  character: string,
  exerciseId: string,
): { attempts: number; hits: number } {
  const entry = progress.exercises[practiceExerciseKey(character, exerciseId)]
  return entry
    ? { attempts: entry.attempts, hits: entry.hits }
    : { attempts: 0, hits: 0 }
}

export function totalsForCharacter(
  progress: PracticeProgress,
  character: string,
): { attempts: number; hits: number } {
  const wanted = normalizeCharacter(character)
  let attempts = 0
  let hits = 0
  for (const entry of Object.values(progress.exercises)) {
    if (normalizeCharacter(entry.character) !== wanted) continue
    attempts += entry.attempts
    hits += entry.hits
  }
  return { attempts, hits }
}

/** Resumen de práctica por personaje, del que más intentos tiene al que menos. */
export function practiceStatsByCharacter(progress: PracticeProgress): { character: string; attempts: number; hits: number; rate: number }[] {
  const byChar = new Map<string, { character: string; attempts: number; hits: number }>()
  for (const entry of Object.values(progress.exercises)) {
    const key = normalizeCharacter(entry.character)
    const row = byChar.get(key) ?? { character: entry.character, attempts: 0, hits: 0 }
    row.attempts += entry.attempts
    row.hits += entry.hits
    byChar.set(key, row)
  }
  return [...byChar.values()]
    .filter((row) => row.attempts > 0)
    .map((row) => ({ ...row, rate: hitRate(row) }))
    .sort((a, b) => b.attempts - a.attempts || a.character.localeCompare(b.character))
}

export function practiceTotals(progress: PracticeProgress): { attempts: number; hits: number } {
  let attempts = 0
  let hits = 0
  for (const entry of Object.values(progress.exercises)) {
    attempts += entry.attempts
    hits += entry.hits
  }
  return { attempts, hits }
}

/** Interpreta el almacén guardado de forma tolerante. */
export function parsePracticeProgress(raw: string | null): PracticeProgress {
  if (!raw) return emptyPracticeProgress()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyPracticeProgress()
  }
  if (!isPlainObject(parsed) || parsed.version !== PRACTICE_PROGRESS_VERSION) {
    return emptyPracticeProgress()
  }

  const exercises: Record<string, PracticeExerciseStats> = {}
  if (isPlainObject(parsed.exercises)) {
    for (const value of Object.values(parsed.exercises)) {
      if (!isPlainObject(value)) continue
      const character = cleanText(value.character, MAX_CHARACTER)
      const exerciseId = cleanText(value.exerciseId, MAX_ID)
      const attempts = value.attempts
      const hits = value.hits
      if (
        !character || !exerciseId ||
        !isCount(attempts) || !isCount(hits) || hits > attempts
      ) {
        continue
      }
      const notation = cleanText(value.notation, MAX_NOTATION)
      const lastAt = typeof value.lastAt === 'number' && Number.isFinite(value.lastAt) && value.lastAt >= 0
        ? value.lastAt
        : 0
      exercises[practiceExerciseKey(character, exerciseId)] = {
        character,
        exerciseId,
        ...(hasNotation(notation) ? { notation } : {}),
        attempts,
        hits,
        lastAt,
      }
    }
  }

  const sessions: PracticeSession[] = []
  const seenIds = new Set<string>()
  if (Array.isArray(parsed.sessions)) {
    for (const value of parsed.sessions) {
      if (!isPlainObject(value)) continue
      const id = cleanText(value.id, MAX_ID)
      const character = cleanText(value.character, MAX_CHARACTER)
      const exerciseId = cleanText(value.exerciseId, MAX_ID)
      const status = value.status
      const attempts = value.attempts
      const hits = value.hits
      const startedAt = value.startedAt
      if (
        !id || seenIds.has(id) || !character || !exerciseId || !isStatus(status) ||
        !isCount(attempts) || !isCount(hits) || hits > attempts ||
        typeof startedAt !== 'number' || !Number.isFinite(startedAt)
      ) {
        continue
      }
      const notation = cleanText(value.notation, MAX_NOTATION)
      const endedAt = typeof value.endedAt === 'number' && Number.isFinite(value.endedAt)
        ? value.endedAt
        : undefined
      const attemptIds: string[] = []
      const seenAttempts = new Set<string>()
      if (Array.isArray(value.attemptIds)) {
        for (const attempt of value.attemptIds) {
          const attemptId = cleanText(attempt, MAX_ID)
          if (!attemptId || seenAttempts.has(attemptId)) continue
          seenAttempts.add(attemptId)
          attemptIds.push(attemptId)
          if (attemptIds.length >= MAX_ATTEMPT_IDS) break
        }
      }
      seenIds.add(id)
      sessions.push({
        id,
        character,
        exerciseId,
        ...(hasNotation(notation) ? { notation } : {}),
        startedAt,
        ...(status !== 'active' && endedAt !== undefined ? { endedAt } : {}),
        status,
        attempts,
        hits,
        attemptIds,
      })
    }
  }

  return {
    version: PRACTICE_PROGRESS_VERSION,
    exercises,
    sessions: sessions.slice(-MAX_SESSIONS),
  }
}

export function serializePracticeProgress(progress: PracticeProgress): string {
  return JSON.stringify({
    version: PRACTICE_PROGRESS_VERSION,
    exercises: progress.exercises,
    sessions: progress.sessions,
  })
}

function resolveStorage(storage?: PracticeStorage): PracticeStorage | null {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function loadPracticeProgress(storage?: PracticeStorage): PracticeProgress {
  const target = resolveStorage(storage)
  if (!target) return emptyPracticeProgress()
  try {
    return parsePracticeProgress(target.getItem(PRACTICE_PROGRESS_KEY))
  } catch {
    return emptyPracticeProgress()
  }
}

export function savePracticeProgress(progress: PracticeProgress, storage?: PracticeStorage): boolean {
  const target = resolveStorage(storage)
  if (!target) return false
  try {
    target.setItem(PRACTICE_PROGRESS_KEY, serializePracticeProgress(progress))
    return true
  } catch (error) {
    console.error('[practice] no se pudo guardar el progreso personal:', error)
    return false
  }
}

export type PracticeExerciseStatus = 'new' | 'active' | 'practiced'

/** Estado visible de un ejercicio: sesión en curso, ya practicado o sin practicar. */
export function practiceExerciseStatus(
  progress: PracticeProgress,
  character: string,
  exerciseId: string,
): PracticeExerciseStatus {
  if (activePracticeSession(progress, character, exerciseId)) return 'active'
  return totalsForExercise(progress, character, exerciseId).attempts > 0 ? 'practiced' : 'new'
}
