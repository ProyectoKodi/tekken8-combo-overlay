import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileFields } from '../src/renderer/utils/ewgf.ts'

test('profileFields conserva solo campos sencillos, con o sin envoltorio data', () => {
  assert.deepEqual(profileFields({ name: 'SuperMan', rank: 12, pro: true, tags: ['a'], nested: { x: 1 } }), [
    ['name', 'SuperMan'],
    ['rank', '12'],
    ['pro', 'true'],
  ])
  assert.deepEqual(profileFields({ data: { name: 'X' } }), [['name', 'X']])
  assert.deepEqual(profileFields(['no', 'objeto']), [])
  assert.deepEqual(profileFields(null), [])
})
