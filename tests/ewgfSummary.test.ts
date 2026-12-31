import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeBattles } from '../src/renderer/utils/ewgf.ts'

const ME = '2MJ4GEqadQrj'
const battle = (over: Record<string, unknown>) => ({
  battle_at: '2026-12-20T22:00:00Z',
  battle_type: 'RANKED_BATTLE',
  p1_char: 'Jin', p1_name: 'Rival', p1_dan_rank: 'Tekken King', p1_tekken_id: 'OTHER', p1_tekken_power: 1,
  p2_char: 'Kunimitsu', p2_name: 'SpringanVnzla', p2_dan_rank: 'Tekken Emperor', p2_tekken_id: ME, p2_tekken_power: 248000,
  winner: 2,
  ...over,
})

test('summarizeBattles cuenta W/L por tipo y personaje desde mi lado (p1 o p2)', () => {
  const s = summarizeBattles({ data: [
    battle({ winner: 2 }),
    battle({ winner: 1 }),
    battle({ battle_type: 'QUICK_BATTLE', p1_tekken_id: ME, p1_char: 'Reina', p2_tekken_id: 'OTHER', p1_name: 'SpringanVnzla', p1_dan_rank: 'Tekken King', p1_tekken_power: 240000, battle_at: '2026-12-21T10:00:00Z', winner: 1 }),
  ] }, ME)
  assert.ok(s)
  assert.deepEqual(s.total, { wins: 2, losses: 1 })
  assert.deepEqual(s.byType.ranked, { wins: 1, losses: 1 })
  assert.deepEqual(s.byType.quick, { wins: 1, losses: 0 })
  assert.deepEqual(s.byChar.map((c) => c.char), ['Kunimitsu', 'Reina'])
  assert.equal(s.activeDays, 2)
  assert.deepEqual(s.latest, { name: 'SpringanVnzla', dan: 'Tekken King', power: 240000 })
})

test('summarizeBattles ignora partidas ajenas y formatos no válidos', () => {
  assert.equal(summarizeBattles({ foo: 1 }, ME), null)
  const s = summarizeBattles([battle({ p2_tekken_id: 'OTHER' })], ME)
  assert.deepEqual(s?.total, { wins: 0, losses: 0 })
  assert.equal(s?.latest, null)
})

test('summarizeBattles devuelve partidas recientes y rivales agrupados por jugador', () => {
  const s = summarizeBattles({ data: [
    battle({ battle_at: '2026-12-20T22:00:00Z', p1_tekken_id: 'R1', p1_name: 'Helowdas', p1_char: 'Jin', p1_rounds_won: 0, p2_rounds_won: 3, winner: 2, stage: 'Ortiz Farm' }),
    battle({ battle_at: '2026-12-21T22:00:00Z', p1_tekken_id: 'R1', p1_name: 'Helowdas', p1_char: 'Leroy', p1_rounds_won: 3, p2_rounds_won: 1, winner: 1, stage: 'Ortiz Farm' }),
    battle({ battle_at: '2026-12-22T22:00:00Z', battle_type: 'QUICK_BATTLE', p1_tekken_id: 'R2', p1_name: 'Magna', p1_char: 'Magna', winner: 1, stage: 'Midnight Siege' }),
  ] }, ME)
  assert.ok(s)
  assert.equal(s.recent.length, 3)
  assert.equal(s.recent[0].opponent, 'Magna')
  assert.equal(s.recent[0].won, false)
  assert.equal(s.recent[0].type, 'quick')
  assert.equal(s.recent[2].opponent, 'Helowdas')
  assert.equal(s.recent[2].myChar, 'Kunimitsu')
  assert.equal(s.recent[2].oppChar, 'Jin')
  assert.equal(s.recent[2].stage, 'Ortiz Farm')
  assert.deepEqual(s.rivals.map((r) => [r.name, r.wins, r.losses]), [['Helowdas', 1, 1], ['Magna', 0, 1]])
  assert.equal(s.rivals[0].lastChar, 'Leroy')
})
