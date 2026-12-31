import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  MOVE_COMPLETENESS_FIELDS,
  completenessOfMove,
  matchupFrameViewState,
  queryMatchupMoves,
} from '../src/renderer/framedata/matchupFrameData.ts'
import { emptyCatalog, importCatalog, movesForCharacter, parseCatalog } from '../src/renderer/framedata/catalog.ts'
import { CATALOG_KEY, importCatalogIntoStorage } from '../src/renderer/framedata/catalogStore.ts'
import { hasPackForCharacter, loadPackForCharacter } from '../src/renderer/framedata/registry.ts'
import {
  MATCHUP_KEY,
  addMatchupNote,
  createMatchup,
  emptyMatchupDatabase,
  parseMatchupDatabase,
  updateMatchup,
} from '../src/renderer/framedata/matchup.ts'
import type { MoveRecord } from '../src/renderer/framedata/types.ts'

const move = (partial: Partial<MoveRecord> & { id: string; command: string }): MoveRecord => ({
  character: 'Jin',
  properties: [],
  sourceId: 'test',
  ...partial,
})

test('completenessOfMove distingue completo, parcial y textos en blanco', () => {
  assert.deepEqual(
    [...MOVE_COMPLETENESS_FIELDS],
    ['startup', 'onBlock', 'onHit', 'damage', 'hitLevel', 'recovery'],
  )

  const complete = move({
    id: 'completo',
    command: '1',
    startup: 10,
    onBlock: -3,
    onHitText: '+6',
    damageText: '9,20',
    hitLevelText: 'h, ,h',
    recovery: 21,
  })
  assert.deepEqual(completenessOfMove(complete), { completeness: 'complete', missingFields: [] })

  const partial = move({
    id: 'parcial',
    command: '2',
    startupText: '   ',
    onBlockText: '-12~-14',
    onHit: undefined,
    damage: 12,
    hitLevel: undefined,
    recovery: undefined,
    recoveryText: '',
  })
  assert.deepEqual(completenessOfMove(partial), {
    completeness: 'partial',
    missingFields: ['startup', 'onHit', 'hitLevel', 'recovery'],
  })
})

test('consulta el pack real de Jin con textos originales y procedencia comunitaria', async () => {
  await loadPackForCharacter('Jin')

  const range = queryMatchupMoves('Jin', 'JIN-H.2+3')
  assert.equal(range.character, 'Jin')
  assert.equal(range.total, 123)
  const h = range.matches.find((item) => item.move.id === 'Jin-H.2+3')
  assert.ok(h)
  assert.equal(h.move.id, 'Jin-H.2+3')
  assert.equal(h.completeness, 'complete')
  assert.deepEqual(h.missingFields, [])
  assert.equal(h.startup, 'i15~16')
  assert.equal(h.onBlock, '+3')
  assert.equal(h.onHit, '+0d')
  assert.equal(h.damage, '57')
  assert.equal(h.hitLevel, 'm,h,m')
  assert.equal(h.recovery, '33')
  assert.equal(h.verificationStatus, 'Fuente comunitaria')
  assert.equal(h.sourceName, 'Wavu Wiki — Tekken 8 movelists')

  const multi = queryMatchupMoves('Jin', 'Jin-2,4')
  const m = multi.matches.find((item) => item.move.id === 'Jin-2,4')
  assert.ok(m)
  assert.equal(m.completeness, 'complete')
  assert.equal(m.startup, '10')
  assert.equal(m.onBlock, '-13')
  assert.equal(m.onHit, '+7')
  assert.equal(m.damage, '9,20')
  assert.equal(m.hitLevel, 'h, ,h')
  assert.equal(m.recovery, '33')
  assert.equal(m.verificationStatus, 'Fuente comunitaria')
  assert.equal(m.sourceName, 'Wavu Wiki — Tekken 8 movelists')
  assert.notEqual(m.verificationStatus, 'Verificado')

  const partial = queryMatchupMoves('Jin', 'Jin-1,2')
  const p = partial.matches.find((item) => item.move.id === 'Jin-1,2')
  assert.ok(p)
  assert.equal(p.completeness, 'partial')
  assert.deepEqual(p.missingFields, ['startup'])
  assert.equal(p.startup, '—')
  assert.equal(p.onBlock, '-3')
  assert.equal(p.onHit, '+6')
  assert.equal(p.damage, '12')
  assert.equal(p.hitLevel, ',h')
  assert.equal(p.recovery, '21')

  const missing = queryMatchupMoves('Jin', 'zzz-no-existe')
  assert.equal(missing.total, 123)
  assert.deepEqual(missing.matches, [])
})

test('catálogo importado se consulta sin escribir ni mutar el catálogo', () => {
  const sample = readFileSync(resolve('sample_catalog.json'), 'utf8')
  const imported = importCatalog(emptyCatalog(), sample)
  assert.ok(imported.ok)
  const store = imported.store
  const before = JSON.stringify(store)

  // total = movimientos del pack verificado + importados no duplicados; el pack depende del estado del proceso (--test-isolation=none)
  const result = queryMatchupMoves('Alisa', 'alisa-0', store)
  assert.equal(result.total, movesForCharacter('Alisa', store).length)
  assert.equal(result.matches.length, 1)
  const first = result.matches[0]
  assert.equal(first.move.id, 'alisa-0')
  assert.equal(first.sourceName, 'TekkenDocs API v1')
  assert.equal(first.verificationStatus, 'Fuente comunitaria')
  assert.equal(first.completeness, 'partial')
  assert.ok(first.missingFields.includes('recovery'))
  assert.equal(JSON.stringify(store), before)
})

test('la consulta de Matchup no toca t8_matchup_database_v1 ni el catálogo persistido', async () => {
  await loadPackForCharacter('Jin')
  await loadPackForCharacter('Kazuya')

  let db = emptyMatchupDatabase()
  const created = createMatchup(db, 'Jin', 'Kazuya', 100)
  assert.ok(created.ok)
  db = created.db
  const updated = updateMatchup(db, 'Jin|Kazuya', { difficulty: 4, favorite: true, strategy: { tips: 'Castiga df+1' } }, 110)
  assert.ok(updated.ok)
  db = updated.db
  const noted = addMatchupNote(db, 'Jin|Kazuya', { text: 'Nota personal', infoClass: 'personal' }, 120)
  assert.ok(noted.ok)
  db = noted.db

  const data = new Map<string, string>([[MATCHUP_KEY, JSON.stringify(db)]])
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  const sample = readFileSync(resolve('sample_catalog.json'), 'utf8')
  const imported = importCatalogIntoStorage(sample, storage)
  assert.equal(imported.ok, true)

  const matchupBefore = data.get(MATCHUP_KEY)
  const catalogBefore = data.get(CATALOG_KEY)
  assert.ok(matchupBefore)
  assert.ok(catalogBefore)

  const catalogStore = parseCatalog(catalogBefore)
  const catalogJsonBefore = JSON.stringify(catalogStore)
  const own = queryMatchupMoves('Jin', 'Jin-H.2+3', catalogStore)
  const rival = queryMatchupMoves('Kazuya', 'Kazuya-H.2+3', catalogStore)
  const ownMatch = own.matches.find((item) => item.move.id === 'Jin-H.2+3')
  const rivalMatch = rival.matches.find((item) => item.move.id === 'Kazuya-H.2+3')
  assert.ok(ownMatch)
  assert.ok(rivalMatch)
  assert.equal(ownMatch.move.character, 'Jin')
  assert.equal(rivalMatch.move.character, 'Kazuya')
  assert.equal(ownMatch.sourceName, 'Wavu Wiki — Tekken 8 movelists')
  assert.equal(rivalMatch.sourceName, 'Wavu Wiki — Tekken 8 movelists')

  assert.equal(data.get(MATCHUP_KEY), matchupBefore)
  assert.equal(data.get(CATALOG_KEY), catalogBefore)
  assert.equal(JSON.stringify(catalogStore), catalogJsonBefore)
  assert.deepEqual([...data.keys()].sort(), [CATALOG_KEY, MATCHUP_KEY].sort())

  const restored = parseMatchupDatabase(data.get(MATCHUP_KEY))
  assert.equal(restored.records['Jin|Kazuya'].difficulty, 4)
  assert.equal(restored.records['Jin|Kazuya'].favorite, true)
  assert.equal(restored.records['Jin|Kazuya'].strategy.tips, 'Castiga df+1')
  assert.equal(restored.records['Jin|Kazuya'].notes.length, 1)
})

test('estados de la pestaña técnica sin confundir carga, error, ausencia y búsqueda vacía', () => {
  assert.equal(matchupFrameViewState({ packStatus: 'loading', total: 0, matchCount: 0, query: '' }), 'loading')
  assert.equal(matchupFrameViewState({ packStatus: 'error', total: 0, matchCount: 0, query: '' }), 'error')
  assert.equal(matchupFrameViewState({ packStatus: 'missing', total: 0, matchCount: 0, query: '' }), 'missing')
  assert.equal(matchupFrameViewState({ packStatus: 'ready', total: 123, matchCount: 5, query: '' }), 'ready')
  assert.equal(matchupFrameViewState({ packStatus: 'ready', total: 123, matchCount: 0, query: 'zzz' }), 'not_found')
  assert.equal(matchupFrameViewState({ packStatus: 'ready', total: 0, matchCount: 0, query: 'zzz' }), 'empty')
  assert.equal(matchupFrameViewState({ packStatus: 'missing', total: 3, matchCount: 3, query: '' }), 'ready')
})

test('personaje sin pack comunitario informa ausencia sin inventar movimientos', () => {
  assert.equal(hasPackForCharacter('Yujiro Hanma'), false)
  const result = queryMatchupMoves('Yujiro Hanma', '')
  assert.equal(result.character, 'Yujiro Hanma')
  assert.equal(result.total, 0)
  assert.deepEqual(result.matches, [])
})

test('los locales es/en/pt incluyen las claves de la consulta técnica de Matchup', () => {
  const keys = [
    'tab_framedata',
    'frame_disclaimer',
    'frame_search',
    'frame_complete',
    'frame_partial',
    'frame_no_pack',
    'frame_no_pack_hint',
    'frame_not_found',
    'frame_not_found_hint',
    'frame_empty',
    'frame_empty_hint',
  ]
  for (const lang of ['es', 'en', 'pt']) {
    const locale = JSON.parse(readFileSync(resolve(`src/renderer/locales/${lang}.json`), 'utf8')) as {
      matchup?: Record<string, unknown>
    }
    for (const key of keys) {
      assert.equal(typeof locale.matchup?.[key], 'string', `${lang}.matchup.${key}`)
      assert.ok((locale.matchup?.[key] as string).trim().length > 0, `${lang}.matchup.${key} vacío`)
    }
  }
})
