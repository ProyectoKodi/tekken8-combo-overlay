// Opacidad y tamaño del mando Xbox (ventana flotante). Se guardan en localStorage,
// que comparten la ventana principal y la del mando (mismo origen).

import { DEFAULT_PAD_MAP, PAD_SOURCES, type PadMap, type PadSource } from './gamepadPad.ts'

export const GAMEPAD_PREFS_KEY = 'gamepadPrefs'

export interface GamepadPrefs {
  /** 0.2 (muy tenue) a 1 (opaco). */
  opacity: number
  /** 0.6 a 1: la ventana del mando mide 170 px de alto, por eso no se amplía. */
  scale: number
  /** Botón del mando asignado a cada botón de Tekken. */
  padMap: PadMap
}

export const DEFAULT_GAMEPAD_PREFS: GamepadPrefs = { opacity: 1, scale: 1, padMap: { ...DEFAULT_PAD_MAP } }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function normalizeGamepadPrefs(raw: unknown): GamepadPrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const num = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback
  const rawMap = o.padMap && typeof o.padMap === 'object' ? (o.padMap as Record<string, unknown>) : {}
  const padMap: PadMap = { ...DEFAULT_PAD_MAP }
  for (const name of Object.keys(DEFAULT_PAD_MAP) as (keyof PadMap)[]) {
    const source = rawMap[name]
    if (PAD_SOURCES.includes(source as PadSource)) padMap[name] = source as PadSource
  }
  return {
    opacity: clamp(num(o.opacity, DEFAULT_GAMEPAD_PREFS.opacity), 0.2, 1),
    scale: clamp(num(o.scale, DEFAULT_GAMEPAD_PREFS.scale), 0.6, 1),
    padMap,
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
