// Se ejecuta con: `node --test --test-isolation=none tests/catalog.test.ts`
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  CATALOG_FORMAT_VERSION,
  CATALOG_STORE_VERSION,
  emptyCatalog,
  importCatalog,
  movesForCharacter,
  parseCatalog,
  serializeCatalog,
  sourceForMove,
} from '../src/renderer/framedata/catalog.ts'
import { CATALOG_KEY, importCatalogIntoStorage } from '../src/renderer/framedata/catalogStore.ts'
import { loadPackForCharacter } from '../src/renderer/framedata/registry.ts'

const readRepoFile = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8')

const SAMPLE_SOURCE = {
  id: 'td-v1',
  name: 'TekkenDocs API v1',
  url: 'https://tekkendocs.com/api/t8/alisa/framedata',
  license: 'CC BY-SA 4.0',
  gameVersion: '3.03.01',
  retrievedAt: '2026-12-19T10:00:00Z',
}

const sourceB = {
  id: 'wavu-v1',
  name: 'Wavu Wiki',
  url: 'https://wavu.wiki/',
  license: 'CC0 1.0 Universal',
  gameVersion: 'Tekken 8 (parche no declarado en la fuente)',
  retrievedAt: '2026-12-22',
}

const catalogJson = (moves: unknown[], source: unknown = SAMPLE_SOURCE, version: unknown = CATALOG_FORMAT_VERSION) =>
  JSON.stringify({ version, source, moves })

class MemoryStorage {
  private values = new Map<string, string>()
  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.values.set(key, value)
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
  keys(): string[] {
    return [...this.values.keys()].sort()
  }
}

// --- Formato t8-catalog-v1 con archivo de ejemplo real ------------------------

test('importa sample_catalog.json (t8-catalog-v1) con slugs y notación de texto', () => {
  const result = importCatalog(emptyCatalog(), readRepoFile('sample_catalog.json'))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 12)
  assert.equal(result.skipped, 0)
  assert.equal(result.rejected, 0)
  assert.equal(result.conflicts.length, 0)
  assert.equal(result.store.moves.length, 12)
  assert.equal(result.store.sources.length, 1)
  assert.equal(result.store.sources[0].id, 'td-v1')
  assert.deepEqual(
    [...new Set(result.store.moves.map((move) => move.character))].sort(),
    ['Alisa', 'Anna', 'Armor King', 'Asuka'],
  )

  const alisaHeat = result.store.moves.find((move) => move.id === 'alisa-0')!
  assert.ok(alisaHeat)
  assert.equal(alisaHeat.character, 'Alisa')
  assert.equal(alisaHeat.startup, 16)
  assert.equal(alisaHeat.startupText, 'i16')
  assert.equal(alisaHeat.onBlock, 1)
  assert.equal(alisaHeat.onBlockText, '+1')
  assert.equal(alisaHeat.onHit, undefined)
  assert.equal(alisaHeat.onHitText, '+2c')
  assert.equal(alisaHeat.damage, undefined)
  assert.equal(alisaHeat.damageText, '[12;12]')
  assert.equal(alisaHeat.hitLevel, 'mid')
  assert.equal(alisaHeat.hitLevelText, 'm')
  assert.equal(alisaHeat.sourceId, 'td-v1')
  assert.equal(alisaHeat.verificationStatus, 'Fuente comunitaria')

  const empty = result.store.moves.find((move) => move.id === 'alisa-1')!
  assert.ok(empty)
  assert.equal(empty.startup, undefined)
  assert.equal(empty.startupText, undefined)
  assert.equal(empty.onBlock, undefined)
  assert.equal(empty.damage, undefined)
  assert.equal(empty.hitLevel, undefined)
  assert.equal('startup' in empty, false)
  assert.equal('damage' in empty, false)

  const ranged = result.store.moves.find((move) => move.id === 'anna-4')!
  assert.ok(ranged)
  assert.equal(ranged.startup, undefined)
  assert.equal(ranged.startupText, 'i13~14, i22~23')
  assert.equal(ranged.damage, undefined)
  assert.equal(ranged.damageText, '23, 10 (50)')
  assert.equal(ranged.onBlock, -5)

  const armored = result.store.moves.find((move) => move.id === 'armor-king-8')!
  assert.ok(armored)
  assert.equal(armored.character, 'Armor King')
  assert.equal(armored.onBlock, 5)
  assert.equal(armored.onHit, undefined)
  assert.equal(armored.onHitText, '+74a (+58)')
  assert.equal(armored.damage, 25)
  assert.equal(armored.hitLevel, 'high')
})

test('reimportar el mismo catálogo es idempotente', () => {
  const raw = readRepoFile('sample_catalog.json')
  const first = importCatalog(emptyCatalog(), raw)
  assert.equal(first.ok, true)
  if (!first.ok) return
  const second = importCatalog(first.store, raw)
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 12)
  assert.equal(second.rejected, 0)
  assert.equal(second.conflicts.length, 0)
  assert.equal(second.store.moves.length, 12)
  assert.equal(second.store.sources.length, 1)
})

// --- Validación de sobre, fuente y movimientos -------------------------------

test('rechaza JSON inválido, versión no compatible, formato incorrecto y fuente sin procedencia', () => {
  const badJson = importCatalog(emptyCatalog(), '{ roto')
  assert.equal(badJson.ok, false)
  if (!badJson.ok) assert.equal(badJson.error, 'json')

  const noVersion = importCatalog(emptyCatalog(), JSON.stringify({ source: SAMPLE_SOURCE, moves: [] }))
  assert.equal(noVersion.ok, false)
  if (!noVersion.ok) assert.equal(noVersion.error, 'version')

  const otherVersion = importCatalog(emptyCatalog(), JSON.stringify({ version: 't8-catalog-v2', source: SAMPLE_SOURCE, moves: [] }))
  assert.equal(otherVersion.ok, false)
  if (!otherVersion.ok) assert.equal(otherVersion.error, 'version')

  const noMoves = importCatalog(emptyCatalog(), JSON.stringify({ version: CATALOG_FORMAT_VERSION, source: SAMPLE_SOURCE, moves: {} }))
  assert.equal(noMoves.ok, false)
  if (!noMoves.ok) assert.equal(noMoves.error, 'format')

  for (const source of [
    { ...SAMPLE_SOURCE, id: '' },
    { ...SAMPLE_SOURCE, name: '' },
    { ...SAMPLE_SOURCE, license: '' },
    { ...SAMPLE_SOURCE, gameVersion: '' },
    undefined,
  ]) {
    const result = importCatalog(emptyCatalog(), JSON.stringify({ version: CATALOG_FORMAT_VERSION, source, moves: [] }))
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.error, 'format')
  }
})

test('rechaza movimientos sin personaje conocido o sin comando y conserva texto inválido sin rellenar con 0', () => {
  const raw = catalogJson([
    'no-es-objeto',
    { character: 'PersonajeInexistente', command: '1' },
    { character: 'Jin', command: '   ' },
    {
      character: 'Jin',
      command: 'df+2',
      startup: 'abc',
      onBlock: '+2c',
      onHit: '',
      damage: -5,
      hitLevel: 'm,t',
      recovery: 'FC',
      properties: ['Launcher', 'Launcher', 7],
      tags: ['tag-raro'],
    },
  ])
  const result = importCatalog(emptyCatalog(), raw)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.rejected, 3)
  assert.equal(result.added, 1)
  assert.equal(result.store.moves.length, 1)
  const move = result.store.moves[0]
  assert.equal(move.character, 'Jin')
  assert.equal(move.startup, undefined)
  assert.equal(move.startupText, 'abc')
  assert.equal(move.onBlock, undefined)
  assert.equal(move.onBlockText, '+2c')
  assert.equal(move.onHit, undefined)
  assert.equal(move.onHitText, undefined)
  assert.equal(move.damage, undefined)
  assert.equal(move.hitLevel, undefined)
  assert.equal(move.hitLevelText, 'm,t')
  assert.equal(move.recovery, undefined)
  assert.equal(move.recoveryText, 'FC')
  assert.deepEqual(move.properties, ['Launcher'])
  assert.equal(move.sourceId, 'td-v1')
})

test('la importación nunca crea datos personales ni confía en sourceId/estado del movimiento', () => {
  const raw = catalogJson([
    {
      id: 'jin-importado-1',
      character: 'jin',
      command: 'df+2',
      startup: 15,
      verificationStatus: 'Personal',
      sourceId: 'local',
    },
    {
      id: 'jin-importado-2',
      character: 'Jin',
      command: 'df+1',
      verificationStatus: 'Verificado',
    },
  ])
  const result = importCatalog(emptyCatalog(), raw)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 2)
  assert.equal(result.store.moves[0].sourceId, 'td-v1')
  assert.notEqual(result.store.moves[0].sourceId, 'local')
  assert.equal(result.store.moves[0].verificationStatus, 'Fuente comunitaria')
  // Un estado Verificado declarado por el JSON externo no se acepta.
  assert.equal(result.store.moves[1].verificationStatus, 'Pendiente')
})

test('un catálogo externo no puede elevar registros a Verificado y conserva estados permitidos', () => {
  const raw = catalogJson([
    { id: 'jin-v', character: 'Jin', command: '1', verificationStatus: 'Verificado' },
    { id: 'jin-c', character: 'Jin', command: '2', verificationStatus: 'Fuente comunitaria' },
    { id: 'jin-p', character: 'Jin', command: '3', verificationStatus: 'Pendiente' },
    { id: 'jin-x', character: 'Jin', command: '4', verificationStatus: 'Personal' },
  ])
  const result = importCatalog(emptyCatalog(), raw)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 4)
  const byId = new Map(result.store.moves.map((move) => [move.id, move]))
  assert.equal(byId.get('jin-v')!.verificationStatus, 'Pendiente')
  assert.equal(byId.get('jin-c')!.verificationStatus, 'Fuente comunitaria')
  assert.equal(byId.get('jin-p')!.verificationStatus, 'Pendiente')
  assert.equal(byId.get('jin-x')!.verificationStatus, 'Fuente comunitaria')
  assert.ok(result.store.moves.every((move) => move.verificationStatus !== 'Verificado'))

  // Reimportar el mismo catálogo es idempotente y no eleva estados ya guardados.
  const again = importCatalog(result.store, raw)
  assert.equal(again.ok, true)
  if (!again.ok) return
  assert.equal(again.added, 0)
  assert.equal(again.skipped, 4)
  assert.equal(again.conflicts.length, 0)
  assert.equal(again.store.moves.length, 4)
  assert.equal(again.store.moves.find((move) => move.id === 'jin-v')!.verificationStatus, 'Pendiente')

  // Reimportar el mismo movimiento comunitario alegando Verificado no lo eleva.
  const first = importCatalog(emptyCatalog(), catalogJson([{ id: 'jin-c', character: 'Jin', command: '2', verificationStatus: 'Fuente comunitaria' }]))
  assert.equal(first.ok, true)
  if (!first.ok) return
  const second = importCatalog(first.store, catalogJson([{ id: 'jin-c', character: 'Jin', command: '2', verificationStatus: 'Verificado' }]))
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 1)
  assert.equal(second.store.moves[0].verificationStatus, 'Fuente comunitaria')
})

test('parseCatalog degrada estados Verificado o no reconocidos del almacén importado', () => {
  const legacy = JSON.stringify({
    version: CATALOG_STORE_VERSION,
    sources: [SAMPLE_SOURCE],
    moves: [
      { id: 'legacy-v', character: 'Alisa', command: '1', properties: [], sourceId: 'td-v1', verificationStatus: 'Verificado' },
      { id: 'legacy-c', character: 'Alisa', command: '2', properties: [], sourceId: 'td-v1', verificationStatus: 'Fuente comunitaria' },
      { id: 'legacy-p', character: 'Alisa', command: '3', properties: [], sourceId: 'td-v1', verificationStatus: 'Pendiente' },
      { id: 'legacy-x', character: 'Alisa', command: '4', properties: [], sourceId: 'td-v1', verificationStatus: 'Personal' },
      { id: 'legacy-r', character: 'Alisa', command: '5', properties: [], sourceId: 'td-v1', verificationStatus: 'inventado' },
    ],
  })
  const parsed = parseCatalog(legacy)
  assert.equal(parsed.moves.length, 5)
  const byId = new Map(parsed.moves.map((move) => [move.id, move]))
  assert.equal(byId.get('legacy-v')!.verificationStatus, 'Pendiente')
  assert.equal(byId.get('legacy-c')!.verificationStatus, 'Fuente comunitaria')
  assert.equal(byId.get('legacy-p')!.verificationStatus, 'Pendiente')
  assert.equal(byId.get('legacy-x')!.verificationStatus, 'Fuente comunitaria')
  assert.equal(byId.get('legacy-r')!.verificationStatus, 'Fuente comunitaria')
  assert.ok(parsed.moves.every((move) => move.verificationStatus !== 'Verificado'))
})

test('importar un Verificado externo no toca favoritos, Matchup ni otras claves personales', () => {
  const personal = {
    t8_frame_favorites: '["Jin-2,4"]',
    t8_matchup_database_v1: '{"version":1,"records":{"Jin|Kazuya":{"id":"Jin|Kazuya","ownCharacter":"Jin","rivalCharacter":"Kazuya","notes":[{"id":"n1","text":"Nota personal","infoClass":"personal","at":1}],"dangerousMoves":[],"strategy":{"tips":"Castiga df+1"},"history":[]}}}',
  }
  const storage = new MemoryStorage(personal)
  const raw = catalogJson([{ id: 'jin-v', character: 'Jin', command: '1', verificationStatus: 'Verificado' }])
  const result = importCatalogIntoStorage(raw, storage)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 1)
  for (const [key, value] of Object.entries(personal)) assert.equal(storage.getItem(key), value)
  assert.deepEqual(storage.keys(), [...Object.keys(personal), CATALOG_KEY].sort())
  const stored = parseCatalog(storage.getItem(CATALOG_KEY))
  assert.equal(stored.moves[0].verificationStatus, 'Pendiente')
})

// --- Conflictos y deduplicación ---------------------------------------------

test('detecta conflictos entre fuentes, no sobrescribe el dato previo y es idempotente al repetir', () => {
  const base = {
    id: 'alisa-1',
    character: 'Alisa',
    name: 'Jab',
    command: '1',
    startup: 10,
    onBlock: -5,
    onHit: 8,
    damage: 5,
    hitLevel: 'high',
  }
  const first = importCatalog(emptyCatalog(), catalogJson([base]))
  assert.equal(first.ok, true)
  if (!first.ok) return

  const incoming = catalogJson([{ ...base, startup: 12, onBlock: -7, onHit: 9, damage: 6, hitLevel: 'mid' }], sourceB)
  const conflict = importCatalog(first.store, incoming)
  assert.equal(conflict.ok, true)
  if (!conflict.ok) return
  assert.equal(conflict.added, 0)
  assert.equal(conflict.skipped, 0)
  assert.equal(conflict.rejected, 0)
  assert.equal(conflict.conflicts.length, 5)
  assert.ok(conflict.conflicts.every((item) => item.resolution === 'Pendiente'))
  assert.equal(conflict.conflicts[0].sourceA, 'td-v1')
  assert.equal(conflict.conflicts[0].sourceB, 'wavu-v1')
  assert.equal(conflict.store.moves.length, 1)
  const kept = conflict.store.moves[0]
  assert.equal(kept.startup, 10)
  assert.equal(kept.onBlock, -5)
  assert.equal(kept.damage, 5)
  assert.equal(kept.hitLevel, 'high')
  assert.equal(kept.sourceId, 'td-v1')
  assert.equal(kept.verificationStatus, 'Pendiente')
  assert.equal(kept.conflicts?.length, 5)
  assert.equal(conflict.store.sources.length, 2)

  const repeated = importCatalog(conflict.store, incoming)
  assert.equal(repeated.ok, true)
  if (!repeated.ok) return
  assert.equal(repeated.added, 0)
  assert.equal(repeated.skipped, 1)
  assert.equal(repeated.conflicts.length, 0)
  assert.equal(repeated.store.moves.length, 1)
  assert.equal(repeated.store.moves[0].conflicts?.length, 5)
})

test('el mismo movimiento de otra fuente con valores idénticos se omite sin conflicto', () => {
  const move = { id: 'jin-1', character: 'Jin', command: '1', startup: 10, onBlock: 1, damage: 5 }
  const first = importCatalog(emptyCatalog(), catalogJson([move]))
  assert.equal(first.ok, true)
  if (!first.ok) return
  const second = importCatalog(first.store, catalogJson([{ ...move, character: 'jin' }], sourceB))
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 1)
  assert.equal(second.conflicts.length, 0)
  assert.equal(second.store.moves.length, 1)
  assert.equal(second.store.sources.length, 1)
})

test('deduplica por clave semántica, separa personajes y genera ids estables cuando faltan', () => {
  const first = importCatalog(emptyCatalog(), catalogJson([
    { id: 'a-1', character: 'Jin', command: '1', name: 'Jab' },
    { id: 'b-1', character: 'Jin', command: '1', name: 'Jab' },
    { character: 'Jin', command: 'df+1', name: 'Mid Left Punch' },
    { character: 'Kazuya', command: '1', name: 'Jab' },
  ]))
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.added, 3)
  assert.equal(first.skipped, 1)
  assert.equal(first.rejected, 0)
  assert.ok(first.store.moves[1].id.startsWith('cat-'))
  assert.equal(first.store.moves[1].sourceId, 'td-v1')
  const generatedId = first.store.moves[1].id

  const second = importCatalog(first.store, catalogJson([
    { character: 'Jin', command: 'df+1', name: 'Mid Left Punch' },
    { character: 'Kazuya', command: '1', name: 'Jab' },
  ]))
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 2)
  assert.equal(second.store.moves.length, 3)
  assert.equal(second.store.moves[1].id, generatedId)
})

// --- Serialización y persistencia -------------------------------------------

test('serializeCatalog/parseCatalog conservan la tienda y toleran datos corruptos', () => {
  const result = importCatalog(emptyCatalog(), readRepoFile('sample_catalog.json'))
  assert.equal(result.ok, true)
  if (!result.ok) return
  const serialized = serializeCatalog(result.store)
  const parsedJson = JSON.parse(serialized)
  assert.equal(parsedJson.version, CATALOG_STORE_VERSION)
  assert.equal(parsedJson.moves.length, 12)
  assert.equal(parsedJson.sources.length, 1)
  const restored = parseCatalog(serialized)
  assert.deepEqual(restored, result.store)

  assert.deepEqual(parseCatalog(null), emptyCatalog())
  assert.deepEqual(parseCatalog('{ roto'), emptyCatalog())
  assert.deepEqual(parseCatalog(JSON.stringify({ version: 99, sources: [], moves: [] })), emptyCatalog())
  assert.deepEqual(parseCatalog(JSON.stringify({ version: CATALOG_STORE_VERSION, sources: 'x', moves: [] })), emptyCatalog())
})

test('el catálogo estático real de Wavu se importa, valida y es idempotente', () => {
  const raw = readRepoFile('src/renderer/framedata/data/wavu-catalog-v1.json')
  const parsed = JSON.parse(raw)
  assert.equal(parsed.version, CATALOG_FORMAT_VERSION)
  assert.equal(parsed.source.id, 'wavu-t8')
  assert.match(parsed.source.license, /CC0/i)
  assert.match(parsed.source.gameVersion, /no declarado/i)
  assert.equal(parsed.moves.length, 6018)

  const first = importCatalog(emptyCatalog(), raw)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.added, 6018)
  assert.equal(first.rejected, 0)
  assert.equal(first.conflicts.length, 0)
  assert.equal(first.store.moves.length, 6018)
  assert.equal(first.store.sources[0].retrievedAt, '2026-12-22')
  assert.equal(new Set(first.store.moves.map((move) => move.character)).size, 43)
  assert.equal(first.store.moves.some((move) => move.character === 'Yujiro Hanma'), false)
  assert.ok(first.store.moves.every((move) => move.verificationStatus !== 'Verificado'))

  const jinHeat = first.store.moves.find((move) => move.id === 'Jin-H.2+3')!
  assert.ok(jinHeat)
  assert.equal(jinHeat.character, 'Jin')
  assert.equal(jinHeat.startup, undefined)
  assert.equal(jinHeat.startupText, 'i15~16')
  assert.equal(jinHeat.onBlock, 3)
  assert.equal(jinHeat.onBlockText, '+3')
  assert.equal(jinHeat.damage, 57)
  assert.equal(jinHeat.hitLevelText, 'm,h,m')
  assert.equal(jinHeat.verificationStatus, 'Fuente comunitaria')
  const multi = first.store.moves.find((move) => move.id === 'Jin-df+2,H.1+2')!
  assert.equal(multi.damage, undefined)
  assert.equal(multi.damageText, '12,25')

  const second = importCatalog(first.store, raw)
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 6018)
  assert.equal(second.conflicts.length, 0)
})

test('importCatalogIntoStorage escribe solo t8_frame_catalog_v1 y preserva los datos personales', () => {
  assert.equal(CATALOG_KEY, 't8_frame_catalog_v1')
  assert.notEqual(CATALOG_KEY, 't8_frame_favorites')
  const personal: Record<string, string> = {
    t8_frame_favorites: '["Jin-2,4"]',
    t8_framedata_local_v1: '{"version":1,"moves":[{"id":"local-1"}]}',
    t8_punishment_exercises_v1: '{"version":1,"exercises":[{"id":"lpx-1"}]}',
    t8_punishment_progress_v1: '{"version":1,"entries":{"k":{"attempts":1,"hits":1,"lastAt":1}}}',
    t8_matchup_database_v1: '{"version":1,"records":{"Jin|Kazuya":{"id":"Jin|Kazuya"}}}',
  }
  const storage = new MemoryStorage(personal)
  const raw = readRepoFile('sample_catalog.json')
  const first = importCatalogIntoStorage(raw, storage)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.added, 12)
  for (const [key, value] of Object.entries(personal)) assert.equal(storage.getItem(key), value)
  assert.deepEqual(storage.keys(), [...Object.keys(personal), CATALOG_KEY].sort())
  assert.ok(storage.getItem(CATALOG_KEY)?.includes('alisa-0'))

  const second = importCatalogIntoStorage(raw, storage)
  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.added, 0)
  assert.equal(second.skipped, 12)
  for (const [key, value] of Object.entries(personal)) assert.equal(storage.getItem(key), value)
  assert.equal(parseCatalog(storage.getItem(CATALOG_KEY)).moves.length, 12)
})

// --- Resolución común para los 3 módulos ------------------------------------

test('movesForCharacter suma el catálogo importado sin pisar los packs verificados', async () => {
  const pack = await loadPackForCharacter('Jin')
  const alisaPack = await loadPackForCharacter('Alisa')
  assert.ok(pack)
  assert.ok(alisaPack)
  const imported = catalogJson([
    { id: 'Jin-H.2+3', character: 'Jin', command: 'H.2+3', name: 'Importado que no debe pisar', startup: 99 },
    { id: 'jin-nuevo-importado', character: 'Jin', command: 'df+4', startup: 12 },
    { id: 'alisa-importado-nuevo', character: 'Alisa', command: '2+3', startup: 16 },
    { id: 'yujiro-importado', character: 'Yujiro Hanma', command: '1', startup: 10 },
  ])
  const result = importCatalog(emptyCatalog(), imported)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.added, 4)
  const jinMoves = movesForCharacter('Jin', result.store)
  assert.equal(jinMoves.length, pack.moves.length + 1)
  const existing = jinMoves.find((move) => move.id === 'Jin-H.2+3')!
  assert.equal(existing.sourceId, 'wavu-t8')
  assert.equal(existing.name, pack.moves.find((move) => move.id === 'Jin-H.2+3')!.name)
  assert.equal(existing.verificationStatus, 'Fuente comunitaria')
  assert.equal(jinMoves.some((move) => move.id === 'jin-nuevo-importado'), true)

  const alisaMoves = movesForCharacter('Alisa', result.store)
  assert.equal(alisaMoves.length, alisaPack.moves.length + 1)
  assert.equal(alisaMoves.some((move) => move.id === 'alisa-importado-nuevo' && move.sourceId === 'td-v1'), true)
  assert.equal(alisaMoves.some((move) => move.id === alisaPack.moves[0].id && move.sourceId === 'wavu-t8'), true)

  // Yujiro Hanma no tiene pack real: solo existe si se importa explícitamente.
  assert.deepEqual(movesForCharacter('Yujiro Hanma', result.store).map((move) => move.id), ['yujiro-importado'])

  // La procedencia se resuelve por pack verificado o por catálogo importado.
  assert.equal(sourceForMove(existing, result.store)?.id, 'wavu-t8')
  assert.equal(sourceForMove(jinMoves.find((move) => move.id === 'jin-nuevo-importado')!, result.store)?.id, 'td-v1')
  assert.equal(sourceForMove(alisaMoves.find((move) => move.id === 'alisa-importado-nuevo')!, result.store)?.id, 'td-v1')
  assert.equal(sourceForMove({ ...existing, sourceId: 'local' }, result.store), undefined)
})

test('los locales es/en/pt incluyen las claves del catálogo y de castigos de fuente', () => {
  for (const lang of ['es', 'en', 'pt']) {
    const locale = JSON.parse(readRepoFile(`src/renderer/locales/${lang}.json`))
    for (const key of ['open', 'title', 'hint', 'placeholder', 'file', 'import', 'close', 'result', 'error_json', 'error_version', 'error_format', 'empty', 'sources', 'personal_safe']) {
      assert.equal(typeof locale.catalog?.[key], 'string', `${lang}.catalog.${key}`)
    }
    for (const key of ['source_punishers', 'no_source_punishers', 'source_standing', 'source_crouching', 'source_back', 'source_grounded']) {
      assert.equal(typeof locale.punishment?.[key], 'string', `${lang}.punishment.${key}`)
    }
  }
})
