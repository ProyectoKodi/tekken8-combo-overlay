// F9.4 — Recuperación de Voice Rooms (node:test; no requiere WebRTC ni micrófono real).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialVoiceState, isSessionVisible, reduceVoice } from '../src/renderer/voice/voiceState.ts'

// --- Visibilidad del panel de sesión ----------------------------------------

test('F9.4: un error con sala abierta mantiene visible el panel de sesión (se puede salir)', () => {
  let state = reduceVoice(initialVoiceState, { type: 'JOINING', room: 'Arena' })
  assert.equal(isSessionVisible(state), true)

  // Fallo al crear la respuesta: antes el panel desaparecía y no había «Salir».
  state = reduceVoice(state, { type: 'ERROR', error: 'fallo' })
  assert.equal(state.status, 'error')
  assert.equal(state.room, 'Arena')
  assert.equal(isSessionVisible(state), true)

  state = reduceVoice(state, { type: 'LEAVE' })
  assert.equal(isSessionVisible(state), false)
})

test('F9.4: un error sin sala (micrófono denegado) no abre el panel de sesión', () => {
  const denied = reduceVoice(initialVoiceState, { type: 'MIC_DENIED', error: 'denegado' })
  assert.equal(denied.status, 'error')
  assert.equal(isSessionVisible(denied), false)
  assert.equal(isSessionVisible(initialVoiceState), false)
  assert.equal(isSessionVisible({ status: 'requesting-mic', room: null }), false)
})

test('F9.4: estados de sesión visibles según la máquina de estados', () => {
  for (const status of ['awaiting-answer', 'joining', 'connecting', 'connected', 'disconnected'] as const) {
    assert.equal(isSessionVisible({ status, room: 'Sala' }), true, status)
  }
})
