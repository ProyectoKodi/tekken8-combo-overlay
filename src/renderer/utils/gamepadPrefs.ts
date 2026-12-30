// Opacidad y tamaño del mando Xbox (ventana flotante). Se guardan en localStorage,
// que comparten la ventana principal y la del mando (mismo origen).

export const GAMEPAD_PREFS_KEY = 'gamepadPrefs'

export interface GamepadPrefs {
  /** 0.2 (muy tenue) a 1 (opaco). */
  opacity: number
  /** 0.6 a 1: la ventana del mando mide 170 px de alto, por eso no se amplía. */
  scale: number
}

export const DEFAULT_GAMEPAD_PREFS: GamepadPrefs = { opacity: 1, scale: 1 }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function normalizeGamepadPrefs(raw: unknown): GamepadPrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const num = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return {
    opacity: clamp(num(o.opacity, DEFAULT_GAMEPAD_PREFS.opacity), 0.2, 1),
    scale: clamp(num(o.scale, DEFAULT_GAMEPAD_PREFS.scale), 0.6, 1),
  }
}

export function readGamepadPrefs(): GamepadPrefs {
  try {
    return normalizeGamepadPrefs(JSON.parse(localStorage.getItem(GAMEPAD_PREFS_KEY) ?? 'null'))
  } catch {
    return DEFAULT_GAMEPAD_PREFS
  }
}

export function writeGamepadPrefs(prefs: GamepadPrefs): void {
  localStorage.setItem(GAMEPAD_PREFS_KEY, JSON.stringify(normalizeGamepadPrefs(prefs)))
}
