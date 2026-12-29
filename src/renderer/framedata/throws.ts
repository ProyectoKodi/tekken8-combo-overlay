import type { DataSourceRef } from './types'

/**
 * F4.26 — Datos de agarres y sus rupturas (Throw Break Trainer).
 *
 * Una ruptura SOLO se muestra si está verificada en la fuente. La categoría de
 * un agarre no se deduce de su animación ni de su comando: si la fuente no la
 * publica, queda como `unknown` y el ejercicio es no verificable.
 */

/** Categorías de ruptura. `unknown` = pendiente de verificación. */
export type ThrowBreakKind = '1' | '2' | '1+2' | 'special' | 'unknown'

export const THROW_BREAK_KINDS: ThrowBreakKind[] = ['1', '2', '1+2', 'special']

/** Un agarre tal y como lo publica su fuente. */
export interface ThrowRecord {
  /** Id estable dentro del paquete: personaje + comando + nombre normalizado. */
  id: string
  character: string
  name?: string
  command: string
  /** Ruptura verificada; `unknown` si no está publicada. */
  breakKind: ThrowBreakKind
  /** Notación exacta de la entrada de ruptura, si la fuente la da (p. ej. «1»). */
  breakNotation?: string
  /** Regla particular de un agarre especial (documentada por la fuente). */
  specialRule?: string
  sourceId: string
}

/** Paquete por personaje con versión y procedencia. */
export interface ThrowDataPack {
  character: string
  gameVersion: string
  verifiedAt?: string
  sources: DataSourceRef[]
  throws: ThrowRecord[]
}

/** ¿La respuesta correcta se conoce? Si no, el intento no cuenta como acierto/error. */
export function isVerifiable(record: Pick<ThrowRecord, 'breakKind' | 'breakNotation'>): boolean {
  if (record.breakKind === 'unknown') return false
  // Una ruptura especial exige la regla/notación documentada.
  if (record.breakKind === 'special') return Boolean(record.breakNotation?.trim())
  return true
}

export interface ThrowFilter {
  query?: string
  kind?: ThrowBreakKind | ''
}

/** Filtra agarres por texto (nombre o comando) y categoría de ruptura. */
export function filterThrows(throws: ThrowRecord[], filter: ThrowFilter): ThrowRecord[] {
  const query = (filter.query ?? '').trim().toLowerCase()
  return throws.filter((item) => {
    if (filter.kind && item.breakKind !== filter.kind) return false
    if (!query) return true
    return item.command.toLowerCase().includes(query) || (item.name ?? '').toLowerCase().includes(query)
  })
}

/** Categorías presentes realmente en los datos (sin inventar). */
export function breakKindsOf(throws: ThrowRecord[]): ThrowBreakKind[] {
  const present = new Set(throws.map((item) => item.breakKind))
  // `unknown` también es una categoría real: representa "pendiente de verificar".
  const order: ThrowBreakKind[] = [...THROW_BREAK_KINDS, 'unknown']
  return order.filter((kind) => present.has(kind))
}

// ---------------------------------------------------------------------------
// Registro de paquetes verificados
// ---------------------------------------------------------------------------

/**
 * VACÍO a propósito: no hay ninguna fuente de agarres de Tekken 8 con licencia
 * comprobada en el workspace, y no se inventan agarres ni rupturas.
 *
 * Para añadir datos: crear `framedata/throwData/<personaje>.ts` con un
 * `ThrowDataPack` (fuente, URL, licencia, versión y fecha) y registrarlo aquí.
 */
export const THROW_DATA_PACKS: ThrowDataPack[] = []

export function throwPackForCharacter(character: string): ThrowDataPack | undefined {
  return THROW_DATA_PACKS.find((pack) => pack.character === character)
}

/** Total real de agarres registrados (hoy: 0). */
export function totalThrows(): number {
  return THROW_DATA_PACKS.reduce((sum, pack) => sum + pack.throws.length, 0)
}
