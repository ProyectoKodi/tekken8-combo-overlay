import type { HudConfig, HudPanelId } from './hud/hudLayout'
import type { IconName } from './components/ui/Icon'

/**
 * F4.39 — Navegación entre las secciones de la aplicación.
 *
 * Extrae a lógica pura la relación entre `activeView`, la visibilidad del HUD
 * y las entradas de la barra lateral para poder probarla sin montar React.
 */

export type ViewId = 'combos' | 'framedata' | 'punishment' | 'matchup' | 'voice'

export interface NavEntry {
  view: ViewId
  panel: HudPanelId
  icon: IconName
  labelKey: string
  /** Etiqueta corta bajo el icono en la barra lateral. */
  shortLabelKey: string
}

/** Las secciones principales, en orden fijo. */
export const NAV_ENTRIES: NavEntry[] = [
  { view: 'combos', panel: 'combos', icon: 'trophy', labelKey: 'nav.combos', shortLabelKey: 'nav.short_combos' },
  { view: 'framedata', panel: 'framedata', icon: 'note', labelKey: 'framedata.open', shortLabelKey: 'nav.short_framedata' },
  { view: 'punishment', panel: 'punishment', icon: 'target', labelKey: 'punishment.open', shortLabelKey: 'nav.short_punishment' },
  { view: 'matchup', panel: 'matchup', icon: 'shield', labelKey: 'matchup.open_title', shortLabelKey: 'nav.short_matchup' },
  { view: 'voice', panel: 'voice', icon: 'mic', labelKey: 'voice.open', shortLabelKey: 'nav.short_voice' },
]

/** Identificadores de las secciones, en el mismo orden que la barra lateral. */
export const VIEW_IDS: ViewId[] = NAV_ENTRIES.map((entry) => entry.view)

/**
 * Vista que se renderiza realmente. Si la sección activa está oculta en el HUD
 * se cae a Combos; si Combos también está oculto, se muestra el aviso (`hidden`).
 */
export function resolveEffectiveView(activeView: ViewId, config: HudConfig): ViewId | 'hidden' {
  if (activeView === 'combos') {
    return config.panels.combos.visible ? 'combos' : 'hidden'
  }
  if (config.panels[activeView]?.visible) return activeView
  return config.panels.combos.visible ? 'combos' : 'hidden'
}

/** Entradas visibles en la barra lateral según la configuración del HUD. */
export function visibleNavEntries(config: HudConfig): NavEntry[] {
  return NAV_ENTRIES.filter((entry) => config.panels[entry.panel]?.visible)
}

/** ¿La sección está presente en la barra lateral? */
export function isNavEntryVisible(entry: NavEntry, config: HudConfig): boolean {
  return config.panels[entry.panel]?.visible === true
}
