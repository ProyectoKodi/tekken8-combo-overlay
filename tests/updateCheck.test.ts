/**
 * V3.10 — Pruebas unitarias de lógica de comparación de versiones.
 *
 * Ejecutar con:
 *   node --test tests/updateCheck.test.ts
 *
 * Cubre parseVersion e isNewer de src/shared/versionCompare.ts.
 * No requiere red ni entorno de Tauri.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVersion, isNewer } from '../src/shared/versionCompare.ts'

// --- parseVersion ---

test('parseVersion: versión plain sin prefijo', () => {
  const [maj, min, pat] = parseVersion('4.0.0')
  assert.equal(maj, 4)
  assert.equal(min, 0)
  assert.equal(pat, 0)
})

test('parseVersion: prefijo "v" minúscula', () => {
  const [maj, min, pat] = parseVersion('v4.1.2')
  assert.equal(maj, 4)
  assert.equal(min, 1)
  assert.equal(pat, 2)
})

test('parseVersion: prefijo "V" mayúscula', () => {
  const [maj, min, pat] = parseVersion('V2.10.3')
  assert.equal(maj, 2)
  assert.equal(min, 10)
  assert.equal(pat, 3)
})

test('parseVersion: ignora sufijo pre-release', () => {
  const [maj, min, pat] = parseVersion('v4.2.0-beta.1')
  assert.equal(maj, 4)
  assert.equal(min, 2)
  assert.equal(pat, 0)
})

test('parseVersion: ignora build metadata', () => {
  const [maj, min, pat] = parseVersion('4.0.1+build.5')
  assert.equal(maj, 4)
  assert.equal(min, 0)
  assert.equal(pat, 1)
})

test('parseVersion: solo dos componentes completa con cero', () => {
  const [maj, min, pat] = parseVersion('4.1')
  assert.equal(maj, 4)
  assert.equal(min, 1)
  assert.equal(pat, 0)
})

test('parseVersion: solo un componente completa con ceros', () => {
  const [maj, min, pat] = parseVersion('5')
  assert.equal(maj, 5)
  assert.equal(min, 0)
  assert.equal(pat, 0)
})

test('parseVersion: cadena vacía devuelve [0,0,0]', () => {
  assert.deepEqual(parseVersion(''), [0, 0, 0])
})

test('parseVersion: texto no numérico devuelve [0,0,0]', () => {
  assert.deepEqual(parseVersion('abc'), [0, 0, 0])
})

test('parseVersion: espacios alrededor son ignorados', () => {
  const [maj] = parseVersion('  v3.0.0  ')
  assert.equal(maj, 3)
})

// --- isNewer ---

test('isNewer: misma versión devuelve false', () => {
  assert.equal(isNewer('4.0.0', '4.0.0'), false)
})

test('isNewer: misma versión con prefijo "v" devuelve false', () => {
  assert.equal(isNewer('4.0.0', 'v4.0.0'), false)
})

test('isNewer: incremento de parche detectado', () => {
  assert.equal(isNewer('4.0.0', 'v4.0.1'), true)
})

test('isNewer: incremento de menor detectado', () => {
  assert.equal(isNewer('4.0.0', 'v4.1.0'), true)
})

test('isNewer: incremento de mayor detectado', () => {
  assert.equal(isNewer('4.0.0', 'v5.0.0'), true)
})

test('isNewer: versión anterior devuelve false', () => {
  assert.equal(isNewer('4.1.0', 'v4.0.9'), false)
})

test('isNewer: comparación numérica no lexicográfica (10 > 9)', () => {
  // lexicográfica daría "9" > "10" erróneamente
  assert.equal(isNewer('4.9.0', 'v4.10.0'), true)
  assert.equal(isNewer('4.10.0', 'v4.9.0'), false)
})

test('isNewer: versión idéntica con sufijo pre-release devuelve false', () => {
  assert.equal(isNewer('4.0.0', 'v4.0.0-beta.1'), false)
})

test('isNewer: latest con mayor mayor y menor menor devuelve true', () => {
  assert.equal(isNewer('4.5.3', 'v5.0.0'), true)
})

test('isNewer: latest es menor en major devuelve false', () => {
  assert.equal(isNewer('5.0.0', 'v4.9.9'), false)
})
