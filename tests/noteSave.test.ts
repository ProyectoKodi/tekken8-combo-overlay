import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applySavedNote, saveComboNote } from '../src/renderer/notes/noteSave.ts'

test('D1: retorno void/null de Tauri se interpreta como éxito y normaliza espacios', async () => {
  const calls: Array<[string, string]> = []
  const result = await saveComboNote(
    async (id, note) => {
      calls.push([id, note])
      // Runtime real de Tauri: Result<(), String> llega como null/undefined.
      return null as unknown as void
    },
    'jin-1',
    '  nota nueva  ',
  )

  assert.deepEqual(result, { ok: true, note: 'nota nueva' })
  assert.deepEqual(calls, [['jin-1', '  nota nueva  ']])
})

test('D1: modificar una nota existente devuelve el nuevo texto', async () => {
  const result = await saveComboNote(
    async () => undefined,
    'jin-1',
    'nota actualizada',
  )

  assert.deepEqual(result, { ok: true, note: 'nota actualizada' })
})

test('D1: nota vacía o de solo espacios se guarda como vacía (borrado en almacenamiento)', async () => {
  const empty = await saveComboNote(async () => null as unknown as void, 'jin-1', '   ')
  assert.deepEqual(empty, { ok: true, note: '' })
})

test('D1: contrato heredado de Electron ({ok:true}/{ok:false}) se respeta', async () => {
  const saved = await saveComboNote(async () => ({ ok: true }), 'jin-1', 'nota')
  assert.deepEqual(saved, { ok: true, note: 'nota' })

  const failed = await saveComboNote(async () => ({ ok: false }), 'jin-1', 'nota')
  assert.equal(failed.ok, false)

  const legacyBoolean = await saveComboNote(async () => false, 'jin-1', 'nota')
  assert.equal(legacyBoolean.ok, false)
})

test('D1: un error de almacenamiento no se convierte en éxito falso', async () => {
  const failure = new Error('disco lleno')
  const result = await saveComboNote(async () => {
    throw failure
  }, 'jin-1', 'nota que no debe darse por guardada')

  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.error, failure)
})

test('D1: refresco de tarjeta - nota nueva, nota modificada y nota vacía', () => {
  const combo: { customNote?: string } = {}
  assert.equal(applySavedNote(combo, 'nota nueva'), 'nota nueva')
  assert.equal(combo.customNote, 'nota nueva')

  assert.equal(applySavedNote(combo, 'nota actualizada'), 'nota actualizada')
  assert.equal(combo.customNote, 'nota actualizada')

  assert.equal(applySavedNote(combo, ''), '')
  assert.equal(combo.customNote, '')
  // La tarjeta solo muestra la nota si `combo.customNote` es truthy.
  assert.equal(Boolean(combo.customNote), false)
})

test('D1: las claves de toast de notas existen en es, en y pt', () => {
  for (const locale of ['es', 'en', 'pt']) {
    const url = new URL(`../src/renderer/locales/${locale}.json`, import.meta.url)
    const messages = JSON.parse(readFileSync(url, 'utf8')) as {
      toasts?: Record<string, unknown>
    }
    assert.equal(typeof messages.toasts?.note_saved, 'string', `${locale}: note_saved`)
    assert.ok(String(messages.toasts?.note_saved).trim().length > 0, `${locale}: note_saved vacío`)
    assert.equal(typeof messages.toasts?.note_save_failed, 'string', `${locale}: note_save_failed`)
    assert.ok(String(messages.toasts?.note_save_failed).trim().length > 0, `${locale}: note_save_failed vacío`)
  }
})
