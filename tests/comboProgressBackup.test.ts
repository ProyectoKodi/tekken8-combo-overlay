import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildComboProgress, parseComboProgress, COMBO_PROGRESS_FORMAT } from '../src/renderer/utils/comboProgressBackup.ts'

test('la copia recoge favoritos y aprendidos con formato y versión', () => {
  const b = buildComboProgress(new Set(['a', 'b']), ['c'], new Date('2026-12-31T00:00:00Z'))
  assert.equal(b.format, COMBO_PROGRESS_FORMAT)
  assert.deepEqual(b.favorites, ['a', 'b'])
  assert.deepEqual(b.learned, ['c'])
  assert.equal(b.exportedAt, '2026-12-31T00:00:00.000Z')
})

test('parse ida y vuelta conserva los IDs', () => {
  const b = buildComboProgress(['x'], ['y'])
  const back = parseComboProgress(JSON.stringify(b))
  assert.deepEqual(back.favorites, ['x'])
  assert.deepEqual(back.learned, ['y'])
})

test('parse descarta entradas que no son texto no vacío', () => {
  const back = parseComboProgress(JSON.stringify({ format: COMBO_PROGRESS_FORMAT, version: 1, favorites: ['ok', 3, '', null], learned: 'no-es-lista' }))
  assert.deepEqual(back.favorites, ['ok'])
  assert.deepEqual(back.learned, [])
})

test('parse rechaza otro formato, versión futura o JSON roto', () => {
  assert.throws(() => parseComboProgress(JSON.stringify({ format: 'otro', version: 1, favorites: [], learned: [] })))
  assert.throws(() => parseComboProgress(JSON.stringify({ format: COMBO_PROGRESS_FORMAT, version: 99, favorites: [], learned: [] })))
  assert.throws(() => parseComboProgress('{no es json'))
  assert.throws(() => parseComboProgress('null'))
})
