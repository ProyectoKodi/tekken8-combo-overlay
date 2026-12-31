/**
 * F4.25 — Progreso de entrenamiento del Punishment Trainer.
 *
 * Es dato DEL USUARIO, nunca oficial: se guarda en una clave propia y
 * versionada del almacenamiento del renderer, separada de:
 * - los datos técnicos originales (framedata/types.ts: MoveRecord),
 * - los favoritos técnicos (`t8_frame_favorites`),
 * - los favoritos de combos y combos aprendidos (almacenamiento Rust).
 *
 * No se modifica `user-prefs.json` ni ningún contrato Rust.
 */

export const PROGRESS_KEY = 't8_punishment_progress_v1'
export const PROGRESS_VERSION = 1

export interface TrainingEntry {
  attempts: number
  hits: number
  /** Epoch ms del último intento. */
  lastAt: number
}

export interface TrainingProgress {
  version: number
  entries: Record<string, TrainingEntry>
}

export const emptyProgress = (): TrainingProgress => ({ version: PROGRESS_VERSION, entries: {} })

/** Clave estable por ejercicio: movimiento rival + respuesta (opcional). */
export function progressKey(rivalMoveId: string, responseMoveId?: string): string {
  return responseMoveId ? `${rivalMoveId}::${responseMoveId}` : rivalMoveId
}

/**
 * Interpreta el contenido guardado de forma tolerante: JSON corrupto, versión
 * desconocida, entradas con tipos incorrectos o valores negativos se descartan
 * en lugar de romper la vista o contaminar el progreso.
 */
export function parseProgress(raw: string | null): TrainingProgress {
  if (!raw) return emptyProgress()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyProgress()
  }
  if (typeof parsed !== 'object' || parsed === null) return emptyProgress()
  const data = parsed as { version?: unknown; entries?: unknown }
  if (data.version !== PROGRESS_VERSION) return emptyProgress()
  const entries: Record<string, TrainingEntry> = {}
  if (typeof data.entries === 'object' && data.entries !== null) {
    for (const [key, value] of Object.entries(data.entries as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue
      const entry = value as Partial<TrainingEntry>
      const attempts = entry.attempts
      const hits = entry.hits
      if (
        typeof attempts !== 'number' || !Number.isInteger(attempts) || attempts < 0 ||
        typeof hits !== 'number' || !Number.isInteger(hits) || hits < 0 || hits > attempts
      ) {
        continue
      }
      entries[key] = { attempts, hits, lastAt: typeof entry.lastAt === 'number' ? entry.lastAt : 0 }
    }
  }
  return { version: PROGRESS_VERSION, entries }
}

/** Registra un intento (acierto o fallo) y devuelve un progreso nuevo. */
export function recordAttempt(
  progress: TrainingProgress,
  key: string,
  success: boolean,
  now: number = Date.now(),
): TrainingProgress {
  const previous = progress.entries[key] ?? { attempts: 0, hits: 0, lastAt: 0 }
  return {
    version: PROGRESS_VERSION,
    entries: {
      ...progress.entries,
      [key]: {
        attempts: previous.attempts + 1,
        hits: previous.hits + (success ? 1 : 0),
        lastAt: now,
      },
    },
  }
}

/** Porcentaje de acierto (0 si no hay intentos). */
export function hitRate(entry: TrainingEntry | undefined): number {
  if (!entry || entry.attempts <= 0) return 0
  return Math.round((entry.hits / entry.attempts) * 100)
}

/** Totales del progreso (para el resumen por personaje). */
export function totals(progress: TrainingProgress, prefix?: string): { attempts: number; hits: number } {
  let attempts = 0
  let hits = 0
  for (const [key, entry] of Object.entries(progress.entries)) {
    if (prefix && !key.startsWith(prefix)) continue
    attempts += entry.attempts
    hits += entry.hits
  }
  return { attempts, hits }
}
