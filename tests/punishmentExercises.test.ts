// Se ejecuta con `npm test` (node:test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PUNISHMENT_EXERCISES_KEY,
  PUNISHMENT_EXERCISES_VERSION,
  checkPunishmentExercise,
  emptyPunishmentExercises,
  exerciseProgressKey,
  parsePunishmentExercises,
  removePunishmentExercise,
  serializePunishmentExercises,
  upsertPunishmentExercise,
} from '../src/renderer/framedata/punishmentExercises.ts'
import { PROGRESS_KEY, hitRate, parseProgress, recordAttempt } from '../src/renderer/framedata/trainingProgress.ts'

const base = {
  playerCharacter: 'Jin',
  rivalCharacter: 'Kazuya',
  rivalMove: 'df+1',
  response: '1,2',
}

// --- Alta, edición y borrado -------------------------------------------------

test('crea un ejercicio local sin rellenar frames que el usuario no dio', () => {
  const result = upsertPunishmentExercise(emptyPunishmentExercises(), { ...base, rivalOnBlock: '-10', responseStartup: '10' }, 100)
  assert.ok(result.ok)
  const { exercise, store } = result
  assert.equal(exercise.id.startsWith('lpx-'), true)
  assert.equal(exercise.rivalOnBlock, -10)
  assert.equal(exercise.responseStartup, 10)
  assert.equal(exercise.updatedAt, 100)
  assert.equal(store.exercises.length, 1)

  const bare = upsertPunishmentExercise(emptyPunishmentExercises(), { ...base, rivalMove: 'f+2', response: '4' })
  assert.ok(bare.ok)
  assert.equal('rivalOnBlock' in bare.exercise, false)
  assert.equal('responseStartup' in bare.exercise, false)
  assert.ok(!serializePunishmentExercises(bare.store).includes('rivalOnBlock'))
})

test('edita conservando id y elimina por id', () => {
  const created = upsertPunishmentExercise(emptyPunishmentExercises(), { ...base, rivalOnBlock: -8, responseStartup: 12 }, 100)
  assert.ok(created.ok)
  const id = created.exercise.id
  const edited = upsertPunishmentExercise(created.store, { id, ...base, rivalOnBlock: -12, responseStartup: 10, rivalName: 'Flash Punch' }, 200)
  assert.ok(edited.ok)
  assert.equal(edited.exercise.id, id)
  assert.equal(edited.exercise.rivalOnBlock, -12)
  assert.equal(edited.exercise.responseStartup, 10)
  assert.equal(edited.exercise.rivalName, 'Flash Punch')
  assert.equal(edited.exercise.updatedAt, 200)
  assert.equal(edited.store.exercises.length, 1)
  assert.deepEqual(removePunishmentExercise(edited.store, id).exercises, [])
  assert.equal(upsertPunishmentExercise(removePunishmentExercise(edited.store, id), { id, ...base }).ok, false)
})

test('rechaza personajes inválidos o iguales, campos obligatorios y números inválidos', () => {
  const invalid = upsertPunishmentExercise(emptyPunishmentExercises(), {
    playerCharacter: 'Jin',
    rivalCharacter: 'Jin',
    rivalMove: '',
    response: '  ',
    rivalOnBlock: '10.5',
    responseStartup: '-1',
  })
  assert.equal(invalid.ok, false)
  if (!invalid.ok) {
    assert.deepEqual(invalid.errors.sort(), ['response', 'responseStartup', 'rivalMove', 'rivalOnBlock', 'sameCharacter'])
  }
  const unknown = upsertPunishmentExercise(emptyPunishmentExercises(), { ...base, playerCharacter: 'Fantasma' })
  assert.equal(unknown.ok, false)
  if (!unknown.ok) assert.deepEqual(unknown.errors, ['playerCharacter'])

  const created = upsertPunishmentExercise(emptyPunishmentExercises(), base)
  assert.ok(created.ok)
  const duplicate = upsertPunishmentExercise(created.store, { ...base, rivalMove: ' DF+1 ', response: '1,2' })
  assert.equal(duplicate.ok, false)
  if (!duplicate.ok) assert.deepEqual(duplicate.errors, ['duplicate'])
})

// --- Comprobación con fórmula documentada -----------------------------------

test('checkPunishmentExercise solo decide con datos dados y no inventa frames', () => {
  // Sin onBlock ni startup: ambos ausentes, no se decide.
  const empty = checkPunishmentExercise({})
  assert.deepEqual(empty, { window: null, feasible: null, missing: ['rivalOnBlock', 'responseStartup'] })

  // Sin onBlock pero con startup: falta la ventana.
  const noWindow = checkPunishmentExercise({ responseStartup: 10 })
  assert.deepEqual(noWindow, { window: null, feasible: null, missing: ['rivalOnBlock'] })

  // onBlock negativo y startup exacto o menor: castiga; mayor: no.
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: -12, responseStartup: 12 }), { window: 12, feasible: true, missing: [] })
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: -12, responseStartup: 10 }), { window: 12, feasible: true, missing: [] })
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: -12, responseStartup: 13 }), { window: 12, feasible: false, missing: [] })

  // onBlock seguro (>= 0): no hay ventana y no se puede castigar.
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: 2, responseStartup: 5 }), { window: null, feasible: false, missing: [] })
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: 0 }), { window: null, feasible: false, missing: [] })

  // Ventana conocida pero sin startup: falta el dato, no se asume 0 ni false.
  assert.deepEqual(checkPunishmentExercise({ rivalOnBlock: -12 }), { window: 12, feasible: null, missing: ['responseStartup'] })
})

// --- Persistencia tolerante e independencia ---------------------------------

test('parsePunishmentExercises tolera JSON corrupto, otra versión y entradas inválidas', () => {
  assert.deepEqual(parsePunishmentExercises(null).exercises, [])
  assert.deepEqual(parsePunishmentExercises('{ roto').exercises, [])
  assert.deepEqual(parsePunishmentExercises(JSON.stringify({ version: 99, exercises: [] })).exercises, [])

  const mixed = JSON.stringify({
    version: PUNISHMENT_EXERCISES_VERSION,
    exercises: [
      { id: 'ok', ...base, rivalOnBlock: -10, responseStartup: 10 },
      { id: 'dup', ...base, rivalMove: 'DF+1' },
      { id: 'mismo', playerCharacter: 'Jin', rivalCharacter: 'Jin', rivalMove: 'x', response: 'y' },
      { id: 'fantasma', playerCharacter: 'Fantasma', rivalCharacter: 'Jin', rivalMove: 'x', response: 'y' },
      { id: 'sin-respuesta', playerCharacter: 'Jin', rivalCharacter: 'Kazuya', rivalMove: 'x' },
      { id: 'num-raro', playerCharacter: 'Jin', rivalCharacter: 'Kazuya', rivalMove: 'b+1', response: '4', rivalOnBlock: -8, responseStartup: 'raro' },
      'no-es-objeto',
    ],
  })
  const parsed = parsePunishmentExercises(mixed)
  assert.deepEqual(parsed.exercises.map((e) => e.id), ['ok', 'num-raro'])
  assert.equal('responseStartup' in parsed.exercises[1], false)
})

test('serializar y parsear conserva ida y vuelta', () => {
  const created = upsertPunishmentExercise(emptyPunishmentExercises(), { ...base, rivalOnBlock: -10, responseStartup: 10 }, 50)
  assert.ok(created.ok)
  assert.deepEqual(parsePunishmentExercises(serializePunishmentExercises(created.store)), created.store)
})

test('el progreso de ejercicios locales usa la clave existente sin colisionar', () => {
  assert.equal(PUNISHMENT_EXERCISES_KEY, 't8_punishment_exercises_v1')
  assert.notEqual(PUNISHMENT_EXERCISES_KEY, PROGRESS_KEY)
  assert.notEqual(PUNISHMENT_EXERCISES_KEY, 't8_framedata_local_v1')
  const key = exerciseProgressKey('lpx-abc')
  assert.equal(key, 'local-punishment|lpx-abc')
  assert.notEqual(key, 'rival::response')
  let progress = parseProgress(null)
  progress = recordAttempt(progress, key, true, 10)
  progress = recordAttempt(progress, key, false, 20)
  assert.deepEqual(progress.entries[key], { attempts: 2, hits: 1, lastAt: 20 })
  assert.equal(hitRate(progress.entries[key]), 50)
  assert.deepEqual(Object.keys(parseProgress(JSON.stringify(progress)).entries), [key])
})
