import { THROW_BREAK_KINDS, isVerifiable, type ThrowBreakKind, type ThrowRecord } from './throws'
import {
  cleanText,
  isKnownCharacter,
  isRecord,
  limitedText,
  parseStoredJson,
} from './localStore'

/**
 * F4.39 — Ejercicios locales del Throw Break Trainer.
 *
 * Secuencias y rupturas introducidas por el usuario (datos PERSONALES, no
 * verificados). No se deduce la ruptura de la animación ni del comando: el
 * usuario declara la categoría que quiere practicar y, si elige «especial»,
 * debe escribir la notación/regla. Se reutiliza `isVerifiable` de F4.26.
 */

export const THROW_EXERCISES_KEY = 't8_throw_exercises_v1'
export const THROW_EXERCISES_VERSION = 1

export const EXERCISE_BREAK_KINDS: ThrowBreakKind[] = [...THROW_BREAK_KINDS, 'unknown']

export interface ThrowExercise {
  id: string
  attacker: string
  defender: string
  command: string
  name?: string
  breakKind: ThrowBreakKind
  breakNotation?: string
  specialRule?: string
  updatedAt: number
}

export interface ThrowExerciseStore {
  version: number
  exercises: ThrowExercise[]
}

export const emptyThrowExercises = (): ThrowExerciseStore => ({
  version: THROW_EXERCISES_VERSION,
  exercises: [],
})

export type ThrowExerciseError =
  | 'attacker'
  | 'defender'
  | 'sameCharacter'
  | 'command'
  | 'breakKind'
  | 'breakNotation'
  | 'duplicate'
  | 'not_found'

export interface ThrowExerciseInput {
  id?: string
  attacker: string
  defender: string
  command: string
  name?: string
  breakKind: ThrowBreakKind | ''
  breakNotation?: string
  specialRule?: string
  updatedAt?: number
}

export type ThrowExerciseResult =
  | { ok: true; store: ThrowExerciseStore; exercise: ThrowExercise }
  | { ok: false; errors: ThrowExerciseError[] }

let sequence = 0

function newThrowExerciseId(): string {
  sequence += 1
  return `ltx-${Date.now().toString(36)}-${sequence.toString(36)}`
}

function isExerciseKind(value: unknown): value is ThrowBreakKind {
  return typeof value === 'string' && (EXERCISE_BREAK_KINDS as string[]).includes(value)
}

function semanticKey(exercise: Pick<ThrowExercise, 'attacker' | 'defender' | 'command' | 'name'>): string {
  return [
    exercise.attacker.toLowerCase(),
    exercise.defender.toLowerCase(),
    exercise.command.trim().toLowerCase(),
    (exercise.name ?? '').trim().toLowerCase(),
  ].join('\u0000')
}

type NormalizedExercise = Omit<ThrowExercise, 'id' | 'updatedAt'>

function normalizeExercise(input: ThrowExerciseInput): { ok: true; value: NormalizedExercise } | { ok: false; errors: ThrowExerciseError[] } {
  const errors: ThrowExerciseError[] = []
  const attacker = cleanText(input.attacker)
  const defender = cleanText(input.defender)
  if (!isKnownCharacter(attacker)) errors.push('attacker')
  if (!isKnownCharacter(defender)) errors.push('defender')
  if (isKnownCharacter(attacker) && isKnownCharacter(defender) && attacker === defender) errors.push('sameCharacter')

  const command = limitedText(input.command, 120)
  if (!command) errors.push('command')
  if (!isExerciseKind(input.breakKind)) errors.push('breakKind')
  const breakKind = isExerciseKind(input.breakKind) ? input.breakKind : 'unknown'
  const notation = limitedText(input.breakNotation, 80)
  if (breakKind === 'special' && !notation) errors.push('breakNotation')

  if (errors.length > 0) return { ok: false, errors }
  const name = limitedText(input.name, 80)
  const specialRule = breakKind === 'special' ? limitedText(input.specialRule, 160) : undefined
  return {
    ok: true,
    value: {
      attacker,
      defender,
      command: command!,
      ...(name ? { name } : {}),
      breakKind,
      ...(breakKind === 'special' && notation ? { breakNotation: notation } : {}),
      ...(specialRule ? { specialRule } : {}),
    },
  }
}

/** Crea o actualiza un ejercicio local de ruptura de agarre. */
export function upsertThrowExercise(
  store: ThrowExerciseStore,
  input: ThrowExerciseInput,
  now: number = Date.now(),
): ThrowExerciseResult {
  const normalized = normalizeExercise(input)
  if (!normalized.ok) return normalized

  const existing = input.id ? store.exercises.find((exercise) => exercise.id === input.id) : undefined
  if (input.id && !existing) return { ok: false, errors: ['not_found'] }

  const duplicate = store.exercises.some(
    (exercise) => exercise.id !== existing?.id && semanticKey(exercise) === semanticKey(normalized.value),
  )
  if (duplicate) return { ok: false, errors: ['duplicate'] }

  let id = existing?.id ?? cleanText(input.id)
  if (!id) {
    id = newThrowExerciseId()
    while (store.exercises.some((exercise) => exercise.id === id)) id = newThrowExerciseId()
  }
  const exercise: ThrowExercise = {
    ...normalized.value,
    id,
    updatedAt: existing ? now : typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) ? input.updatedAt : now,
  }
  const exercises = existing
    ? store.exercises.map((item) => (item.id === existing.id ? exercise : item))
    : [...store.exercises, exercise]
  return { ok: true, store: { version: THROW_EXERCISES_VERSION, exercises }, exercise }
}

export function removeThrowExercise(store: ThrowExerciseStore, id: string): ThrowExerciseStore {
  return { version: THROW_EXERCISES_VERSION, exercises: store.exercises.filter((exercise) => exercise.id !== id) }
}

/** Convierte el ejercicio al modelo de F4.26 para reutilizar su verificabilidad. */
export function throwExerciseToRecord(exercise: ThrowExercise): ThrowRecord {
  return {
    id: exercise.id,
    character: exercise.attacker,
    ...(exercise.name ? { name: exercise.name } : {}),
    command: exercise.command,
    breakKind: exercise.breakKind,
    ...(exercise.breakNotation ? { breakNotation: exercise.breakNotation } : {}),
    ...(exercise.specialRule ? { specialRule: exercise.specialRule } : {}),
    sourceId: 'local',
  }
}

export function isThrowExerciseVerifiable(exercise: Pick<ThrowExercise, 'breakKind' | 'breakNotation'>): boolean {
  return isVerifiable({
    breakKind: exercise.breakKind,
    ...(exercise.breakNotation ? { breakNotation: exercise.breakNotation } : {}),
  })
}

export interface ThrowExerciseAnswer {
  kind: ThrowBreakKind
  label: string
}

/**
 * Respuestas disponibles para practicar el ejercicio: 1 / 2 / 1+2 para las
 * categorías estándar y desconocidas; solo la notación escrita por el usuario
 * cuando la categoría es especial.
 */
export function exerciseAnswers(exercise: Pick<ThrowExercise, 'breakKind' | 'breakNotation'>): ThrowExerciseAnswer[] {
  if (exercise.breakKind === 'special') {
    return [{ kind: 'special', label: exercise.breakNotation?.trim() || '—' }]
  }
  return [
    { kind: '1', label: '1' },
    { kind: '2', label: '2' },
    { kind: '1+2', label: '1+2' },
  ]
}

/** Respuesta correcta verificable, o null si el ejercicio no es verificable. */
export function correctExerciseAnswer(exercise: Pick<ThrowExercise, 'breakKind' | 'breakNotation'>): ThrowBreakKind | null {
  return isThrowExerciseVerifiable(exercise) ? exercise.breakKind : null
}

/** Interpreta el almacén guardado de forma tolerante. */
export function parseThrowExercises(raw: string | null): ThrowExerciseStore {
  const parsed = parseStoredJson(raw)
  if (!isRecord(parsed) || parsed.version !== THROW_EXERCISES_VERSION || !Array.isArray(parsed.exercises)) {
    return emptyThrowExercises()
  }
  const exercises: ThrowExercise[] = []
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const item of parsed.exercises) {
    if (!isRecord(item)) continue
    const id = cleanText(item.id)
    const attacker = cleanText(item.attacker)
    const defender = cleanText(item.defender)
    const command = limitedText(item.command, 120)
    if (
      !id || ids.has(id) ||
      !isKnownCharacter(attacker) || !isKnownCharacter(defender) || attacker === defender ||
      !command || !isExerciseKind(item.breakKind)
    ) {
      continue
    }
    const breakKind = item.breakKind as ThrowBreakKind
    const notation = limitedText(item.breakNotation, 80)
    if (breakKind === 'special' && !notation) continue
    const name = limitedText(item.name, 80)
    const key = semanticKey({ attacker, defender, command, ...(name ? { name } : {}) })
    if (keys.has(key)) continue
    const specialRule = breakKind === 'special' ? limitedText(item.specialRule, 160) : undefined

    ids.add(id)
    keys.add(key)
    exercises.push({
      id,
      attacker,
      defender,
      command,
      ...(name ? { name } : {}),
      breakKind,
      ...(breakKind === 'special' && notation ? { breakNotation: notation } : {}),
      ...(specialRule ? { specialRule } : {}),
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
    })
  }
  return { version: THROW_EXERCISES_VERSION, exercises }
}

export function serializeThrowExercises(store: ThrowExerciseStore): string {
  return JSON.stringify(store)
}
