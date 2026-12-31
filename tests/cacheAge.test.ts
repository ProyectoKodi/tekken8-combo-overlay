import test from 'node:test'
import assert from 'node:assert/strict'
import { cacheAgeLabel } from '../src/renderer/utils/cacheAge.ts'

const H = 3600000
test('cacheAgeLabel usa horas por debajo de 48 h y días después', () => {
  assert.equal(cacheAgeLabel(0), '0 h')
  assert.equal(cacheAgeLabel(5 * H + 10), '5 h')
  assert.equal(cacheAgeLabel(47 * H), '47 h')
  assert.equal(cacheAgeLabel(49 * H), '2 d')
  assert.equal(cacheAgeLabel(-5), '0 h')
})
