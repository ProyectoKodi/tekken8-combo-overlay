import { punishmentFrames } from './derived.ts'
import { canPunish } from './punishment.ts'
import {
  cleanText,
  isKnownCharacter,
  isRecord,
  limitedText,
  parseOptionalInteger,
  parseStoredJson,
  type OptionalIntegerInput,
} from './localStore.ts'

/**
 * F4.39 — Ejercicios locales del Punishment Trainer.
 *
 * El usuario crea sus propios ejercicios (movimiento rival y castigo propio)
 * con los datos que él conoce. Son datos PERSONALES, no verificados: si falta
 * `onBlock` o `startup`, el ejercicio lo indica y nunca calcula ni rellena
 * frames ausentes. La comprobación, cuando ambos datos existen, usa la misma
 * fórmula documentada de F4.25 (`startup <= -onBlock`).
 */

export const PUNISHMENT_EXERCISES_KEY = 't8_punishment_exercises_v1'
export const PUNISHMENT_EXERCISES_VERSION = 1

export interface PunishmentExercise {
  id: string
  playerCharacter: string
  rivalCharacter: string
  rivalMove: string
  rivalName?: string
  rivalOnBlock?: number
  response: string
  responseName?: string
  responseStartup?: number
  updatedAt: number
}

export interface PunishmentExerciseStore {
  version: number
  exercises: PunishmentExercise[]
}

export const emptyPunishmentExercises = (): PunishmentExerciseStore => ({
  version: PUNISHMENT_EXERCISES_VERSION,
  exercises: [],
})

export type PunishmentExerciseError =
  | 'playerCharacter'
  | 'rivalCharacter'
  | 'sameCharacter'
  | 'rivalMove'
  | 'response'
  | 'rivalOnBlock'
  | 'responseStartup'
  | 'duplicate'
  | 'not_found'

export interface PunishmentExerciseInput {
  id?: string
  playerCharacter: string
  rivalCharacter: string
  rivalMove: string
  rivalName?: string
  rivalOnBlock?: OptionalIntegerInput
  response: string
  responseName?: string
  responseStartup?: OptionalIntegerInput
  updatedAt?: number
}

export type PunishmentExerciseResult =
  | { ok: true; store: PunishmentExerciseStore; exercise: PunishmentExercise }
  | { ok: false; errors: PunishmentExerciseError[] }

let sequence = 0

function newExerciseId(): string {
  sequence += 1
  return `lpx-${Date.now().toString(36)}-${sequence.toString(36)}`
}

function semanticKey(exercise: Pick<PunishmentExercise, 'playerCharacter' | 'rivalCharacter' | 'rivalMove' | 'response'>): string {
  return [
    exercise.playerCharacter.toLowerCase(),
    exercise.rivalCharacter.toLowerCase(),
    exercise.rivalMove.trim().toLowerCase(),
    exercise.response.trim().toLowerCase(),
  ].join('\u0000')
}

export function exerciseProgressKey(id: string): string {
  return `local-punishment|${id}`
}

type NormalizedExercise = Omit<PunishmentExercise, 'id' | 'updatedAt'>

function normalizeExercise(input: PunishmentExerciseInput): { ok: true; value: NormalizedExercise } | { ok: false; errors: PunishmentExerciseError[] } {
  const errors: PunishmentExerciseError[] = []
  const playerCharacter = cleanText(input.playerCharacter)
  const rivalCharacter = cleanText(input.rivalCharacter)
  if (!isKnownCharacter(playerCharacter)) errors.push('playerCharacter')
  if (!isKnownCharacter(rivalCharacter)) errors.push('rivalCharacter')
  if (isKnownCharacter(playerCharacter) && isKnownCharacter(rivalCharacter) && playerCharacter === rivalCharacter) {
    errors.push('sameCharacter')
  }
  const rivalMove = limitedText(input.rivalMove, 120)
  if (!rivalMove) errors.push('rivalMove')
  const response = limitedText(input.response, 120)
  if (!response) errors.push('response')

  const onBlock = parseOptionalInteger(input.rivalOnBlock, -999, 999)
  if (!onBlock.ok) errors.push('rivalOnBlock')
  const startup = parseOptionalInteger(input.responseStartup, 0, 999)
  if (!startup.ok) errors.push('responseStartup')

  if (errors.length > 0) return { ok: false, errors }
  const rivalName = limitedText(input.rivalName, 80)
  const responseName = limitedText(input.responseName, 80)
  return {
    ok: true,
    value: {
      playerCharacter,
      rivalCharacter,
      rivalMove: rivalMove!,
      ...(rivalName ? { rivalName } : {}),
      ...(onBlock.ok && onBlock.value !== undefined ? { rivalOnBlock: onBlock.value } : {}),
      response: response!,
      ...(responseName ? { responseName } : {}),
      ...(startup.ok && startup.value !== undefined ? { responseStartup: startup.value } : {}),
    },
  }
}

/** Crea o actualiza un ejercicio local de castigo. */
export function upsertPunishmentExercise(
  store: PunishmentExerciseStore,
  input: PunishmentExerciseInput,
  now: number = Date.now(),
): PunishmentExerciseResult {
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
    id = newExerciseId()
    while (store.exercises.some((exercise) => exercise.id === id)) id = newExerciseId()
  }
  const exercise: PunishmentExercise = {
    ...normalized.value,
    id,
    updatedAt: existing ? now : typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) ? input.updatedAt : now,
  }
  const exercises = existing
    ? store.exercises.map((item) => (item.id === existing.id ? exercise : item))
    : [...store.exercises, exercise]
  return { ok: true, store: { version: PUNISHMENT_EXERCISES_VERSION, exercises }, exercise }
}

export function removePunishmentExercise(store: PunishmentExerciseStore, id: string): PunishmentExerciseStore {
  return { version: PUNISHMENT_EXERCISES_VERSION, exercises: store.exercises.filter((exercise) => exercise.id !== id) }
}

export interface PunishmentExerciseCheck {
  /** Ventana = -onBlock si onBlock es negativo; null si no hay ventana o falta el dato. */
  window: number | null
  /** true/false según la fórmula documentada; null si faltan datos para decidir. */
  feasible: boolean | null
  missing: Array<'rivalOnBlock' | 'responseStartup'>
}

/**
 * Comprueba un ejercicio local sin inventar frames: separa la ventana real
 * (solo con onBlock negativo) de la respuesta y marca los datos ausentes.
 */
export function checkPunishmentExercise(
  exercise: Pick<PunishmentExercise, 'rivalOnBlock' | 'responseStartup'>,
): PunishmentExerciseCheck {
  if (exercise.rivalOnBlock === undefined) {
    return {
      window: null,
      feasible: null,
      missing: exercise.responseStartup === undefined ? ['rivalOnBlock', 'responseStartup'] : ['rivalOnBlock'],
    }
  }
  const window = punishmentFrames(exercise.rivalOnBlock)
  if (window === null) return { window: null, feasible: false, missing: [] }
  if (exercise.responseStartup === undefined) return { window, feasible: null, missing: ['responseStartup'] }
  return { window, feasible: canPunish(window, exercise.responseStartup) === true, missing: [] }
}

/** Interpreta el almacén guardado de forma tolerante. */
export function parsePunishmentExercises(raw: string | null): PunishmentExerciseStore {
  const parsed = parseStoredJson(raw)
  if (!isRecord(parsed) || parsed.version !== PUNISHMENT_EXERCISES_VERSION || !Array.isArray(parsed.exercises)) {
    return emptyPunishmentExercises()
  }
  const exercises: PunishmentExercise[] = []
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const item of parsed.exercises) {
    if (!isRecord(item)) continue
    const id = cleanText(item.id)
    const playerCharacter = cleanText(item.playerCharacter)
    const rivalCharacter = cleanText(item.rivalCharacter)
    const rivalMove = limitedText(item.rivalMove, 120)
    const response = limitedText(item.response, 120)
    if (
      !id || ids.has(id) ||
      !isKnownCharacter(playerCharacter) || !isKnownCharacter(rivalCharacter) || playerCharacter === rivalCharacter ||
      !rivalMove || !response
    ) {
      continue
    }
    const key = semanticKey({ playerCharacter, rivalCharacter, rivalMove, response })
    if (keys.has(key)) continue

    const pick = (field: string, min: number, max: number): number | undefined => {
      const value = item[field]
      if (typeof value !== 'number') return undefined
      const result = parseOptionalInteger(value, min, max)
      return result.ok ? result.value : undefined
    }
    const onBlock = pick('rivalOnBlock', -999, 999)
    const startup = pick('responseStartup', 0, 999)
    const rivalName = limitedText(item.rivalName, 80)
    const responseName = limitedText(item.responseName, 80)

    ids.add(id)
    keys.add(key)
    exercises.push({
      id,
      playerCharacter,
      rivalCharacter,
      rivalMove,
      ...(rivalName ? { rivalName } : {}),
      ...(onBlock !== undefined ? { rivalOnBlock: onBlock } : {}),
      response,
      ...(responseName ? { responseName } : {}),
      ...(startup !== undefined ? { responseStartup: startup } : {}),
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
    })
  }
  return { version: PUNISHMENT_EXERCISES_VERSION, exercises }
}

export function serializePunishmentExercises(store: PunishmentExerciseStore): string {
  return JSON.stringify(store)
}
