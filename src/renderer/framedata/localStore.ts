import { CHARACTER_NAMES } from '../types/combo.ts'

/**
 * F4.39 — Utilidades de los almacenes locales de los módulos de entrenamiento.
 *
 * Todo lo que escribe el usuario vive en claves propias y versionadas, separado
 * de los paquetes técnicos verificados, de los favoritos de combos y del
 * progreso existente. La lectura es siempre tolerante: un JSON corrupto o de
 * otra versión devuelve el almacén vacío en lugar de romper la interfaz.
 */

const KNOWN_CHARACTERS = new Set(CHARACTER_NAMES)

export const isKnownCharacter = (name: string): boolean => KNOWN_CHARACTERS.has(name)

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseStoredJson(raw: string | null): unknown {
  if (!raw) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function readStoredRaw(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStoredRaw(key: string, value: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(key, value)
    return true
  } catch (error) {
    console.error(`[local-data] no se pudo guardar ${key}:`, error)
    return false
  }
}

export function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function optionalText(value: unknown): string | undefined {
  const text = cleanText(value)
  return text ? text : undefined
}

/** Acepta una lista o texto separado por comas; recorta, quita vacíos y deduplica. */
export function parseProperties(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of list) {
    const text = typeof item === 'string' ? item.trim() : ''
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(text)
    if (result.length >= 12) break
  }
  return result
}

export type OptionalIntegerInput = number | string | null | undefined

export type IntegerResult = { ok: true; value: number | undefined } | { ok: false }

/**
 * Convierte un entero opcional escrito por el usuario. Vacío = campo ausente
 * (nunca se rellena con 0); texto no entero o fuera de rango = error.
 */
export function parseOptionalInteger(value: OptionalIntegerInput, min: number, max: number): IntegerResult {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return { ok: true, value: undefined }
    if (!/^[+-]?\d+$/.test(text)) return { ok: false }
    const num = Number(text)
    if (!Number.isInteger(num) || num < min || num > max) return { ok: false }
    return { ok: true, value: num }
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) {
    return { ok: true, value }
  }
  return { ok: false }
}

/** Texto máximo para no almacenar entradas desproporcionadas. */
export function limitedText(value: unknown, max: number): string | undefined {
  const text = optionalText(value)
  return text ? text.slice(0, max) : undefined
}
