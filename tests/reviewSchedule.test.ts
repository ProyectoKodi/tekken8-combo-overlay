import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReviewState, scheduleLearned, markReviewed, removeReview, dueIds, REVIEW_INTERVALS_DAYS } from '../src/renderer/utils/reviewSchedule.ts'

const DAY = 24 * 60 * 60 * 1000

test('scheduleLearned programa el primer repaso a 1 día y no pisa uno existente', () => {
  const s = scheduleLearned({}, 'a', 1000)
  assert.deepEqual(s.a, { level: 0, due: 1000 + DAY })
  assert.equal(scheduleLearned(s, 'a', 99999), s)
})

test('markReviewed sube de nivel sin pasar del último intervalo', () => {
  let s = scheduleLearned({}, 'a', 0)
  s = markReviewed(s, 'a', 0)
  assert.equal(s.a.level, 1)
  assert.equal(s.a.due, REVIEW_INTERVALS_DAYS[1] * DAY)
  for (let i = 0; i < 20; i++) s = markReviewed(s, 'a', 0)
  assert.equal(s.a.level, REVIEW_INTERVALS_DAYS.length - 1)
})

test('dueIds devuelve solo los vencidos', () => {
  const s = { a: { level: 0, due: 10 }, b: { level: 0, due: 100 } }
  assert.deepEqual(dueIds(s, 50), ['a'])
})

test('removeReview elimina el combo', () => {
  assert.deepEqual(removeReview({ a: { level: 0, due: 1 } }, 'a'), {})
})

test('parseReviewState descarta datos corruptos o de nivel inválido', () => {
  assert.deepEqual(parseReviewState(null), {})
  assert.deepEqual(parseReviewState('no json'), {})
  const raw = JSON.stringify({ ok: { level: 2, due: 5 }, bad: { level: 99, due: 5 }, bad2: 'x' })
  assert.deepEqual(parseReviewState(raw), { ok: { level: 2, due: 5 } })
})
