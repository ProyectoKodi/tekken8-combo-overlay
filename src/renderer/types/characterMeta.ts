/**
 * Contrato de la ficha del personaje (1P). Los datos de ficha son opcionales:
 * si no hay una fuente verificada, la UI muestra "Pendiente" y no inventa valores.
 */
export interface CharacterMeta {
  name: string
  slug: string
  fightingStyle?: string
  nationality?: string
  heightCm?: number
  weightKg?: number
}

/** Progreso de combos aprendidos sobre el total del caché (lo entrega get_mastery_progress). */
export interface ComboProgress {
  learned: number
  total: number
}
