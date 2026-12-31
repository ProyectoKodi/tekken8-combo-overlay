// Se ejecuta con `npm test` (node:test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HUD_KEY,
  HUD_PANEL_IDS,
  HUD_PANELS,
  HUD_PRESETS,
  HUD_VERSION,
  applyPreset,
  defaultHudConfig,
  isPanelVisible,
  movePanel,
  orderedPanels,
  parseHudConfig,
  resetHudConfig,
  setDensity,
  setPanelSize,
  setShowTitles,
  setSidebarCollapsed,
  togglePanel,
} from '../src/renderer/hud/hudLayout.ts'

// --- Perfiles predefinidos ---------------------------------------------------

test('los perfiles predefinidos activan sus paneles', () => {
  const base = defaultHudConfig()
  for (const preset of ['compact', 'combat', 'training', 'full'] as const) {
    const config = applyPreset(base, preset)
    assert.equal(config.preset, preset)
    for (const id of HUD_PANEL_IDS) {
      assert.equal(config.panels[id].visible, HUD_PRESETS[preset].includes(id), `${preset}:${id}`)
    }
  }
  // El perfil completo muestra todos los módulos.
  assert.equal(applyPreset(base, 'full').panels.matchup.visible, true)
  // El compacto deja fuera las herramientas técnicas.
  assert.equal(applyPreset(base, 'compact').panels.framedata.visible, false)
})

// --- Activación de paneles --------------------------------------------------

test('activar y desactivar paneles pasa a configuración personalizada', () => {
  const config = defaultHudConfig()
  const off = togglePanel(config, 'framedata')
  assert.equal(off.panels.framedata.visible, false)
  assert.equal(off.preset, 'custom')
  assert.equal(togglePanel(off, 'framedata').panels.framedata.visible, true)
  // El resto de paneles no cambia.
  assert.equal(off.panels.profile.visible, config.panels.profile.visible)
})

// --- Reordenamiento ---------------------------------------------------------

test('reordenar solo actúa sobre paneles apilables y respeta los extremos', () => {
  const config = defaultHudConfig()
  const stackable = orderedPanels(config).filter((id) => HUD_PANELS[id].stackable)
  // F4.39: retirados los controles rápidos, solo queda el banner como apilable.
  assert.deepEqual(stackable, ['profile'])
  assert.equal(movePanel(config, 'profile', -1), config)
  assert.equal(movePanel(config, 'profile', 1), config)
  // Un panel no apilable no participa en el orden.
  assert.equal(movePanel(config, 'combos', 1), config)
  assert.equal(movePanel(config, 'framedata', -1), config)
})

// --- Límites de tamaño ------------------------------------------------------

test('el tamaño de panel solo admite valores válidos', () => {
  const config = defaultHudConfig()
  assert.equal(setPanelSize(config, 'profile', 'lg').panels.profile.size, 'lg')
  assert.equal(setPanelSize(config, 'profile', 'xl' as never).panels.profile.size, 'md')
})

// --- Recuperación y compatibilidad ------------------------------------------

test('configuración corrupta o de otra versión vuelve a la predeterminada', () => {
  assert.deepEqual(parseHudConfig(null), defaultHudConfig())
  assert.deepEqual(parseHudConfig('{ roto'), defaultHudConfig())
  assert.deepEqual(parseHudConfig(JSON.stringify({ version: 99, panels: {} })), defaultHudConfig())
  assert.deepEqual(parseHudConfig(JSON.stringify({ version: HUD_VERSION })), defaultHudConfig())
})

test('configuraciones antiguas o parciales se normalizan sin perder paneles', () => {
  // Ejemplo mínimo: solo un panel con valores raros y órdenes duplicados.
  const raw = JSON.stringify({
    version: HUD_VERSION,
    panels: {
      profile: { visible: false, order: 1, size: 'enorme' },
      quickControls: { visible: true, order: 1 },
      framedata: 'no-es-objeto',
    },
  })
  const config = parseHudConfig(raw)
  assert.equal(config.version, HUD_VERSION)
  assert.equal(config.panels.profile.visible, false)
  assert.equal(config.panels.profile.size, 'md')
  assert.equal(config.panels.framedata.visible, true, 'el panel inválido vuelve al default')
  // F4.39: una configuración antigua con controles rápidos se normaliza sin ellos.
  assert.equal('quickControls' in config.panels, false)
  // Los órdenes quedan normalizados: 0..n-1 sin duplicados.
  const orders = HUD_PANEL_IDS.map((id) => config.panels[id].order).sort((a, b) => a - b)
  assert.deepEqual(orders, HUD_PANEL_IDS.map((_, i) => i))
  // Sin campos opcionales, densidad y títulos usan sus defaults.
  assert.equal(config.density, 'comfortable')
  assert.equal(config.showTitles, true)
})

// --- Restauración -----------------------------------------------------------

test('restaurar devuelve la disposición predeterminada', () => {
  const changed = setShowTitles(setDensity(togglePanel(defaultHudConfig(), 'combos'), 'compact'), false)
  const restored = resetHudConfig()
  assert.equal(restored.density, 'comfortable')
  assert.equal(restored.showTitles, true)
  assert.equal(restored.preset, 'full')
  for (const id of HUD_PANEL_IDS) assert.equal(isPanelVisible(restored, id), true)
  assert.notDeepEqual(changed, restored)
})

// --- Persistencia independiente --------------------------------------------

test('la clave del HUD es propia y no pisa otros datos', () => {
  assert.equal(HUD_KEY, 't8_hud_layout_v1')
  for (const other of ['t8_matchup_database_v1', 't8_punishment_progress_v1', 't8_frame_favorites']) {
    assert.notEqual(HUD_KEY, other)
  }
})

// --- Barra lateral (F4.30) --------------------------------------------------

test('la barra lateral se contrae y expande sin tocar el resto del HUD', () => {
  const config = applyPreset(defaultHudConfig(), 'training')
  assert.equal(config.sidebarCollapsed, false)
  const collapsed = setSidebarCollapsed(config, true)
  assert.equal(collapsed.sidebarCollapsed, true)
  // El resto de la configuración no cambia.
  assert.equal(collapsed.preset, config.preset)
  assert.deepEqual(collapsed.panels, config.panels)
  assert.equal(collapsed.density, config.density)
  assert.equal(collapsed.showTitles, config.showTitles)
  // Aplicar un perfil conserva el estado de la barra.
  assert.equal(applyPreset(collapsed, 'compact').sidebarCollapsed, true)
  // Contraer cuando ya está contraída es idempotente.
  assert.deepEqual(setSidebarCollapsed(collapsed, true), collapsed)
})

test('la preferencia de barra lateral persiste y es compatible con configuraciones antiguas', () => {
  // Configuración anterior a F4.30 (sin el campo): barra expandida.
  const legacy = JSON.stringify({ version: HUD_VERSION, preset: 'full', density: 'compact', showTitles: false, panels: {} })
  assert.equal(parseHudConfig(legacy).sidebarCollapsed, false)
  assert.equal(parseHudConfig(legacy).density, 'compact')
  // Ida y vuelta con el campo guardado.
  const saved = setSidebarCollapsed(defaultHudConfig(), true)
  assert.equal(parseHudConfig(JSON.stringify(saved)).sidebarCollapsed, true)
})

// --- Navegación existente ---------------------------------------------------

test('el HUD conserva los módulos de navegación anteriores', () => {
  for (const id of ['framedata', 'punishment', 'matchup', 'combos', 'profile', 'voice'] as const) {
    assert.ok(HUD_PANEL_IDS.includes(id), `falta ${id}`)
  }
  // F4.39: la franja «Rápido» ya no forma parte de paneles ni perfiles.
  assert.equal((HUD_PANEL_IDS as string[]).includes('quickControls'), false)
  for (const preset of Object.values(HUD_PRESETS)) {
    assert.equal((preset as string[]).includes('quickControls'), false)
  }
})
