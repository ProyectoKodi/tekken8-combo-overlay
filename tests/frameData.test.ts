import test from 'node:test'
import assert from 'node:assert/strict'
import {
  filterMoves,
  formatDamage,
  formatFrame,
  formatFrameText,
  formatRecovery,
  formatStartup,
  hitLevelsOf,
  propertiesOf,
  punishmentFrames,
  toggleFavorite,
} from '../src/renderer/framedata/derived.ts'
import {
  FRAME_DATA_PACK_METADATA,
  charactersWithData,
  loadAllFrameDataPacks,
  packForCharacter,
  totalMoves,
} from '../src/renderer/framedata/registry.ts'

// Los packs se cargan bajo demanda en la app; en esta prueba se cargan todos
// explícitamente para auditar sus datos completos.
const FRAME_DATA_PACKS = await loadAllFrameDataPacks()
import { CHARACTER_NAMES } from '../src/renderer/types/combo.ts'
import type { FrameDataPack, MoveRecord } from '../src/renderer/framedata/types.ts'
import { sourcePunishersForWindow } from '../src/renderer/framedata/punishment.ts'

const move = (partial: Partial<MoveRecord> & { id: string; command: string }): MoveRecord => ({
  character: 'Jin',
  properties: [],
  sourceId: 'test',
  ...partial,
})

const MOVES: MoveRecord[] = [
  move({ id: 'jin-1', command: '1', name: 'Jab', startup: 10, onBlock: -1, onHit: 8, damage: 5, hitLevel: 'high' }),
  move({ id: 'jin-2', command: '1,2', name: 'Jab string', startup: 10, onBlock: -3, damage: 10, hitLevel: 'high', properties: ['Counter Hit'] }),
  move({ id: 'jin-3', command: 'd+3', startup: 16, onBlock: -12, onHit: -2, hitLevel: 'low', damage: 12 }),
]

test('punishmentFrames solo calcula con onBlock negativo', () => {
  assert.equal(punishmentFrames(-12), 12)
  assert.equal(punishmentFrames(0), null)
  assert.equal(punishmentFrames(3), null)
  // Sin dato no se inventa 0.
  assert.equal(punishmentFrames(undefined), null)
})

test('formatFrame conserva el signo y distingue el dato ausente', () => {
  assert.equal(formatFrame(5), '+5')
  assert.equal(formatFrame(-7), '-7')
  assert.equal(formatFrame(0), '0')
  assert.equal(formatFrame(undefined), null)
})

test('formatStartup/formatDamage/formatRecovery/formatFrameText muestran el texto original si no hay entero', () => {
  assert.equal(formatStartup({ startup: 16 }), '16')
  assert.equal(formatStartup({ startupText: 'i15~16' }), 'i15~16')
  assert.equal(formatStartup({}), '—')
  assert.equal(formatFrameText(3, '+3'), '+3')
  assert.equal(formatFrameText(-10, '-10'), '-10')
  assert.equal(formatFrameText(undefined, '+0d'), '+0d')
  assert.equal(formatFrameText(undefined, undefined), '—')
  assert.equal(formatDamage({ damage: 57, damageText: '57' }), '57')
  assert.equal(formatDamage({ damageText: '12,25' }), '12,25')
  assert.equal(formatDamage({}), '—')
  assert.equal(formatRecovery({ recovery: 33 }), '33')
  assert.equal(formatRecovery({ recoveryText: 'FC' }), 'FC')
  assert.equal(formatRecovery({}), '—')
})

test('filterMoves busca por comando, nombre e identificador sin distinguir mayúsculas', () => {
  assert.deepEqual(filterMoves(MOVES, { query: 'D+3' }).map((m) => m.id), ['jin-3'])
  assert.deepEqual(filterMoves(MOVES, { query: 'jab' }).map((m) => m.id), ['jin-1', 'jin-2'])
  assert.deepEqual(filterMoves(MOVES, { query: 'JIN-2' }).map((m) => m.id), ['jin-2'])
  assert.deepEqual(filterMoves(MOVES, { query: '  ' }).map((m) => m.id), ['jin-1', 'jin-2', 'jin-3'])
})

test('filterMoves filtra por hit level, propiedad y favoritos', () => {
  assert.deepEqual(filterMoves(MOVES, { hitLevel: 'high' }).map((m) => m.id), ['jin-1', 'jin-2'])
  assert.deepEqual(filterMoves(MOVES, { property: 'Counter Hit' }).map((m) => m.id), ['jin-2'])
  const favoriteIds = new Set(['jin-3'])
  assert.deepEqual(filterMoves(MOVES, { onlyFavorites: true, favoriteIds }).map((m) => m.id), ['jin-3'])
  // Combinación de filtros
  assert.deepEqual(filterMoves(MOVES, { hitLevel: 'high', query: 'string' }).map((m) => m.id), ['jin-2'])
})

test('hitLevelsOf y propertiesOf no repiten valores', () => {
  assert.deepEqual(hitLevelsOf(MOVES), ['high', 'low'])
  assert.deepEqual(propertiesOf(MOVES), ['Counter Hit'])
  assert.deepEqual(hitLevelsOf([]), [])
})

test('toggleFavorite añade, quita y no duplica', () => {
  assert.deepEqual(toggleFavorite([], 'a'), ['a'])
  assert.deepEqual(toggleFavorite(['a'], 'a'), [])
  assert.deepEqual(toggleFavorite(['a'], 'b'), ['a', 'b'])
  assert.deepEqual(toggleFavorite(['a', 'b'], 'a'), ['b'])
})

// --- Registro real M1-B (Wavu Wiki, piloto Jin/Kazuya/Shaheen) ----------------

const counts = (pack: FrameDataPack | undefined) => pack?.moves.length ?? 0
const SIN_DATOS_WAVU = 'Yujiro Hanma'

test('el registro M2 cubre los 43 personajes reales del roster y totales exactos', () => {
  assert.equal(FRAME_DATA_PACKS.length, 43)
  assert.equal(FRAME_DATA_PACK_METADATA.length, 43)
  assert.equal(totalMoves(), 6018)
  assert.equal(CHARACTER_NAMES.length, 44)
  const esperados = CHARACTER_NAMES.filter((name) => name !== SIN_DATOS_WAVU).sort()
  assert.deepEqual(charactersWithData().sort(), esperados)
  assert.equal(counts(packForCharacter('Jin')), 123)
  assert.equal(counts(packForCharacter('Kazuya')), 112)
  assert.equal(counts(packForCharacter('Shaheen')), 84)
  assert.equal(counts(packForCharacter('Alisa')), 178)
  assert.equal(counts(packForCharacter('Dragunov')), 129)
  assert.equal(counts(packForCharacter('Roger Jr.')), 119)
  assert.equal(packForCharacter(SIN_DATOS_WAVU), undefined)
})

test('cada pack declara procedencia, licencia y versión honesta', () => {
  for (const pack of FRAME_DATA_PACKS) {
    assert.ok(CHARACTER_NAMES.includes(pack.character))
    assert.notEqual(pack.character, SIN_DATOS_WAVU)
    assert.equal(pack.updatedAt, '2026-12-22')
    assert.equal(pack.sources.length, 1)
    const source = pack.sources[0]
    assert.equal(source.id, 'wavu-t8')
    assert.match(source.url ?? '', /^https:\/\/wavu\.wiki\//)
    assert.match(source.license, /CC0/i)
    assert.match(source.licenseUrl ?? '', /creativecommons\.org\/publicdomain\/zero/)
    assert.match(source.gameVersion, /^Tekken 8/)
    assert.match(source.gameVersion, /no declarado/i)
    assert.equal(source.retrievedAt, '2026-12-22')
    assert.equal(pack.gameVersion, source.gameVersion)
    assert.equal(pack.pages?.length, 2)
    assert.ok(pack.pages?.every((page) => page.revid > 0 && page.url.startsWith('https://wavu.wiki/')))
    assert.ok(pack.moves.length > 0)
    assert.ok(pack.moves.every((move) => move.character === pack.character))
    assert.ok(pack.moves.every((move) => move.sourceId === 'wavu-t8'))
    assert.ok(pack.moves.every((move) => move.verificationStatus === 'Fuente comunitaria'))
    assert.ok(pack.moves.every((move) => !move.properties.includes('MoveDataIcon')))
  }
})

test('ids y claves semánticas son únicos en todo el catálogo M2', () => {
  const ids = new Set<string>()
  const keys = new Set<string>()
  const norm = (value: string | undefined) => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  for (const pack of FRAME_DATA_PACKS) {
    for (const move of pack.moves) {
      assert.equal(ids.has(move.id), false, `id duplicado: ${move.id}`)
      ids.add(move.id)
      const key = [norm(pack.character), norm(move.command), norm(move.name)].join('\u0000')
      assert.equal(keys.has(key), false, `clave semántica duplicada: ${move.id}`)
      keys.add(key)
    }
  }
})

test('los valores numéricos solo existen si la fuente los da exactos', () => {
  for (const pack of FRAME_DATA_PACKS) {
    for (const move of pack.moves) {
      if (move.damage !== undefined) assert.match(move.damageText ?? '', /^\d+$/, `${move.id} daño numérico exige texto de un solo golpe`)
      if (move.startup !== undefined) assert.match(move.startupText ?? '', /^i\d+$/, `${move.id} startup numérico exige iNN`)
      if (move.onBlock !== undefined) assert.match(move.onBlockText ?? '', /^[+-]?\d+$/, `${move.id} onBlock numérico exige entero`)
      if (move.onHit !== undefined) assert.match(move.onHitText ?? '', /^[+-]?\d+$/, `${move.id} onHit numérico exige entero`)
      if (move.recovery !== undefined) assert.match(move.recoveryText ?? '', /^r\d+$/, `${move.id} recovery numérico exige rNN`)
    }
  }
})

test('rangos, multi-golpes y ventajas con sufijo se conservan como texto sin inventar números', () => {
  const jin = packForCharacter('Jin')!
  const first = jin.moves.find((move) => move.id === 'Jin-H.2+3')!
  assert.ok(first)
  assert.equal(first.startup, undefined)
  assert.equal(first.startupText, 'i15~16')
  assert.equal(first.onBlock, 3)
  assert.equal(first.onBlockText, '+3')
  assert.equal(first.onHit, undefined)
  assert.equal(first.onHitText, '+0d')
  assert.equal(first.damage, 57)
  assert.equal(first.hitLevel, undefined)
  assert.equal(first.hitLevelText, 'm,h,m')
  assert.equal(first.verificationStatus, 'Fuente comunitaria')

  const multi = jin.moves.find((move) => move.id === 'Jin-df+2,H.1+2')!
  assert.ok(multi)
  assert.equal(multi.damage, undefined)
  assert.equal(multi.damageText, '12,25')

  const kazuya = packForCharacter('Kazuya')!.moves.find((move) => move.id === 'Kazuya-H.2+3')!
  assert.ok(kazuya)
  assert.equal(kazuya.onBlock, -14)
  assert.equal(kazuya.damage, undefined)
  assert.equal(kazuya.damageText, '9,14 (20),17 (34)')

  const shaheen = packForCharacter('Shaheen')!.moves.find((move) => move.id === 'Shaheen-d+3')!
  assert.ok(shaheen)
  assert.equal(shaheen.recovery, undefined)
  assert.equal(shaheen.recoveryText, 'FC')
})

test('las relaciones de castigo explícitas son coherentes y resuelven movimientos reales', () => {
  const esperadasPorPersonaje: Record<string, number> = {
    Jin: 10,
    Kazuya: 14,
    Shaheen: 14,
    Alisa: 18,
    Hwoarang: 0,
    'Jack-8': 0,
    'Roger Jr.': 0,
  }
  let totalRelaciones = 0
  for (const pack of FRAME_DATA_PACKS) {
    const relations = pack.punisherRelations ?? []
    totalRelaciones += relations.length
    if (pack.character in esperadasPorPersonaje) {
      assert.equal(relations.length, esperadasPorPersonaje[pack.character], `relaciones de ${pack.character}`)
    }
    const ids = new Set<string>()
    const moveIds = new Set(pack.moves.map((move) => move.id))
    for (const relation of relations) {
      assert.equal(ids.has(relation.id), false)
      ids.add(relation.id)
      assert.ok(relation.enemyDisadvantage < 0)
      assert.ok(relation.sourceId === 'wavu-t8')
      assert.ok(moveIds.has(relation.punisherMoveId), `${relation.id} referencia un movimiento inexistente`)
      assert.ok(['standing', 'crouching', 'backTurnedOpponent', 'groundedOpponent'].includes(relation.category))
    }
  }
  assert.equal(totalRelaciones, 541)
})

test('las relaciones de castigo pertenecen al personaje que castiga, no al rival', () => {
  const jin = FRAME_DATA_PACKS.find((pack) => pack.character === 'Jin')
  const kazuya = FRAME_DATA_PACKS.find((pack) => pack.character === 'Kazuya')
  assert.ok(jin && kazuya)
  // Jin castiga con sus propios movimientos: la lista debe salir de su pack.
  const fromJin = sourcePunishersForWindow(jin, 10)
  assert.ok(fromJin.length > 0)
  for (const { move } of fromJin) assert.equal(move.character, 'Jin')
  // Con el pack de Kazuya como jugador, no aparecen movimientos de Jin.
  for (const { move } of sourcePunishersForWindow(kazuya, 10)) assert.equal(move.character, 'Kazuya')
})
