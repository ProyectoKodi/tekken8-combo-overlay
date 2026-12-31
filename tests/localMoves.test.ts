import test from 'node:test'
import assert from 'node:assert/strict'
import { filterMoves, hitLevelsOf, propertiesOf } from '../src/renderer/framedata/derived.ts'
import {
  LOCAL_MOVES_KEY,
  LOCAL_MOVES_VERSION,
  LOCAL_SOURCE_ID,
  emptyLocalMoves,
  importLocalMoves,
  isLocalMoveRecord,
  localMoveToRecord,
  localRecordsForCharacter,
  parseLocalMoves,
  removeLocalMove,
  serializeLocalMoves,
  upsertLocalMove,
} from '../src/renderer/framedata/localMoves.ts'
import { loadAllFrameDataPacks, totalMoves } from '../src/renderer/framedata/registry.ts'
import { MATCHUP_KEY } from '../src/renderer/framedata/matchup.ts'
import { PROGRESS_KEY } from '../src/renderer/framedata/trainingProgress.ts'

const base = { character: 'Jin', command: 'df+2' }

const FRAME_DATA_PACKS = await loadAllFrameDataPacks()

// --- Alta, edición y borrado -------------------------------------------------

test('crea un movimiento local sin rellenar campos ausentes', () => {
  const result = upsertLocalMove(emptyLocalMoves(), { ...base, startup: '15', onBlock: '-14', properties: 'Launcher, Counter Hit, launcher' }, 100)
  assert.ok(result.ok)
  const { move, store } = result
  assert.equal(move.character, 'Jin')
  assert.equal(move.command, 'df+2')
  assert.equal(move.startup, 15)
  assert.equal(move.onBlock, -14)
  assert.deepEqual(move.properties, ['Launcher', 'Counter Hit'])
  assert.equal('onHit' in move, false)
  assert.equal('damage' in move, false)
  assert.equal(move.updatedAt, 100)
  assert.equal(store.moves.length, 1)
  // Los campos opcionales vacíos no se serializan como 0.
  assert.ok(!serializeLocalMoves(store).includes('onHit'))
})

test('edita conservando id y elimina por id', () => {
  const created = upsertLocalMove(emptyLocalMoves(), { ...base, name: 'Demon Paw', startup: 15 }, 100)
  assert.ok(created.ok)
  const id = created.move.id
  const edited = upsertLocalMove(created.store, { id, ...base, name: 'Demon Paw', startup: 16, onBlock: -10, hitLevel: 'mid' }, 200)
  assert.ok(edited.ok)
  assert.equal(edited.move.id, id)
  assert.equal(edited.move.startup, 16)
  assert.equal(edited.move.onBlock, -10)
  assert.equal(edited.move.hitLevel, 'mid')
  assert.equal(edited.move.updatedAt, 200)
  assert.equal(edited.store.moves.length, 1)
  const removed = removeLocalMove(edited.store, id)
  assert.deepEqual(removed.moves, [])
  assert.equal(upsertLocalMove(removed, { id, ...base }).ok, false)
})

test('rechaza personajes/comando inválidos, números no enteros y duplicados', () => {
  const invalidChar = upsertLocalMove(emptyLocalMoves(), { character: 'Fantasma', command: '1' })
  assert.equal(invalidChar.ok, false)
  if (!invalidChar.ok) assert.deepEqual(invalidChar.errors, ['character'])

  const missingCommand = upsertLocalMove(emptyLocalMoves(), { character: 'Jin', command: '   ' })
  assert.equal(missingCommand.ok, false)
  if (!missingCommand.ok) assert.deepEqual(missingCommand.errors, ['command'])

  const badNumbers = upsertLocalMove(emptyLocalMoves(), {
    ...base,
    startup: '10.5',
    onBlock: 'abc',
    onHit: 2.2,
    recovery: '-1',
    damage: 2000,
    hitLevel: 'ultimate' as never,
  })
  assert.equal(badNumbers.ok, false)
  if (!badNumbers.ok) {
    assert.deepEqual(badNumbers.errors.sort(), ['damage', 'hitLevel', 'onBlock', 'onHit', 'recovery', 'startup'])
  }

  const created = upsertLocalMove(emptyLocalMoves(), { ...base, name: 'Demon Paw' })
  assert.ok(created.ok)
  const duplicate = upsertLocalMove(created.store, { character: 'Jin', command: ' DF+2 ', name: 'demon paw' })
  assert.equal(duplicate.ok, false)
  if (!duplicate.ok) assert.deepEqual(duplicate.errors, ['duplicate'])
  // Mismo comando en otro personaje sí se admite.
  assert.equal(upsertLocalMove(created.store, { character: 'Kazuya', command: 'df+2', name: 'Demon Paw' }).ok, true)
})

// --- Integración con filtros y registro verificado ---------------------------

test('los movimientos locales se convierten a MoveRecord marcados como locales', () => {
  let store = emptyLocalMoves()
  const one = upsertLocalMove(store, { ...base, name: 'Demon Paw', startup: 15, onBlock: -10, hitLevel: 'mid', properties: ['Launcher'] })
  assert.ok(one.ok)
  store = one.store
  const two = upsertLocalMove(store, { character: 'Jin', command: 'd+3', startup: 16, onBlock: -12, hitLevel: 'low', damage: 12 })
  assert.ok(two.ok)
  store = two.store

  const records = localRecordsForCharacter(store, 'Jin')
  assert.equal(records.length, 2)
  assert.equal(records[0].sourceId, LOCAL_SOURCE_ID)
  assert.equal(isLocalMoveRecord(records[0]), true)
  assert.equal('onHit' in records[0], false)
  assert.deepEqual(filterMoves(records, { query: 'demon' }).map((m) => m.id), [records[0].id])
  assert.deepEqual(filterMoves(records, { hitLevel: 'low' }).map((m) => m.command), ['d+3'])
  assert.deepEqual(hitLevelsOf(records), ['mid', 'low'])
  assert.deepEqual(propertiesOf(records), ['Launcher'])
  assert.equal(localRecordsForCharacter(store, 'Kazuya').length, 0)
  // Los datos locales no contaminan el registro real (43 packs M2).
  assert.equal(FRAME_DATA_PACKS.length, 43)
  assert.equal(totalMoves(), 6018)
  assert.equal(FRAME_DATA_PACKS.some((pack) => pack.moves.some((move) => move.sourceId === LOCAL_SOURCE_ID)), false)
})

// --- Persistencia tolerante --------------------------------------------------

test('parseLocalMoves tolera JSON corrupto, otra versión y entradas inválidas', () => {
  assert.deepEqual(parseLocalMoves(null).moves, [])
  assert.deepEqual(parseLocalMoves('{ roto').moves, [])
  assert.deepEqual(parseLocalMoves(JSON.stringify({ version: 99, moves: [] })).moves, [])

  const mixed = JSON.stringify({
    version: LOCAL_MOVES_VERSION,
    moves: [
      { id: 'ok', character: 'Jin', command: 'df+1', startup: 14, onBlock: -6, hitLevel: 'mid', properties: ['Homming'] },
      { id: 'ok-dup', character: 'Jin', command: 'DF+1', startup: 14 },
      { id: 'mal-num', character: 'Jin', command: 'b+1', startup: 'x', onBlock: -8, damage: -5 },
      { id: 'fantasma', character: 'Fantasma', command: '1' },
      { id: 'sin-command', character: 'Jin', command: '' },
      { id: 'hit-malo', character: 'Kazuya', command: 'f+2', hitLevel: 'raro' },
      'no-es-objeto',
    ],
  })
  const parsed = parseLocalMoves(mixed)
  assert.deepEqual(parsed.moves.map((m) => m.id), ['ok', 'mal-num', 'hit-malo'])
  const malNum = parsed.moves[1]
  assert.equal('startup' in malNum, false, 'un número inválido se omite, no se inventa')
  assert.equal(malNum.onBlock, -8)
  assert.equal('damage' in malNum, false)
  assert.equal('hitLevel' in parsed.moves[2], false)
})

test('serializar y parsear conserva ida y vuelta', () => {
  const created = upsertLocalMove(emptyLocalMoves(), { ...base, name: 'Demon Paw', startup: 15, onBlock: -14, properties: ['Launcher'] }, 123)
  assert.ok(created.ok)
  const restored = parseLocalMoves(serializeLocalMoves(created.store))
  assert.deepEqual(restored, created.store)
})

// --- Importación -------------------------------------------------------------

test('importLocalMoves añade válidos, omite duplicados e informa inválidos', () => {
  const raw = JSON.stringify({
    version: LOCAL_MOVES_VERSION,
    moves: [
      { id: 'imp-1', character: 'Jin', command: 'df+2', name: 'Demon Paw', startup: 15, onBlock: -14, properties: ['Launcher'] },
      { character: 'Kazuya', command: 'f+2', startup: 12, onBlock: -8 },
      { id: 'dup-semantico', character: 'Jin', command: 'DF+2', name: 'demon paw' },
      { character: 'Fantasma', command: '1' },
      { character: 'Jin', command: '21', startup: 'no-numero' },
      'basura',
    ],
  })
  const first = importLocalMoves(emptyLocalMoves(), raw, 500)
  assert.ok(first.ok)
  assert.equal(first.added, 2)
  assert.equal(first.skipped, 1)
  assert.equal(first.invalid, 3)
  assert.equal(first.store.moves[0].id, 'imp-1')
  assert.equal(first.store.moves[0].updatedAt, 500)
  assert.equal(first.store.moves[1].character, 'Kazuya')

  // Importar el mismo archivo otra vez no duplica.
  const second = importLocalMoves(first.store, raw, 600)
  assert.ok(second.ok)
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 3)
  assert.equal(second.invalid, 3)
  assert.equal(second.store.moves.length, 2)
})

test('importLocalMoves admite un array simple y rechaza formatos no válidos', () => {
  const array = importLocalMoves(emptyLocalMoves(), JSON.stringify([{ character: 'Reina', command: 'df+1', startup: 14, onBlock: -5 }]))
  assert.ok(array.ok)
  assert.equal(array.added, 1)

  const badJson = importLocalMoves(emptyLocalMoves(), '{ roto')
  assert.equal(badJson.ok, false)
  if (!badJson.ok) assert.equal(badJson.error, 'json')
  const badFormat = importLocalMoves(emptyLocalMoves(), JSON.stringify({ moves: 'no' }))
  assert.equal(badFormat.ok, false)
  if (!badFormat.ok) assert.equal(badFormat.error, 'format')
  const badVersion = importLocalMoves(emptyLocalMoves(), JSON.stringify({ version: 99, moves: [] }))
  assert.equal(badVersion.ok, false)
  if (!badVersion.ok) assert.equal(badVersion.error, 'version')
})

// --- Separación de claves ----------------------------------------------------

test('la clave de movimientos locales es propia y no pisa otros datos', () => {
  assert.equal(LOCAL_MOVES_KEY, 't8_framedata_local_v1')
  for (const other of ['t8_frame_favorites', MATCHUP_KEY, PROGRESS_KEY, 't8_hud_layout_v1']) {
    assert.notEqual(LOCAL_MOVES_KEY, other)
  }
  assert.notEqual(localMoveToRecord({ id: 'x', character: 'Jin', command: '1', properties: [], updatedAt: 0 }).sourceId, 'test')
})
