import { test } from 'node:test'
import assert from 'node:assert/strict'
import { risingPadSource, type GamepadState } from '../src/renderer/utils/gamepadPad.ts'
import { reviewSortKey, scheduleLearned } from '../src/renderer/utils/reviewSchedule.ts'

const pad = (buttons: number): GamepadState => ({ connected: true, buttons, leftTrigger: 0, rightTrigger: 0, stickLx: 0, stickLy: 0, stickRx: 0, stickRy: 0 })

test('risingPadSource detecta solo el flanco de subida', () => {
  assert.equal(risingPadSource(pad(0), pad(0x4000)), 'X')
  assert.equal(risingPadSource(pad(0x4000), pad(0x4000)), null)
  assert.equal(risingPadSource(null, pad(0x0100)), 'LB')
  assert.equal(risingPadSource(pad(0), pad(0x0001)), null)
})

test('reviewSortKey ordena por vencimiento y deja los no programados al final', () => {
  const s = scheduleLearned({}, 'a', 0)
  assert.equal(reviewSortKey(s, 'a'), s.a.due)
  assert.equal(reviewSortKey(s, 'zzz'), Number.MAX_SAFE_INTEGER)
})

import { advancePadWizard, PAD_WIZARD_STEPS, DEFAULT_PAD_MAP } from '../src/renderer/utils/gamepadPad.ts'

test('advancePadWizard asigna en orden y termina tras los 5 botones', () => {
  let w = { step: 0, draft: { ...DEFAULT_PAD_MAP }, done: false }
  for (const src of ['A', 'B', 'X', 'Y', 'LB'] as const) w = advancePadWizard(w, src)
  assert.equal(w.done, true)
  assert.equal(w.draft.LP, 'A')
  assert.equal(w.draft.MK, 'LB')
  assert.equal(PAD_WIZARD_STEPS.length, 5)
  assert.equal(advancePadWizard(w, 'RB'), w)
})
