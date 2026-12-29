/**
 * F4.28 — Modular HUD.
 *
 * Configuración versionada y separada de los datos técnicos y del progreso de
 * entrenamiento. Se guarda en el almacenamiento del renderer con su propia
 * clave (`t8_hud_layout_v1`) porque `user-prefs.json` de Rust solo admite sus
 * claves conocidas; no se modifican contratos Rust ni IPC.
 */

export const HUD_KEY = 't8_hud_layout_v1'
export const HUD_VERSION = 1

export type HudPanelId = 'profile' | 'combos' | 'framedata' | 'punishment' | 'matchup' | 'voice'

/** Paneles que el HUD puede configurar, en orden canónico. */
export const HUD_PANEL_IDS: HudPanelId[] = ['profile', 'combos', 'framedata', 'punishment', 'matchup', 'voice']

export type HudPanelKind = 'banner' | 'browser' | 'view' | 'dock'
export type HudPanelSize = 'sm' | 'md' | 'lg'
export type HudDensity = 'compact' | 'comfortable'
export type HudPresetId = 'compact' | 'combat' | 'training' | 'full'

export interface HudPanelMeta {
  id: HudPanelId
  labelKey: string
  kind: HudPanelKind
  /** Puede convivir con otros paneles de la franja superior. */
  stackable: boolean
}

export const HUD_PANELS: Record<HudPanelId, HudPanelMeta> = {
  profile: { id: 'profile', labelKey: 'hud.panel_profile', kind: 'banner', stackable: true },
  combos: { id: 'combos', labelKey: 'hud.panel_combos', kind: 'browser', stackable: false },
  framedata: { id: 'framedata', labelKey: 'hud.panel_framedata', kind: 'view', stackable: false },
  punishment: { id: 'punishment', labelKey: 'hud.panel_punishment', kind: 'view', stackable: false },
  matchup: { id: 'matchup', labelKey: 'hud.panel_matchup', kind: 'view', stackable: false },
  voice: { id: 'voice', labelKey: 'hud.panel_voice', kind: 'view', stackable: false },
}

export interface HudPanelConfig {
  visible: boolean
  /** Posición dentro de la franja a la que pertenece el panel. */
  order: number
  size: HudPanelSize
}

export interface HudConfig {
  version: number
  preset: HudPresetId | 'custom'
  density: HudDensity
  showTitles: boolean
  /** F4.30: barra lateral contraída (solo iconos). */
  sidebarCollapsed: boolean
  panels: Record<HudPanelId, HudPanelConfig>
}

/** Alturas del banner por tamaño (px): nunca por debajo del mínimo legible. */
export const PANEL_HEIGHTS: Record<HudPanelSize, number> = { sm: 86, md: 96, lg: 108 }
export const HUD_SIZES: HudPanelSize[] = ['sm', 'md', 'lg']

/** Paneles visibles de cada perfil. Los perfiles son puntos de partida editables. */
export const HUD_PRESETS: Record<HudPresetId, HudPanelId[]> = {
  compact: ['profile', 'combos'],
  combat: ['profile', 'combos', 'framedata'],
  training: ['profile', 'combos', 'framedata', 'punishment'],
  full: [...HUD_PANEL_IDS],
}

export const HUD_PRESET_IDS: HudPresetId[] = ['compact', 'combat', 'training', 'full']

function basePanels(): Record<HudPanelId, HudPanelConfig> {
  const panels = {} as Record<HudPanelId, HudPanelConfig>
  HUD_PANEL_IDS.forEach((id, index) => {
    panels[id] = { visible: true, order: index, size: 'md' }
  })
  return panels
}

/**
 * Configuración predeterminada: todos los paneles visibles, como hasta ahora
 * (no se retira ninguna función existente al estrenar el HUD).
 */
export function defaultHudConfig(): HudConfig {
  return { version: HUD_VERSION, preset: 'full', density: 'comfortable', showTitles: true, sidebarCollapsed: false, panels: basePanels() }
}

/** Aplica un perfil predefinido conservando densidad y títulos. */
export function applyPreset(config: HudConfig, preset: HudPresetId): HudConfig {
  const visible = new Set(HUD_PRESETS[preset])
  const panels = {} as Record<HudPanelId, HudPanelConfig>
  HUD_PANEL_IDS.forEach((id, index) => {
    panels[id] = { ...config.panels[id], visible: visible.has(id), order: index }
  })
  return { ...config, preset, panels }
}

/** Activa/desactiva un panel. Pasa a configuración personalizada. */
export function togglePanel(config: HudConfig, id: HudPanelId): HudConfig {
  const panels = { ...config.panels, [id]: { ...config.panels[id], visible: !config.panels[id].visible } }
  return { ...config, preset: 'custom', panels }
}

/**
 * Reordena un panel (subir/bajar) intercambiando su orden con el vecino.
 * No requiere arrastre ni dependencias nuevas.
 */
export function movePanel(config: HudConfig, id: HudPanelId, direction: -1 | 1): HudConfig {
  const stackable = HUD_PANEL_IDS.filter((panelId) => HUD_PANELS[panelId].stackable)
  const ordered = orderedPanels(config).filter((panel) => stackable.includes(panel))
  const index = ordered.findIndex((panel) => panel === id)
  const swapWith = ordered[index + direction]
  if (index < 0 || !swapWith) return config
  const panels = {
    ...config.panels,
    [id]: { ...config.panels[id], order: config.panels[swapWith].order },
    [swapWith]: { ...config.panels[swapWith], order: config.panels[id].order },
  }
  return { ...config, preset: 'custom', panels }
}

/** Ajusta el tamaño de un panel dentro de los valores admitidos. */
export function setPanelSize(config: HudConfig, id: HudPanelId, size: HudPanelSize): HudConfig {
  if (!HUD_SIZES.includes(size)) return config
  return { ...config, panels: { ...config.panels, [id]: { ...config.panels[id], size } } }
}

export function setDensity(config: HudConfig, density: HudDensity): HudConfig {
  return { ...config, density }
}

export function setShowTitles(config: HudConfig, showTitles: boolean): HudConfig {
  return { ...config, showTitles }
}

/** F4.30: contrae o expande la barra lateral sin tocar el resto del HUD. */
export function setSidebarCollapsed(config: HudConfig, sidebarCollapsed: boolean): HudConfig {
  return { ...config, sidebarCollapsed }
}

/** Restaura la disposición predeterminada. */
export function resetHudConfig(): HudConfig {
  return defaultHudConfig()
}

export const isPanelVisible = (config: HudConfig, id: HudPanelId): boolean => config.panels[id].visible

/** Paneles ordenados por su `order` actual. */
export function orderedPanels(config: HudConfig): HudPanelId[] {
  return [...HUD_PANEL_IDS].sort((a, b) => config.panels[a].order - config.panels[b].order)
}

/**
 * Interpreta la configuración guardada: JSON corrupto, versión desconocida o
 * valores inválidos devuelven la configuración predeterminada (nunca bloquean
 * la aplicación ni dejan el HUD vacío).
 */
export function parseHudConfig(raw: string | null): HudConfig {
  const fallback = defaultHudConfig()
  if (!raw) return fallback
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (typeof parsed !== 'object' || parsed === null) return fallback
  const data = parsed as Partial<HudConfig>
  if (data.version !== HUD_VERSION || typeof data.panels !== 'object' || data.panels === null) return fallback

  const panels = basePanels()
  const usedOrders = new Set<number>()
  for (const id of HUD_PANEL_IDS) {
    const value = (data.panels as Record<string, unknown>)[id]
    if (typeof value !== 'object' || value === null) continue
    const panel = value as Partial<HudPanelConfig>
    const order = typeof panel.order === 'number' && Number.isInteger(panel.order) && panel.order >= 0 && !usedOrders.has(panel.order) ? panel.order : undefined
    if (order !== undefined) usedOrders.add(order)
    panels[id] = {
      visible: panel.visible !== false,
      order: order ?? panels[id].order,
      size: HUD_SIZES.includes(panel.size as HudPanelSize) ? (panel.size as HudPanelSize) : 'md',
    }
  }
  // Órdenes duplicados o ausentes: se normalizan al índice canónico.
  const ordered = Object.entries(panels).sort((a, b) => a[1].order - b[1].order).map(([id]) => id as HudPanelId)
  ordered.forEach((id, index) => { panels[id].order = index })

  return {
    version: HUD_VERSION,
    preset: typeof data.preset === 'string' && (HUD_PRESET_IDS.includes(data.preset as HudPresetId) || data.preset === 'custom') ? data.preset : 'custom',
    density: data.density === 'compact' || data.density === 'comfortable' ? data.density : 'comfortable',
    showTitles: data.showTitles !== false,
    // Las configuraciones anteriores a F4.30 no tienen el campo: se expande.
    sidebarCollapsed: data.sidebarCollapsed === true,
    panels,
  }
}
