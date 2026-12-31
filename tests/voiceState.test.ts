// Fase 1 de docs/plan_voice_rooms.md: reducer, errores de micrófono y preferencias (node:test, sin WebRTC).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clampVolume,
  defaultVoicePrefs,
  effectivePeerVolume,
  initialVoiceState,
  isMicPermissionBlocked,
  isTransmitting,
  micEnvironmentIssues,
  micErrorKind,
  parseVoicePrefs,
  reduceVoice,
  VOICE_PREFS_VERSION,
  type VoiceState,
} from '../src/renderer/voice/voiceState.ts'

test('flujo host: pedir mic, oferta y conexión', () => {
  let s = reduceVoice(initialVoiceState, { type: 'REQUEST_MIC' })
  assert.equal(s.status, 'requesting-mic')
  s = reduceVoice(s, { type: 'MIC_GRANTED' })
  assert.equal(s.status, 'idle')
  assert.equal(s.micEnabled, true)
  s = reduceVoice(s, { type: 'OFFER_CREATED', room: 'Arena' })
  assert.equal(s.status, 'awaiting-answer')
  s = reduceVoice(s, { type: 'ANSWER_APPLIED' })
  assert.equal(s.status, 'connecting')
  s = reduceVoice(s, { type: 'CONNECTED', peerName: 'Ana' })
  assert.equal(s.status, 'connected')
  assert.equal(s.peerName, 'Ana')
  assert.equal(isTransmitting(s), true)
})

test('MIC_GRANTED no cambia el estado si no se estaba pidiendo el micrófono', () => {
  const joining = reduceVoice(initialVoiceState, { type: 'JOINING', room: 'Arena' })
  assert.equal(reduceVoice(joining, { type: 'MIC_GRANTED' }).status, 'joining')
})

test('MIC_DENIED deja el micrófono apagado y muestra el error', () => {
  const s = reduceVoice({ ...initialVoiceState, micEnabled: true }, { type: 'MIC_DENIED', error: 'sin permiso' })
  assert.equal(s.status, 'error')
  assert.equal(s.micEnabled, false)
  assert.equal(s.error, 'sin permiso')
})

test('DISCONNECTED limpia el nombre del par; LEAVE conserva solo los volúmenes', () => {
  let s: VoiceState = { ...initialVoiceState, status: 'connected', peerName: 'Ana', room: 'Arena', micEnabled: true, masterVolume: 150, peerVolume: 60, deafened: true }
  s = reduceVoice(s, { type: 'DISCONNECTED' })
  assert.equal(s.status, 'disconnected')
  assert.equal(s.peerName, null)
  s = reduceVoice(s, { type: 'LEAVE' })
  assert.deepEqual(s, { ...initialVoiceState, masterVolume: 150, peerVolume: 60 })
})

test('TOGGLE_MIC quita el deafen al activar el micrófono', () => {
  const deaf: VoiceState = { ...initialVoiceState, micEnabled: false, deafened: true }
  const on = reduceVoice(deaf, { type: 'TOGGLE_MIC' })
  assert.equal(on.micEnabled, true)
  assert.equal(on.deafened, false)
  const off = reduceVoice(on, { type: 'TOGGLE_MIC' })
  assert.equal(off.micEnabled, false)
})

test('TOGGLE_DEAFEN alterna y no toca el micrófono', () => {
  const s = reduceVoice({ ...initialVoiceState, micEnabled: true }, { type: 'TOGGLE_DEAFEN' })
  assert.equal(s.deafened, true)
  assert.equal(s.micEnabled, true)
})

test('isTransmitting exige sesión conectada y micrófono activo', () => {
  assert.equal(isTransmitting({ status: 'connected', micEnabled: false }), false)
  assert.equal(isTransmitting({ status: 'connecting', micEnabled: true }), false)
  assert.equal(isTransmitting({ status: 'connected', micEnabled: true }), true)
})

test('volúmenes se limitan a 0-200 y no aceptan valores no finitos', () => {
  assert.equal(clampVolume(-5), 0)
  assert.equal(clampVolume(250), 200)
  assert.equal(clampVolume(Number.NaN), 100)
  assert.equal(clampVolume(Number.POSITIVE_INFINITY), 100)
  assert.equal(clampVolume(72.6), 73)
})

test('effectivePeerVolume multiplica master y peer y silencia con deafen', () => {
  assert.equal(effectivePeerVolume({ deafened: false, masterVolume: 100, peerVolume: 100 }), 100)
  assert.equal(effectivePeerVolume({ deafened: false, masterVolume: 200, peerVolume: 50 }), 100)
  assert.equal(effectivePeerVolume({ deafened: true, masterVolume: 200, peerVolume: 200 }), 0)
})

test('micErrorKind clasifica los nombres de error de getUserMedia', () => {
  assert.equal(micErrorKind('NotAllowedError'), 'denied')
  assert.equal(micErrorKind('PermissionDeniedError'), 'denied')
  assert.equal(micErrorKind('NotFoundError'), 'not_found')
  assert.equal(micErrorKind('OverconstrainedError'), 'not_found')
  assert.equal(micErrorKind('NotReadableError'), 'busy')
  assert.equal(micErrorKind('AbortError'), 'busy')
  assert.equal(micErrorKind('TypeError'), 'other')
  assert.equal(micErrorKind(undefined), 'other')
})

test('micEnvironmentIssues informa de contexto inseguro o API ausente', () => {
  assert.deepEqual(micEnvironmentIssues({ secureContext: true, hasMediaDevices: true, hasGetUserMedia: true }), [])
  assert.deepEqual(micEnvironmentIssues({ secureContext: false, hasMediaDevices: true, hasGetUserMedia: true }), ['insecure'])
  assert.deepEqual(micEnvironmentIssues({ secureContext: true, hasMediaDevices: false, hasGetUserMedia: false }), ['no_media'])
  assert.deepEqual(micEnvironmentIssues({ secureContext: true, hasMediaDevices: true, hasGetUserMedia: false }), ['no_gum'])
})

test('isMicPermissionBlocked solo bloquea con denied', () => {
  assert.equal(isMicPermissionBlocked('denied'), true)
  assert.equal(isMicPermissionBlocked('granted'), false)
  assert.equal(isMicPermissionBlocked('prompt'), false)
  assert.equal(isMicPermissionBlocked('unknown'), false)
})

test('parseVoicePrefs devuelve valores por defecto ante datos ausentes o corruptos', () => {
  assert.deepEqual(parseVoicePrefs(null), defaultVoicePrefs())
  assert.deepEqual(parseVoicePrefs('{no json'), defaultVoicePrefs())
  assert.deepEqual(parseVoicePrefs('null'), defaultVoicePrefs())
  assert.deepEqual(parseVoicePrefs(JSON.stringify({ version: 999, inputDeviceId: 'x' })), defaultVoicePrefs())
})

test('parseVoicePrefs conserva campos válidos y corrige los inválidos', () => {
  const prefs = parseVoicePrefs(JSON.stringify({
    version: VOICE_PREFS_VERSION,
    inputDeviceId: 'mic-1',
    outputDeviceId: 42,
    masterVolume: 500,
    peerVolume: 'alto',
  }))
  assert.equal(prefs.inputDeviceId, 'mic-1')
  assert.equal(prefs.outputDeviceId, '')
  assert.equal(prefs.masterVolume, 200)
  assert.equal(prefs.peerVolume, 100)
})
