import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { movesForCharacter, parseCatalog, sourceForMove } from '../src/renderer/framedata/catalog.ts'
import { CATALOG_KEY, importCatalogIntoStorage } from '../src/renderer/framedata/catalogStore.ts'
import { loadPackForCharacter } from '../src/renderer/framedata/registry.ts'
import {
  MATCHUP_KEY,
  MATCHUP_VERSION,
  addDangerousMove,
  addMatchupNote,
  createMatchup,
  deleteMatchup,
  deleteMatchupNote,
  derivedPunishments,
  emptyMatchupDatabase,
  listMatchups,
  matchupId,
  parseMatchupDatabase,
  removeDangerousMove,
  rivalThrows,
  toggleMatchupFavorite,
  updateDangerousMove,
  updateMatchup,
  updateMatchupNote,
  type MatchupDatabase,
} from '../src/renderer/framedata/matchup.ts'

const create = (own: string, rival: string, now = 100): MatchupDatabase => {
  const result = createMatchup(emptyMatchupDatabase(), own, rival, now)
  assert.ok(result.ok)
  return result.db
}

// --- Crear, editar y eliminar -------------------------------------------------

test('crea, edita y elimina un enfrentamiento', () => {
  let db = create('Jin', 'Kazuya')
  const id = matchupId('Jin', 'Kazuya')
  const record = db.records[id]
  assert.equal(record.ownCharacter, 'Jin')
  assert.equal(record.rivalCharacter, 'Kazuya')
  assert.equal(record.difficulty, 0)
  assert.equal(record.history.length, 1)

  // Editar (dificultad acotada y estrategia parcial)
  const updated = updateMatchup(db, id, { difficulty: 9, confidence: 130, strategy: { tips: 'Usa b+2' } }, 200)
  assert.ok(updated.ok)
  db = updated.db
  assert.equal(db.records[id].difficulty, 5)
  assert.equal(db.records[id].confidence, 100)
  assert.equal(db.records[id].strategy.tips, 'Usa b+2')
  assert.equal(db.records[id].updatedAt, 200)

  // Eliminar
  const deleted = deleteMatchup(db, id)
  assert.ok(deleted.ok)
  assert.deepEqual(deleted.db.records, {})
  // Eliminar dos veces falla de forma controlada
  assert.equal(deleteMatchup(deleted.db, id).ok, false)
})

test('rechaza personajes inválidos, repetidos o inexistentes', () => {
  assert.equal(createMatchup(emptyMatchupDatabase(), 'NoExiste', 'Jin').ok, false)
  const same = createMatchup(emptyMatchupDatabase(), 'Jin', 'Jin')
  assert.equal(same.ok, false)
  if (!same.ok) assert.equal(same.error, 'same_character')
  // Crear dos veces la misma ficha es idempotente
  const db = create('Jin', 'Kazuya')
  const again = createMatchup(db, 'Jin', 'Kazuya')
  assert.ok(again.ok)
  assert.equal(Object.keys(again.db.records).length, 1)
  assert.equal(updateMatchup(db, 'Jin|Reina', { difficulty: 1 }).ok, false)
})

// --- Clasificación de la información ----------------------------------------

test('una nota solo es verificada con fuente y versión', () => {
  let db = create('Jin', 'Kazuya')
  const id = matchupId('Jin', 'Kazuya')

  // Personal: siempre permitida
  const personal = addMatchupNote(db, id, { text: 'Cuidado con el df+1', infoClass: 'personal' })
  assert.ok(personal.ok)
  db = personal.db

  // Pendiente: permitida
  const pending = addMatchupNote(db, id, { text: 'Comprobar si es seguro', infoClass: 'pending' })
  assert.ok(pending.ok)
  db = pending.db

  // Verificada sin fuente/versión: rechazada (no se convierte en dato técnico)
  const bad = addMatchupNote(db, id, { text: 'Es -12', infoClass: 'verified' })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.error, 'verified_needs_source')

  // Verificada con fuente y versión: aceptada
  const good = addMatchupNote(db, id, { text: 'Es -12', infoClass: 'verified', source: 'Wavu', version: 'Tekken 8' })
  assert.ok(good.ok)
  db = good.db

  const classes = db.records[id].notes.map((n) => n.infoClass).sort()
  assert.deepEqual(classes, ['pending', 'personal', 'verified'])
})

test('movimientos peligrosos: alta y baja con clasificación', () => {
  let db = create('Jin', 'Kazuya')
  const id = matchupId('Jin', 'Kazuya')
  const added = addDangerousMove(db, id, { name: 'Laser', command: 'df+2', response: 'bloquear', infoClass: 'personal' })
  assert.ok(added.ok)
  db = added.db
  assert.equal(db.records[id].dangerousMoves.length, 1)
  const moveId = db.records[id].dangerousMoves[0].id
  const removed = removeDangerousMove(db, id, moveId)
  assert.ok(removed.ok)
  assert.equal(removed.db.records[id].dangerousMoves.length, 0)
})

test('edita y elimina notas conservando la clasificación y la validación', () => {
  let db = create('Jin', 'Kazuya', 100)
  const id = matchupId('Jin', 'Kazuya')
  const added = addMatchupNote(db, id, { text: 'Nota inicial', infoClass: 'personal' }, 110)
  assert.ok(added.ok)
  db = added.db
  const noteId = db.records[id].notes[0].id

  // Editar texto mantiene id y no convierte una nota personal en verificada.
  const edited = updateMatchupNote(db, id, noteId, { text: 'Nota corregida', infoClass: 'pending' }, 120)
  assert.ok(edited.ok)
  db = edited.db
  assert.equal(db.records[id].notes[0].id, noteId)
  assert.equal(db.records[id].notes[0].text, 'Nota corregida')
  assert.equal(db.records[id].notes[0].infoClass, 'pending')
  assert.equal(db.records[id].updatedAt, 120)

  // Verificada sin fuente/versión se rechaza; con ambas se acepta.
  const bad = updateMatchupNote(db, id, noteId, { text: 'Es -12', infoClass: 'verified' }, 125)
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.error, 'verified_needs_source')
  const verified = updateMatchupNote(db, id, noteId, { text: 'Es -12', infoClass: 'verified', source: 'Wavu', version: 'Tekken 8' }, 130)
  assert.ok(verified.ok)
  db = verified.db
  assert.equal(db.records[id].notes[0].source, 'Wavu')
  assert.equal(db.records[id].notes[0].version, 'Tekken 8')

  // Texto vacío rechazado de forma explícita.
  const empty = updateMatchupNote(db, id, noteId, { text: '   ', infoClass: 'personal' }, 135)
  assert.equal(empty.ok, false)
  if (!empty.ok) assert.equal(empty.error, 'empty_text')
  const missing = updateMatchupNote(db, id, 'no-existe', { text: 'x', infoClass: 'personal' }, 136)
  assert.equal(missing.ok, false)

  // Eliminar nota y comprobar que no afecta a otras notas ni a la persistencia.
  const second = addMatchupNote(db, id, { text: 'Otra nota', infoClass: 'personal' }, 140)
  assert.ok(second.ok)
  db = second.db
  const deleted = deleteMatchupNote(db, id, noteId, 150)
  assert.ok(deleted.ok)
  db = deleted.db
  assert.deepEqual(db.records[id].notes.map((n) => n.text), ['Otra nota'])
  const restored = parseMatchupDatabase(JSON.stringify(db))
  assert.deepEqual(restored.records[id].notes, db.records[id].notes)
  assert.equal(deleteMatchupNote(db, id, noteId).ok, false)
})

test('edita movimientos peligrosos conservando id y propiedades', () => {
  let db = create('Jin', 'Kazuya', 100)
  const id = matchupId('Jin', 'Kazuya')
  const added = addDangerousMove(db, id, { name: 'Laser', command: 'df+2', response: 'bloquear', infoClass: 'personal' }, 110)
  assert.ok(added.ok)
  db = added.db
  const moveId = db.records[id].dangerousMoves[0].id

  const edited = updateDangerousMove(db, id, moveId, { name: 'Laser alto', command: 'df+2', response: 'lado', infoClass: 'pending' }, 120)
  assert.ok(edited.ok)
  db = edited.db
  assert.equal(db.records[id].dangerousMoves[0].id, moveId)
  assert.equal(db.records[id].dangerousMoves[0].name, 'Laser alto')
  assert.equal(db.records[id].dangerousMoves[0].response, 'lado')
  assert.equal(db.records[id].dangerousMoves[0].infoClass, 'pending')
  assert.equal(db.records[id].dangerousMoves[0].at, 110)

  const badVerified = updateDangerousMove(db, id, moveId, { name: 'Laser', command: 'df+2', infoClass: 'verified' }, 130)
  assert.equal(badVerified.ok, false)
  if (!badVerified.ok) assert.equal(badVerified.error, 'verified_needs_source')
  const goodVerified = updateDangerousMove(db, id, moveId, { name: 'Laser', command: 'df+2', infoClass: 'verified', source: 'Wavu', version: 'Tekken 8' }, 140)
  assert.ok(goodVerified.ok)
  db = goodVerified.db
  assert.equal(db.records[id].dangerousMoves[0].source, 'Wavu')
  const emptyCommand = updateDangerousMove(db, id, moveId, { name: 'x', command: '  ', infoClass: 'personal' }, 150)
  assert.equal(emptyCommand.ok, false)
  if (!emptyCommand.ok) assert.equal(emptyCommand.error, 'empty_text')
  assert.equal(updateDangerousMove(db, id, 'no-existe', { name: 'x', command: '1', infoClass: 'personal' }).ok, false)
})

test('la persistencia de Matchup conserva todos los campos tras editar', () => {
  let db = create('Jin', 'Kazuya', 100)
  const id = matchupId('Jin', 'Kazuya')
  const withData = updateMatchup(db, id, { difficulty: 4, confidence: 80, favorite: true, strategy: { tips: 'Castiga df+1', gameplan: 'Presión' } }, 200)
  assert.ok(withData.ok)
  db = withData.db
  const note = addMatchupNote(db, id, { text: 'Nota', infoClass: 'personal' }, 210)
  assert.ok(note.ok)
  db = note.db
  const move = addDangerousMove(db, id, { name: 'Laser', command: 'df+2', response: 'lado', infoClass: 'personal' }, 220)
  assert.ok(move.ok)
  db = move.db
  const restored = parseMatchupDatabase(JSON.stringify(db))
  const record = restored.records[id]
  assert.equal(record.difficulty, 4)
  assert.equal(record.confidence, 80)
  assert.equal(record.favorite, true)
  assert.equal(record.strategy.tips, 'Castiga df+1')
  assert.equal(record.strategy.gameplan, 'Presión')
  assert.equal(record.notes.length, 1)
  assert.equal(record.dangerousMoves.length, 1)
  assert.ok(record.history.length >= 4)
  // La clave y la versión no cambian.
  assert.equal(MATCHUP_KEY, 't8_matchup_database_v1')
  assert.equal(MATCHUP_VERSION, 1)
  assert.equal(restored.version, MATCHUP_VERSION)
})

// --- Integración con registros vacíos F4.24–F4.26 ---------------------------

test('la integración con registros vacíos no fabrica datos', () => {
  // Sin paquetes de frame data ni de agarres: no hay castigos ni agarres.
  assert.deepEqual(derivedPunishments([], []), [])
  assert.deepEqual(rivalThrows('Kazuya'), [])
})

// --- Integración M1-B con packs reales y catálogo importado -----------------

test('derivedPunishments con los packs reales calcula castigos verificables', async () => {
  await loadPackForCharacter('Jin')
  await loadPackForCharacter('Kazuya')
  const jinMoves = movesForCharacter('Jin')
  const kazuyaMoves = movesForCharacter('Kazuya')
  assert.equal(jinMoves.length, 123)
  assert.equal(kazuyaMoves.length, 112)
  const derived = derivedPunishments(jinMoves, kazuyaMoves)
  assert.ok(derived.length > 0)
  const target = derived.find((item) => item.rival.id === 'Kazuya-H.2+3')
  assert.ok(target)
  assert.equal(target.rival.onBlock, -14)
  assert.ok(target.options.length > 0)
  assert.ok(target.options.some((option) => option.response.id === 'Jin-2,4' && option.startup === 10 && option.window === 14))
  assert.ok(target.options.every((option) => option.startup <= 14 && option.window === 14))
})

test('importar catálogo añade datos sin tocar t8_matchup_database_v1', async () => {
  await loadPackForCharacter('Jin')
  await loadPackForCharacter('Kazuya')
  await loadPackForCharacter('Alisa')
  const personal = create('Jin', 'Kazuya', 500)
  const updated = updateMatchup(personal, 'Jin|Kazuya', { difficulty: 4, favorite: true, strategy: { tips: 'Castiga df+1' } }, 510)
  assert.ok(updated.ok)
  const noted = addMatchupNote(updated.db, 'Jin|Kazuya', { text: 'Nota personal', infoClass: 'personal' }, 520)
  assert.ok(noted.ok)
  const personalRaw = JSON.stringify(noted.db)

  const data = new Map<string, string>([[MATCHUP_KEY, personalRaw]])
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  const sample = readFileSync(resolve('sample_catalog.json'), 'utf8')
  const result = importCatalogIntoStorage(sample, storage)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 12)
  assert.equal(data.get(MATCHUP_KEY), personalRaw)
  assert.deepEqual(JSON.parse(data.get(MATCHUP_KEY) ?? ''), JSON.parse(personalRaw))
  assert.equal(data.get(CATALOG_KEY), JSON.stringify(result.store))

  const store = parseCatalog(data.get(CATALOG_KEY))
  const alisa = movesForCharacter('Alisa', store)
  assert.ok(alisa.length > 0)
  assert.ok(alisa.some((move) => move.id === 'alisa-0'))
  // Los packs reales van primero; el movimiento importado conserva su fuente.
  assert.equal(sourceForMove(alisa.find((move) => move.id === 'alisa-0')!, store)?.id, 'td-v1')
  // La ficha personal recuperada conserva estrategia y notas.
  const restored = parseMatchupDatabase(data.get(MATCHUP_KEY))
  assert.equal(restored.records['Jin|Kazuya'].difficulty, 4)
  assert.equal(restored.records['Jin|Kazuya'].notes.length, 1)
  assert.equal(restored.records['Jin|Kazuya'].strategy.tips, 'Castiga df+1')
})

// --- Persistencia -----------------------------------------------------------

test('persistencia: guarda y recupera', () => {
  const db = create('Jin', 'Kazuya')
  const restored = parseMatchupDatabase(JSON.stringify(db))
  assert.deepEqual(restored.records, db.records)
})

test('tolerancia a datos corruptos o versiones desconocidas', () => {
  assert.deepEqual(parseMatchupDatabase(null).records, {})
  assert.deepEqual(parseMatchupDatabase('{ roto').records, {})
  assert.deepEqual(parseMatchupDatabase(JSON.stringify({ version: 99, records: {} })).records, {})

  const mixed = JSON.stringify({
    version: MATCHUP_VERSION,
    records: {
      'Jin|Kazuya': { ownCharacter: 'Jin', rivalCharacter: 'Kazuya', difficulty: 3, confidence: 50, favorite: true, strategy: { tips: 'x' }, dangerousMoves: [{ command: 'df+2', infoClass: 'personal' }], notes: [{ text: 'n', infoClass: 'personal' }], history: [], createdAt: 1, updatedAt: 2 },
      'Jin|Jin': { ownCharacter: 'Jin', rivalCharacter: 'Jin' },
      'Fantasma|Jin': { ownCharacter: 'Fantasma', rivalCharacter: 'Jin' },
      'clave-mala': { ownCharacter: 'Jin', rivalCharacter: 'Reina' },
      'Kazuya|Jin': { ownCharacter: 'Kazuya', rivalCharacter: 'Jin', notes: 'no-array', strategy: 'no-objeto' },
    },
  })
  const parsed = parseMatchupDatabase(mixed)
  // Solo se acepta la ficha coherente y con personajes conocidos.
  assert.deepEqual(Object.keys(parsed.records).sort(), ['Jin|Kazuya', 'Kazuya|Jin'])
  assert.equal(parsed.records['Jin|Kazuya'].favorite, true)
  assert.equal(parsed.records['Kazuya|Jin'].notes.length, 0)
})

test('datos técnicos y personales se mantienen separados', () => {
  let db = create('Jin', 'Kazuya')
  const id = matchupId('Jin', 'Kazuya')
  const note = addMatchupNote(db, id, { text: 'mi nota', infoClass: 'personal' })
  assert.ok(note.ok)
  db = note.db
  const record = db.records[id]
  // Lo personal vive en la ficha del usuario, con su clasificación explícita.
  assert.equal(record.notes[0].infoClass, 'personal')
  // La base tiene su propia clave, separada de las de los otros módulos.
  assert.equal(MATCHUP_KEY, 't8_matchup_database_v1')
  assert.notEqual(MATCHUP_KEY, 't8_punishment_progress_v1')
  assert.notEqual(MATCHUP_KEY, 't8_frame_favorites')
})

// --- Favoritos y filtros ----------------------------------------------------

test('favoritos y filtros de la lista', () => {
  let db = create('Jin', 'Kazuya', 100)
  const second = createMatchup(db, 'Reina', 'Jin', 200)
  assert.ok(second.ok)
  db = second.db
  const id = matchupId('Jin', 'Kazuya')
  const toggled = toggleMatchupFavorite(db, id, 300)
  assert.ok(toggled.ok)
  db = toggled.db
  assert.equal(db.records[id].favorite, true)

  assert.deepEqual(listMatchups(db, { onlyFavorites: true }).map((r) => r.id), [id])
  assert.deepEqual(listMatchups(db, { character: 'Jin' }).map((r) => r.id).sort(), [id, matchupId('Reina', 'Jin')])
  assert.deepEqual(listMatchups(db, { query: 'reina' }).map((r) => r.id), [matchupId('Reina', 'Jin')])
  // Orden por última actualización (la ficha tocada en 300 va primero)
  assert.equal(listMatchups(db)[0].id, id)
})
