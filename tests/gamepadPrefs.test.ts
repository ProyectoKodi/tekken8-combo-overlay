// Normalización de opacidad y tamaño del mando (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeGamepadPrefs, DEFAULT_GAMEPAD_PREFS } from '../src/renderer/utils/gamepadPrefs.ts'

test('valores ausentes o no numéricos usan los valores por defecto', () => {
  assert.deepEqual(normalizeGamepadPrefs(null), DEFAULT_GAMEPAD_PREFS)
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 'x', scale: NaN }), DEFAULT_GAMEPAD_PREFS)
})

test('opacidad y tamaño se limitan a su rango', () => {
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 0, scale: 5 }), { ...DEFAULT_GAMEPAD_PREFS, opacity: 0.2, scale: 1 })
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 3, scale: 0.1 }), { ...DEFAULT_GAMEPAD_PREFS, opacity: 1, scale: 0.6 })
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 0.5, scale: 0.8 }), { ...DEFAULT_GAMEPAD_PREFS, opacity: 0.5, scale: 0.8 })
})

test('el mapa de botones solo acepta fuentes válidas y conserva el resto por defecto', () => {
  const prefs = normalizeGamepadPrefs({ padMap: { LP: 'LB', MP: 'Z', HK: 'A' } })
  assert.equal(prefs.padMap.LP, 'LB')
  assert.equal(prefs.padMap.MP, DEFAULT_GAMEPAD_PREFS.padMap.MP)
  assert.deepEqual(normalizeGamepadPrefs({ padMap: 'x' }).padMap, DEFAULT_GAMEPAD_PREFS.padMap)
})
