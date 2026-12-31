import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeBattles, wrappedStats } from '../src/renderer/utils/ewgf.ts'

const ME = '2MJ4GEqadQrj'
const battle = (char: string, won: boolean) => ({
  battle_at: '2026-12-20T22:00:00Z',
  battle_type: 'RANKED_BATTLE',
  p1_char: 'Jin', p1_name: 'Rival', p1_dan_rank: 'Tekken King', p1_tekken_id: 'OTHER', p1_tekken_power: 1,
  p2_char: char, p2_name: 'Me', p2_dan_rank: 'Tekken Emperor', p2_tekken_id: ME, p2_tekken_power: 2,
  winner: won ? 2 : 1,
})

test('wrappedStats calcula principal, partidas, victorias y reparto', () => {
  const list = [
    battle('Victor', true), battle('Victor', false), battle('Victor', false), battle('Victor', true),
    battle('Kunimitsu', true), battle('Kunimitsu', true), battle('Lars', false),
  ]
  const s = wrappedStats(summarizeBattles(list, ME)!)!
  assert.equal(s.main, 'Victor')
  assert.equal(s.games, 7)
  assert.equal(s.winRate, 57)
  assert.equal(s.mainShare, 57)
  assert.deepEqual(s.also, [{ char: 'Kunimitsu', games: 2 }, { char: 'Lars', games: 1 }])
})

test('wrappedStats devuelve null sin partidas del jugador', () => {
  assert.equal(wrappedStats(summarizeBattles([], ME)!), null)
  assert.equal(wrappedStats(summarizeBattles([battle('Victor', true)], 'OTRO')!), null)
})
