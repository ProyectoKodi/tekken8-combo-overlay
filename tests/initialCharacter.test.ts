import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHARACTER_NAMES, initialCharacter } from '../src/renderer/types/combo.ts'

test('usa el personaje seleccionado cuando es válido', () => {
  const name = CHARACTER_NAMES[5]
  assert.equal(initialCharacter(name, 0), name)
})

test('cae al valor por defecto sin selección, con routine o nombre desconocido', () => {
  assert.equal(initialCharacter(null, 0), CHARACTER_NAMES[0])
  assert.equal(initialCharacter(undefined, 1), CHARACTER_NAMES[1])
  assert.equal(initialCharacter('__routine__', 0), CHARACTER_NAMES[0])
  assert.equal(initialCharacter('Nadie', 1), CHARACTER_NAMES[1])
})
