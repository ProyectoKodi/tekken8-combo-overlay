// Tamaños guardados de la ventana (completo/compacto): validación de la preferencia (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_WINDOW_SIZES, parseWindowSizes } from '../src/renderer/utils/windowSize.ts'

test('sin preferencia guardada usa los tamaños por defecto', () => {
  assert.deepEqual(parseWindowSizes(null), DEFAULT_WINDOW_SIZES)
  assert.deepEqual(parseWindowSizes('no es json'), DEFAULT_WINDOW_SIZES)
})

test('conserva los tamaños válidos que el usuario guardó', () => {
  const saved = { full: { width: 1620, height: 900 }, compact: { width: 720, height: 640 } }
  assert.deepEqual(parseWindowSizes(saved), saved)
})

test('un tamaño fuera de rango o mal formado vuelve al valor por defecto de su modo', () => {
  const parsed = parseWindowSizes({ full: { width: 50, height: 900 }, compact: { width: 'x', height: 640 } })
  assert.deepEqual(parsed.full, DEFAULT_WINDOW_SIZES.full)
  assert.deepEqual(parsed.compact, DEFAULT_WINDOW_SIZES.compact)
})
