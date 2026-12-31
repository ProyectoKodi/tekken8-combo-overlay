/**
 * F4.24 — Esquema técnico reutilizable de la plataforma de entrenamiento.
 *
 * Separa deliberadamente:
 * - Datos ORIGINALES (MoveRecord): tal cual vienen de una fuente citada.
 * - Datos CALCULADOS (derived.ts): solo con fórmula válida y documentada.
 * - Datos de USUARIO (UserMoveData): favoritos, notas y progreso, aparte de
 *   los originales para que una actualización de datos no los pise.
 *
 * Lo usan Frame Data Explorer (F4.24) y los futuros Punishment Trainer,
 * Throw Break Trainer y Matchup Database (F4.25+).
 */

/** Procedencia de un conjunto de datos. Se muestra en la interfaz. */
export interface DataSourceRef {
  id: string
  name: string
  url?: string
  /** Licencia/atribución exigida por la fuente. */
  license: string
  /** Enlace a la licencia cuando la fuente lo declara. */
  licenseUrl?: string
  /** Versión del juego a la que corresponden los datos. */
  gameVersion: string
  /** Fecha de obtención (ISO 8601), si se conoce. */
  retrievedAt?: string
}

/** Estado de verificación de un movimiento en el catálogo. */
export type CatalogVerificationStatus = 'Verificado' | 'Fuente comunitaria' | 'Pendiente' | 'Personal'

export type HitLevel = 'high' | 'mid' | 'low' | 'special' | 'throw'

/** Un movimiento técnico tal y como lo publica su fuente. */
export interface MoveRecord {
  /** Id estable: personaje + comando + nombre normalizado. */
  id: string
  character: string
  name?: string
  command: string
  /** Frames de inicio. */
  startup?: number
  /** Notación original de startup (rangos, multi-golpe) si no es un entero. */
  startupText?: string
  /** Ventaja (+) o desventaja (−) al bloquear. */
  onBlock?: number
  /** Notación original de onBlock si no es un entero. */
  onBlockText?: string
  /** Ventaja (+) o desventaja (−) al impactar. */
  onHit?: number
  /** Notación original de onHit si no es un entero. */
  onHitText?: string
  /** Recuperación, solo si la fuente la da. */
  recovery?: number
  /** Notación original de recuperación (p. ej. FC). */
  recoveryText?: string
  damage?: number
  /** Notación original del daño (multi-golpe, rangos, etc.). */
  damageText?: string
  hitLevel?: HitLevel
  /** Notación original del nivel de golpe (m,h,m, L, etc.). */
  hitLevelText?: string
  /** Notación original de la fuente, sin normalizar. */
  originalNotation?: string
  /** Estado de verificación declarado por la fuente/catálogo. */
  verificationStatus?: CatalogVerificationStatus
  /** Homing, Counter Hit, Launcher… tal cual los declara la fuente. */
  properties: string[]
  /** Referencia a DataSourceRef.id. */
  sourceId: string
}

/** Categoría de la tabla de castigos de la fuente. */
export type PunisherCategory = 'standing' | 'crouching' | 'backTurnedOpponent' | 'groundedOpponent'

/**
 * Relación explícita de castigo publicada por la fuente: un movimiento rival
 * con ventaja `enemyDisadvantage` (negativa) es castigado por
 * `punisherMoveId`. No se deduce ni se generaliza a otras ventanas.
 */
export interface PunisherRelation {
  id: string
  category: PunisherCategory
  /** Ventaja del rival tal cual la publica la fuente (siempre negativa). */
  enemyDisadvantage: number
  punisherMoveId: string
  sourceId: string
}

/** Página fuente con su revisión, para trazabilidad. */
export interface SourcePage {
  page: string
  url: string
  revid: number
  timestamp?: string
}

/** Paquete por personaje con su versión y procedencia. */
export interface FrameDataPack {
  character: string
  gameVersion: string
  updatedAt?: string
  sources: DataSourceRef[]
  /** Páginas de origen y revisión concreta, si la fuente las expone. */
  pages?: SourcePage[]
  moves: MoveRecord[]
  /** Relaciones de castigo publicadas explícitamente por la fuente. */
  punisherRelations?: PunisherRelation[]
}

/** Nota personal del usuario sobre un movimiento. */
export interface MoveNote {
  moveId: string
  note: string
  updatedAt: number
}

/** Progreso de entrenamiento (para Punishment/Throw Break Trainer). */
export interface MoveProgress {
  moveId: string
  attempts: number
  lastPracticedAt?: number
}

/** Datos del usuario, separados de los originales. */
export interface UserMoveData {
  favorites: string[]
  notes: Record<string, MoveNote>
  progress: Record<string, MoveProgress>
}
