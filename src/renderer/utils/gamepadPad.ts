// Mapeo del mando Xbox (XInput) a los botones de Tekken del indicador de práctica.
export interface GamepadState {
  connected: boolean
  buttons: number
  leftTrigger: number
  rightTrigger: number
  stickLx: number
  stickLy: number
  stickRx: number
  stickRy: number
}

export type PadButton = 'LP' | 'MP' | 'HP' | 'LK' | 'MK' | 'HK'

export const XINPUT_BUTTON = {
  A: 0x1000,
  B: 0x2000,
  X: 0x4000,
  Y: 0x8000,
  LB: 0x0100,
  RB: 0x0200,
} as const

// Umbral del gatillo (0–255) para considerarlo pulsado.
export const TRIGGER_THRESHOLD = 30

// Botón del mando que dispara cada botón de Tekken (configurable en el panel HUD).
export type PadSource = 'A' | 'B' | 'X' | 'Y' | 'LB' | 'RB'
export type PadMap = Record<Exclude<PadButton, 'HK'>, PadSource>
export const PAD_SOURCES: readonly PadSource[] = ['A', 'B', 'X', 'Y', 'LB', 'RB']
export const DEFAULT_PAD_MAP: PadMap = { LP: 'X', MP: 'Y', HP: 'RB', LK: 'A', MK: 'B' }

// LB y LT no son botones de Tekken: solo se muestran iluminados en el panel.
export function pressedAuxInputs(state: GamepadState): { lb: boolean; lt: boolean } {
  if (!state.connected) return { lb: false, lt: false }
  return {
    lb: (state.buttons & XINPUT_BUTTON.LB) !== 0,
    lt: state.leftTrigger >= TRIGGER_THRESHOLD,
  }
}

export function pressedPadButtons(state: GamepadState, map: PadMap = DEFAULT_PAD_MAP): PadButton[] {
  if (!state.connected) return []
  const pressed: PadButton[] = (Object.keys(map) as Exclude<PadButton, 'HK'>[])
    .filter((name) => (state.buttons & XINPUT_BUTTON[map[name]]) !== 0)
  if (state.rightTrigger >= TRIGGER_THRESHOLD) pressed.push('HK')
  return pressed
}

/**
 * Asistente de mapeo: devuelve el botón del mando (de los permitidos) que acaba de
 * pasar de soltado a pulsado entre dos lecturas. null si no hay ninguno nuevo.
 */
export function risingPadSource(prev: GamepadState | null, next: GamepadState): PadSource | null {
  const before = prev?.buttons ?? 0
  for (const source of PAD_SOURCES) {
    const bit = XINPUT_BUTTON[source]
    if ((next.buttons & bit) !== 0 && (before & bit) === 0) return source
  }
  return null
}

/** Orden en que el asistente pide cada botón de Tekken. */
export const PAD_WIZARD_STEPS: readonly (keyof PadMap)[] = ['LP', 'MP', 'HP', 'LK', 'MK']
export interface PadWizard { step: number; draft: PadMap; done: boolean }

/** Asigna el botón pulsado al paso actual y avanza; marca `done` al completar el último. */
export function advancePadWizard(w: PadWizard, source: PadSource): PadWizard {
  if (w.done) return w
  const draft = { ...w.draft, [PAD_WIZARD_STEPS[w.step]]: source }
  const step = w.step + 1
  return { step, draft, done: step >= PAD_WIZARD_STEPS.length }
}
