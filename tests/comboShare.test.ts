import test from 'node:test'
import assert from 'node:assert/strict'
import { combosToShareText } from '../src/renderer/utils/comboShare.ts'

const base = { id: '', notationImages: [], version: '', creator: '', notes: '', tags: [] }

test('combosToShareText numera la lista con personaje, notación, daño y hits', () => {
  const text = combosToShareText(
    [
      { ...base, id: 'a', notation: ' 1, 2, 3', damage: 45, hits: 3, character: 'Jin' },
      { ...base, id: 'b', notation: 'f,f+3', damage: 30, hits: 2, character: 'Jin' },
    ] as never,
    'Jin',
  )
  assert.equal(text, 'Jin\n1.  1, 2, 3 (45 dmg, 3 hits)\n2. f,f+3 (30 dmg, 2 hits)')
})

test('combosToShareText con lista vacía devuelve solo el personaje', () => {
  assert.equal(combosToShareText([], 'Kazuya'), 'Kazuya')
})
