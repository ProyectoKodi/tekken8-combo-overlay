// Indicador de botones de práctica: asignación del mando Xbox a LP/MP/HP/LK/MK/HK (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pressedPadButtons, pressedAuxInputs, XINPUT_BUTTON, TRIGGER_THRESHOLD } from '../src/renderer/utils/gamepadPad.ts'

test('LB y LT se iluminan aunque no sean botones de Tekken', () => {
  assert.deepEqual(pressedAuxInputs({ ...idle, buttons: XINPUT_BUTTON.LB }), { lb: true, lt: false })
  assert.deepEqual(pressedAuxInputs({ ...idle, leftTrigger: TRIGGER_THRESHOLD }), { lb: false, lt: true })
  assert.deepEqual(pressedAuxInputs({ ...idle, leftTrigger: TRIGGER_THRESHOLD - 1 }), { lb: false, lt: false })
  assert.deepEqual(pressedAuxInputs({ ...idle, connected: false, buttons: 0xffff }), { lb: false, lt: false })
})

test('LB y LT no cambian la asignación de Tekken', () => {
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.LB, leftTrigger: 255 }), [])
})

const idle = { connected: true, buttons: 0, leftTrigger: 0, rightTrigger: 0, stickLx: 0, stickLy: 0 }

test('sin mando conectado no hay botones pulsados', () => {
  assert.deepEqual(pressedPadButtons({ ...idle, connected: false, buttons: 0xffff }), [])
})

test('cada botón Xbox enciende su botón de Tekken', () => {
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.X }), ['LP'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.Y }), ['MP'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.RB }), ['HP'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.A }), ['LK'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.B }), ['MK'])
})

test('el gatillo derecho por encima del umbral enciende HK', () => {
  assert.deepEqual(pressedPadButtons({ ...idle, rightTrigger: TRIGGER_THRESHOLD }), ['HK'])
  assert.deepEqual(pressedPadButtons({ ...idle, rightTrigger: TRIGGER_THRESHOLD - 1 }), [])
})

test('varios botones a la vez se devuelven todos', () => {
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.X | XINPUT_BUTTON.A }), ['LP', 'LK'])
})

test('un mapa personalizado cambia el botón del mando que dispara cada botón de Tekken', () => {
  const map = { LP: 'A', MP: 'Y', HP: 'RB', LK: 'X', MK: 'B' } as const
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.A }, map), ['LP'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.X }, map), ['LK'])
  assert.deepEqual(pressedPadButtons({ ...idle, buttons: XINPUT_BUTTON.X }), ['LP'])
})
