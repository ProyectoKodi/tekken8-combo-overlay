// Fase 1 de docs/plan_voice_rooms.md: señalización manual (node:test, sin WebRTC).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANSWER_PREFIX,
  OFFER_PREFIX,
  SIGNAL_VERSION,
  createRoomCode,
  decodeSignal,
  encodeSignal,
  normalizeRoomName,
  type VoiceSignal,
} from '../src/renderer/voice/signaling.ts'

const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\n'
const offer: VoiceSignal = { version: SIGNAL_VERSION, kind: 'offer', room: 'Arena', from: 'Lucia', sdp }
const answer: VoiceSignal = { version: SIGNAL_VERSION, kind: 'answer', room: 'Arena', from: 'Ana', sdp }

test('encodeSignal usa el prefijo de cada tipo', () => {
  assert.ok(encodeSignal(offer).startsWith(`${OFFER_PREFIX}.`))
  assert.ok(encodeSignal(answer).startsWith(`${ANSWER_PREFIX}.`))
})

test('ida y vuelta de oferta y respuesta conserva los campos', () => {
  const decodedOffer = decodeSignal(encodeSignal(offer), 'offer')
  assert.deepEqual(decodedOffer, { ok: true, signal: offer })
  const decodedAnswer = decodeSignal(encodeSignal(answer), 'answer')
  assert.deepEqual(decodedAnswer, { ok: true, signal: answer })
})

test('decodeSignal tolera espacios alrededor del texto copiado', () => {
  const result = decodeSignal(`  \n${encodeSignal(offer)}\n `)
  assert.equal(result.ok, true)
})

test('decodeSignal rechaza texto sin separador como format', () => {
  assert.deepEqual(decodeSignal('nada de esto'), { ok: false, error: 'format' })
  assert.deepEqual(decodeSignal('.solo-punto'), { ok: false, error: 'format' })
})

test('decodeSignal distingue versión distinta de formato inválido', () => {
  assert.deepEqual(decodeSignal('T8VOICE-O9.AAAA'), { ok: false, error: 'version' })
  assert.deepEqual(decodeSignal('OTRA-COSA.AAAA'), { ok: false, error: 'format' })
})

test('decodeSignal rechaza base64 o JSON corruptos como format', () => {
  assert.deepEqual(decodeSignal(`${OFFER_PREFIX}.%%%`), { ok: false, error: 'format' })
  const notJson = `${OFFER_PREFIX}.${btoa('no es json')}`
  assert.deepEqual(decodeSignal(notJson), { ok: false, error: 'format' })
})

test('decodeSignal exige el tipo esperado en cada paso', () => {
  assert.deepEqual(decodeSignal(encodeSignal(offer), 'answer'), { ok: false, error: 'kind' })
  assert.deepEqual(decodeSignal(encodeSignal(answer), 'offer'), { ok: false, error: 'kind' })
})

test('decodeSignal rechaza un tipo declarado que no coincide con el prefijo', () => {
  const forged = { ...offer, kind: 'answer' }
  const raw = `${OFFER_PREFIX}.${btoa(JSON.stringify({ ...forged, version: SIGNAL_VERSION }))}`
  assert.deepEqual(decodeSignal(raw), { ok: false, error: 'kind' })
})

test('decodeSignal rechaza versión de payload distinta', () => {
  const raw = `${OFFER_PREFIX}.${btoa(JSON.stringify({ ...offer, version: 99 }))}`
  assert.deepEqual(decodeSignal(raw), { ok: false, error: 'version' })
})

test('decodeSignal valida campos obligatorios y el SDP', () => {
  const build = (patch: Record<string, unknown>) =>
    `${OFFER_PREFIX}.${btoa(JSON.stringify({ ...offer, ...patch }))}`
  assert.deepEqual(decodeSignal(build({ room: '   ' })), { ok: false, error: 'fields' })
  assert.deepEqual(decodeSignal(build({ room: 42 })), { ok: false, error: 'fields' })
  assert.deepEqual(decodeSignal(build({ from: undefined })), { ok: false, error: 'fields' })
  assert.deepEqual(decodeSignal(build({ sdp: 'sin cabecera' })), { ok: false, error: 'fields' })
})

test('decodeSignal rechaza payload que no es objeto', () => {
  const raw = `${OFFER_PREFIX}.${btoa(JSON.stringify(null))}`
  assert.deepEqual(decodeSignal(raw), { ok: false, error: 'fields' })
})

test('createRoomCode usa solo el alfabeto sin caracteres ambiguos y 6 posiciones', () => {
  const code = createRoomCode((size) => new Uint8Array(size).map((_, i) => i * 37))
  assert.equal(code.length, 6)
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/)
  assert.doesNotMatch(code, /[01IO]/)
})

test('createRoomCode genera códigos distintos con entropía real', () => {
  const codes = new Set(Array.from({ length: 50 }, () => createRoomCode()))
  assert.ok(codes.size > 45)
})

test('normalizeRoomName recorta, colapsa espacios y limita a 40 caracteres', () => {
  assert.equal(normalizeRoomName('  Sala   de  prueba  '), 'Sala de prueba')
  assert.equal(normalizeRoomName('x'.repeat(60)).length, 40)
  assert.equal(normalizeRoomName('   '), '')
})
