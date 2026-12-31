// Se ejecuta con `npm test` (node:test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultHudConfig, parseHudConfig, togglePanel, HUD_VERSION } from '../src/renderer/hud/hudLayout.ts'
import {
  NAV_ENTRIES,
  VIEW_IDS,
  isNavEntryVisible,
  resolveEffectiveView,
  visibleNavEntries,
} from '../src/renderer/navigation.ts'

// --- Secciones y barra lateral ----------------------------------------------

test('las cinco secciones tienen entrada de navegación con panel propio', () => {
  assert.deepEqual(NAV_ENTRIES.map((entry) => entry.view), ['combos', 'framedata', 'punishment', 'matchup', 'voice'])
  assert.deepEqual(NAV_ENTRIES.map((entry) => entry.panel), ['combos', 'framedata', 'punishment', 'matchup', 'voice'])
  for (const entry of NAV_ENTRIES) {
    assert.ok(entry.labelKey.length > 0)
    assert.ok(entry.icon.length > 0)
  }
  // No existe una entrada de Practice/Video ni de controles rápidos en la barra.
  assert.equal(NAV_ENTRIES.some((entry) => /practice|video|quick/i.test(entry.view)), false)
  assert.deepEqual(VIEW_IDS, ['combos', 'framedata', 'punishment', 'matchup', 'voice'])
})

test('la barra lateral solo muestra secciones con panel visible', () => {
  let config = defaultHudConfig()
  assert.deepEqual(visibleNavEntries(config).map((e) => e.view), ['combos', 'framedata', 'punishment', 'matchup', 'voice'])
  config = togglePanel(config, 'voice')
  config = togglePanel(config, 'framedata')
  assert.deepEqual(visibleNavEntries(config).map((e) => e.view), ['combos', 'punishment', 'matchup'])
  const framedataEntry = NAV_ENTRIES.find((e) => e.view === 'framedata')!
  assert.equal(isNavEntryVisible(framedataEntry, config), false)
  const combosEntry = NAV_ENTRIES.find((e) => e.view === 'combos')!
  assert.equal(isNavEntryVisible(combosEntry, config), true)
})

// --- Vista efectiva ----------------------------------------------------------

test('cada sección visible se renderiza como sí misma', () => {
  const config = defaultHudConfig()
  for (const view of ['combos', 'framedata', 'punishment', 'matchup', 'voice'] as const) {
    assert.equal(resolveEffectiveView(view, config), view, view)
  }
})

test('si la sección activa está oculta se cae a Combos y si Combos también, a hidden', () => {
  let config = togglePanel(defaultHudConfig(), 'punishment')
  assert.equal(resolveEffectiveView('punishment', config), 'combos')
  // El resto de secciones visibles no se ven afectadas.
  assert.equal(resolveEffectiveView('matchup', config), 'matchup')
  assert.equal(resolveEffectiveView('combos', config), 'combos')

  config = togglePanel(config, 'combos')
  assert.equal(resolveEffectiveView('combos', config), 'hidden')
  assert.equal(resolveEffectiveView('punishment', config), 'hidden')
  // Una sección visible sigue funcionando aunque Combos esté oculto.
  assert.equal(resolveEffectiveView('matchup', config), 'matchup')
})

test('una configuración antigua con controles rápidos no altera la navegación', () => {
  const legacy = JSON.stringify({
    version: HUD_VERSION,
    preset: 'compact',
    panels: {
      profile: { visible: true, order: 0, size: 'md' },
      combos: { visible: true, order: 1, size: 'md' },
      quickControls: { visible: true, order: 2, size: 'md' },
      framedata: { visible: false, order: 3, size: 'md' },
    },
  })
  const config = parseHudConfig(legacy)
  assert.deepEqual(visibleNavEntries(config).map((e) => e.view), ['combos', 'punishment', 'matchup', 'voice'])
  assert.equal(resolveEffectiveView('framedata', config), 'combos')
  assert.equal(resolveEffectiveView('combos', config), 'combos')
})
