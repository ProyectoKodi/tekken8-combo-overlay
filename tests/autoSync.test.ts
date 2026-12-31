// Condiciones de la actualización automática al arrancar (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldAutoSync } from '../src/renderer/utils/autoSync.ts'

test('solo sincroniza con la opción activa, conexión y caché obsoleta', () => {
  assert.equal(shouldAutoSync(true, 'stale', true), true)
  assert.equal(shouldAutoSync(false, 'stale', true), false)
  assert.equal(shouldAutoSync(true, 'stale', false), false)
  assert.equal(shouldAutoSync(true, 'loaded_cache', true), false)
  assert.equal(shouldAutoSync(true, 'not_loaded', true), false)
})
