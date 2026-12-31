import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canPunish,
  disadvantageMagnitudes,
  punishOptions,
  punishableMoves,
  sourcePunishersForWindow,
  filterPunishableMoves,
} from '../src/renderer/framedata/punishment.ts'
import { hitRate, parseProgress, progressKey, recordAttempt, totals, PROGRESS_KEY, PROGRESS_VERSION } from '../src/renderer/framedata/trainingProgress.ts'
import { totalMoves, totalPunisherRelations, loadAllFrameDataPacks, packForCharacter } from '../src/renderer/framedata/registry.ts'
import type { MoveRecord } from '../src/renderer/framedata/types.ts'

const FRAME_DATA_PACKS = await loadAllFrameDataPacks()

const move = (partial: Partial<MoveRecord> & { id: string; command: string }): MoveRecord => ({
  character: 'Jin',
  properties: [],
  sourceId: 'test',
  ...partial,
})

const RIVAL_MINUS_12 = move({ id: 'rival-12', command: 'df+1', onBlock: -12, startup: 15 })
const RIVAL_PLUS = move({ id: 'rival-plus', command: '1', onBlock: 2, startup: 10 })
const RIVAL_NO_BLOCK = move({ id: 'rival-noblock', command: '2', startup: 12 })

const PLAYER_FAST = move({ id: 'player-fast', command: '1,2', startup: 10 })
const PLAYER_EXACT = move({ id: 'player-exact', command: '4', startup: 12 })
const PLAYER_SLOW = move({ id: 'player-slow', command: 'df+2', startup: 14 })
const PLAYER_UNKNOWN = move({ id: 'player-unknown', command: '3' })

// --- Cálculo de ventanas -----------------------------------------------------

test('canPunish compara startup con la ventana', () => {
  assert.equal(canPunish(12, 10), true)
  assert.equal(canPunish(12, 12), true)
  assert.equal(canPunish(12, 13), false)
  // Sin startup no se decide: desconocido, no false.
  assert.equal(canPunish(12, undefined), null)
  // Una ventana no positiva no permite castigar.
  assert.equal(canPunish(0, 5), false)
})

test('punishableMoves solo incluye onBlock negativo conocido', () => {
  const ids = punishableMoves([RIVAL_MINUS_12, RIVAL_PLUS, RIVAL_NO_BLOCK]).map((m) => m.id)
  assert.deepEqual(ids, ['rival-12'])
})

test('punishOptions descarta respuestas lentas o sin startup y ordena por startup', () => {
  const options = punishOptions(RIVAL_MINUS_12, [PLAYER_SLOW, PLAYER_FAST, PLAYER_EXACT, PLAYER_UNKNOWN])
  assert.deepEqual(options.map((o) => o.response.id), ['player-fast', 'player-exact'])
  assert.ok(options.every((o) => o.startup <= o.window))
  assert.equal(options[0].window, 12)
  // Un rival seguro no tiene castigo.
  assert.deepEqual(punishOptions(RIVAL_PLUS, [PLAYER_FAST]), [])
})

test('disadvantageMagnitudes devuelve solo valores reales, únicos y ordenados', () => {
  const another = move({ id: 'rival-8', command: 'b+1', onBlock: -8 })
  assert.deepEqual(disadvantageMagnitudes([RIVAL_MINUS_12, another, RIVAL_PLUS, RIVAL_NO_BLOCK]), [8, 12])
  assert.deepEqual(disadvantageMagnitudes([]), [])
})

// --- Registro real M1-B ------------------------------------------------------

test('el registro real no fabrica castigos sin datos', () => {
  assert.equal(FRAME_DATA_PACKS.length, 43)
  assert.equal(totalPunisherRelations(), 541)
  const jin = packForCharacter('Jin')
  assert.ok(jin)
  assert.equal(packForCharacter('Yujiro Hanma'), undefined)
  const punishable = punishableMoves(jin.moves)
  assert.ok(punishable.length > 0)
  assert.ok(punishable.every((item) => item.onBlock !== undefined && item.onBlock < 0))
  // Sin movimientos no hay listas: no se fabrican ejercicios.
  assert.deepEqual(punishableMoves([]), [])
  assert.deepEqual(punishOptions(RIVAL_MINUS_12, []), [])
  assert.deepEqual(sourcePunishersForWindow(undefined, 10), [])
})

test('sourcePunishersForWindow usa relaciones explícitas de la fuente y solo ventanas exactas', () => {
  const jin = packForCharacter('Jin')!
  const window10 = sourcePunishersForWindow(jin, 10)
  assert.deepEqual(window10.map((item) => item.move.command), ['2,4'])
  assert.equal(window10[0].relation.category, 'standing')
  assert.equal(window10[0].relation.enemyDisadvantage, -10)
  assert.equal(window10[0].move.id, 'Jin-2,4')

  const window13 = sourcePunishersForWindow(jin, 13)
  assert.equal(window13.length, 3)
  assert.deepEqual([...new Set(window13.map((item) => item.relation.category))], ['standing', 'crouching'])
  assert.ok(window13.every((item) => jin.moves.some((move) => move.id === item.move.id)))

  // No se generaliza una relación a ventanas distintas ni a datos ausentes.
  assert.deepEqual(sourcePunishersForWindow(jin, 99), [])
  assert.deepEqual(sourcePunishersForWindow(jin, 0), [])
  assert.deepEqual(sourcePunishersForWindow(jin, -10), [])
})

test('los packs M2 amplían castigos explícitos sin fabricar relaciones ausentes', () => {
  const alisa = packForCharacter('Alisa')!
  const ventana12 = sourcePunishersForWindow(alisa, 12)
  assert.deepEqual(ventana12.map((item) => item.relation.punisherMoveId).sort(), ['Alisa-2,2', 'Alisa-df+4'])
  assert.ok(ventana12.every((item) => item.move.id === item.relation.punisherMoveId))
  assert.deepEqual(alisa.punisherRelations?.filter((r) => r.enemyDisadvantage === -10), [])
  assert.deepEqual(packForCharacter('Hwoarang')!.punisherRelations, [])
})

test('con los packs reales las opciones derivadas cumplen la ventana sin inventar startup', () => {
  const jin = packForCharacter('Jin')!
  const kazuya = packForCharacter('Kazuya')!
  const rival = kazuya.moves.find((item) => item.id === 'Kazuya-H.2+3')!
  assert.ok(rival)
  assert.equal(rival.onBlock, -14)
  const options = punishOptions(rival, jin.moves)
  assert.ok(options.length > 0)
  assert.ok(options.every((option) => option.startup <= 14 && option.response.startup === option.startup))
})

// --- Progreso del usuario ---------------------------------------------------

test('el progreso es tolerante a datos corruptos o de otra versión', () => {
  assert.deepEqual(parseProgress(null).entries, {})
  assert.deepEqual(parseProgress('{ roto').entries, {})
  assert.deepEqual(parseProgress(JSON.stringify({ version: 99, entries: { a: { attempts: 1, hits: 1, lastAt: 0 } } })).entries, {})
  // Entradas inválidas se descartan una a una.
  const mixed = JSON.stringify({
    version: PROGRESS_VERSION,
    entries: {
      ok: { attempts: 2, hits: 1, lastAt: 5 },
      'hits>attempts': { attempts: 1, hits: 2, lastAt: 0 },
      negative: { attempts: -1, hits: 0, lastAt: 0 },
      text: { attempts: 'x', hits: 0, lastAt: 0 },
    },
  })
  assert.deepEqual(Object.keys(parseProgress(mixed).entries), ['ok'])
})

test('recordAttempt acumula intentos y aciertos', () => {
  let progress = parseProgress(null)
  const key = progressKey('rival-12', 'player-fast')
  progress = recordAttempt(progress, key, false, 100)
  progress = recordAttempt(progress, key, true, 200)
  progress = recordAttempt(progress, key, true, 300)
  const entry = progress.entries[key]
  assert.equal(entry.attempts, 3)
  assert.equal(entry.hits, 2)
  assert.equal(entry.lastAt, 300)
  assert.equal(hitRate(entry), 67)
  assert.deepEqual(totals(progress), { attempts: 3, hits: 2 })
})

test('filterPunishableMoves busca movimientos castigables por id, comando y nombre', () => {
  const moves = [
    RIVAL_MINUS_12,
    move({ id: 'rival-name', command: '2', name: 'Jab Launcher', onBlock: -12 }),
    RIVAL_PLUS,
    RIVAL_NO_BLOCK,
  ]
  assert.deepEqual(filterPunishableMoves(moves, { query: 'RIVAL-12' }).map((m) => m.id), ['rival-12'])
  assert.deepEqual(filterPunishableMoves(moves, { query: 'DF+1' }).map((m) => m.id), ['rival-12'])
  assert.deepEqual(filterPunishableMoves(moves, { query: 'launcher' }).map((m) => m.id), ['rival-name'])
  assert.deepEqual(filterPunishableMoves(moves, { query: '  ', magnitude: 12 }).map((m) => m.id), ['rival-12', 'rival-name'])
})

test('el progreso no toca favoritos ni preferencias', () => {
  // Clave propia y versionada, distinta de favoritos de combos y técnicos.
  assert.equal(PROGRESS_KEY, 't8_punishment_progress_v1')
  assert.notEqual(PROGRESS_KEY, 't8_frame_favorites')
  const progress = recordAttempt(parseProgress(null), progressKey('r', 'p'), true)
  // El objeto del progreso solo contiene su versión y sus entradas.
  assert.deepEqual(Object.keys(progress).sort(), ['entries', 'version'])
  assert.equal(hitRate(undefined), 0)
  assert.deepEqual(totals(parseProgress(null)), { attempts: 0, hits: 0 })
})
