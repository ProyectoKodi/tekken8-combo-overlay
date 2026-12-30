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

const BUTTON_MAP: ReadonlyArray<[PadButton, number]> = [
  ['LP', XINPUT_BUTTON.X],
  ['MP', XINPUT_BUTTON.Y],
  ['HP', XINPUT_BUTTON.RB],
  ['LK', XINPUT_BUTTON.A],
  ['MK', XINPUT_BUTTON.B],
]

// LB y LT no son botones de Tekken: solo se muestran iluminados en el panel.
export function pressedAuxInputs(state: GamepadState): { lb: boolean; lt: boolean } {
  if (!state.connected) return { lb: false, lt: false }
  return {
    lb: (state.buttons & XINPUT_BUTTON.LB) !== 0,
    lt: state.leftTrigger >= TRIGGER_THRESHOLD,
  }
}

export function pressedPadButtons(state: GamepadState): PadButton[] {
  if (!state.connected) return []
  const pressed: PadButton[] = BUTTON_MAP
    .filter(([, mask]) => (state.buttons & mask) !== 0)
    .map(([name]) => name)
  if (state.rightTrigger >= TRIGGER_THRESHOLD) pressed.push('HK')
  return pressed
}
