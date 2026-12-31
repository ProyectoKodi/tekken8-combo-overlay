import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pendingNewsEntries,
  pendingNewsNames,
  pendingNewsTotal,
} from '../src/shared/pendingNews.ts'

test('novedades pendientes: primera entrega con conteos positivos genera aviso', () => {
  const news = { 'Miary Zo': 30, Jin: 0, Kazuya: 2 }
  const entries = pendingNewsEntries(news)

  assert.deepEqual(entries, [
    { character: 'Miary Zo', count: 30 },
    { character: 'Kazuya', count: 2 },
  ])
  assert.equal(pendingNewsTotal(entries), 32)
  assert.equal(pendingNewsNames(entries), 'Miary Zo, Kazuya')
})

test('novedades pendientes: mapa con ceros (ya consumido) no repite aviso tras reiniciar', () => {
  // Lo que queda persistido tras consumir el aviso en la entrega.
  const consumed = { 'Miary Zo': 0, Jin: 0, Kazuya: 0 }
  const entries = pendingNewsEntries(consumed)

  assert.equal(entries.length, 0)
  assert.equal(pendingNewsTotal(entries), 0)
})

test('novedades pendientes: mapa vacío o ausente no genera aviso', () => {
  assert.deepEqual(pendingNewsEntries({}), [])
  assert.deepEqual(pendingNewsEntries(undefined), [])
  assert.deepEqual(pendingNewsEntries(null), [])
})

test('novedades pendientes: ignora conteos no positivos o inválidos', () => {
  const news = {
    Jin: -1,
    Kazuya: Number.NaN,
    Hwoarang: Number.POSITIVE_INFINITY,
    Steve: 0,
    Paul: 4,
  } as Record<string, number>

  assert.deepEqual(pendingNewsEntries(news), [{ character: 'Paul', count: 4 }])
})

test('novedades pendientes: nombres truncados con resumen +N', () => {
  const entries = pendingNewsEntries({ A: 1, B: 1, C: 1, D: 1, E: 1 })

  assert.equal(pendingNewsNames(entries), 'A, B, C +2')
  assert.equal(pendingNewsNames(entries.slice(0, 3)), 'A, B, C')
  // El total sigue contando todas las entradas, no solo las mostradas.
  assert.equal(pendingNewsTotal(entries), 5)
})

test('novedades pendientes: un combo realmente nuevo vuelve a avisar una sola vez', () => {
  const firstDelivery = pendingNewsEntries({ 'Miary Zo': 30 })
  assert.equal(firstDelivery.length, 1)

  // Segunda entrega tras consumir y detectar una novedad nueva.
  const afterNewCombo = pendingNewsEntries({ 'Miary Zo': 1 })
  assert.equal(pendingNewsTotal(afterNewCombo), 1)

  // Y tras consumirla, el reinicio queda en silencio.
  assert.equal(pendingNewsEntries({ 'Miary Zo': 0 }).length, 0)
})
