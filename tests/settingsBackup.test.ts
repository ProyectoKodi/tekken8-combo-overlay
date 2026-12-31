import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildBackup, parseBackup, applyBackup } from '../src/renderer/utils/settingsBackup.ts'

class MemStorage {
  data = new Map<string, string>()
  get length() { return this.data.size }
  key(i: number) { return [...this.data.keys()][i] ?? null }
  getItem(k: string) { return this.data.get(k) ?? null }
  setItem(k: string, v: string) { this.data.set(k, v) }
}

test('buildBackup copia solo t8_* y omite claves sensibles', () => {
  const s = new MemStorage() as unknown as Storage
  s.setItem('t8_theme', 'dorado'); s.setItem('t8_api_key', 'x'); s.setItem('other', '1')
  const b = buildBackup(s, new Date(0))
  assert.deepEqual(b.items, { t8_theme: 'dorado' })
  assert.equal(b.format, 'tekken8-settings-backup')
})

test('parseBackup rechaza formatos inválidos y filtra claves no permitidas', () => {
  assert.throws(() => parseBackup('{'), /invalid-json/)
  assert.throws(() => parseBackup(JSON.stringify({ format: 'otro', version: 1, items: {} })), /invalid-format/)
  const ok = parseBackup(JSON.stringify({ format: 'tekken8-settings-backup', version: 1, items: { t8_lang: 'es', t8_token: 'z', t8_n: 3 } }))
  assert.deepEqual(ok.items, { t8_lang: 'es' })
})

test('applyBackup escribe los ajustes y devuelve el número aplicado', () => {
  const s = new MemStorage() as unknown as Storage
  const n = applyBackup(s, { format: 'tekken8-settings-backup', version: 1, exportedAt: '', items: { t8_theme: 'azul' } })
  assert.equal(n, 1)
  assert.equal(s.getItem('t8_theme'), 'azul')
})
