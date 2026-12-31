import test from 'node:test'
import assert from 'node:assert/strict'
import { ewgfPlayerCode } from '../src/renderer/utils/ewgf.ts'

test('extrae el código del enlace de ewgf', () => {
  assert.equal(ewgfPlayerCode('https://ewgf.gg/player/2MJ4GEqadQrj'), '2MJ4GEqadQrj')
  assert.equal(ewgfPlayerCode('https://www.ewgf.gg/player/2MJ4GEqadQrj/'), '2MJ4GEqadQrj')
})

test('rechaza enlaces que no son de ewgf o no son https', () => {
  assert.equal(ewgfPlayerCode('http://ewgf.gg/player/2MJ4GEqadQrj'), '')
  assert.equal(ewgfPlayerCode('https://example.com/player/2MJ4GEqadQrj'), '')
  assert.equal(ewgfPlayerCode('https://ewgf.gg/player/'), '')
  assert.equal(ewgfPlayerCode(undefined), '')
})
