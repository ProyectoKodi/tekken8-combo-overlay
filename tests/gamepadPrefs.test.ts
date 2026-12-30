// Normalización de opacidad y tamaño del mando (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeGamepadPrefs, DEFAULT_GAMEPAD_PREFS } from '../src/renderer/utils/gamepadPrefs.ts'

test('valores ausentes o no numéricos usan los valores por defecto', () => {
  assert.deepEqual(normalizeGamepadPrefs(null), DEFAULT_GAMEPAD_PREFS)
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 'x', scale: NaN }), DEFAULT_GAMEPAD_PREFS)
})

test('opacidad y tamaño se limitan a su rango', () => {
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 0, scale: 5 }), { opacity: 0.2, scale: 1 })
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 3, scale: 0.1 }), { opacity: 1, scale: 0.6 })
  assert.deepEqual(normalizeGamepadPrefs({ opacity: 0.5, scale: 0.8 }), { opacity: 0.5, scale: 0.8 })
})
