import test from 'node:test'
import assert from 'node:assert/strict'
import { appendRankSnapshot } from '../src/renderer/utils/rankHistory.ts'

test('appendRankSnapshot añade solo cuando cambian rango o puntos', () => {
  let list = appendRankSnapshot([], { rank: 'Garyu', points: '1200' }, '2026-12-01')
  assert.equal(list.length, 1)
  list = appendRankSnapshot(list, { rank: 'Garyu', points: '1200' }, '2026-12-02')
  assert.equal(list.length, 1, 'mismo rango y puntos no duplica')
  list = appendRankSnapshot(list, { rank: 'Garyu', points: '1250' }, '2026-12-03')
  assert.deepEqual(list.at(-1), { date: '2026-12-03', rank: 'Garyu', points: 1250 })
})

test('appendRankSnapshot ignora datos sin rango o con puntos no numéricos', () => {
  const list = appendRankSnapshot([], { rank: '', points: '10' }, '2026-12-01')
  assert.equal(list.length, 0)
  assert.equal(appendRankSnapshot(list, { rank: 'Fujin', points: 'abc' }, '2026-12-01').length, 0)
})
