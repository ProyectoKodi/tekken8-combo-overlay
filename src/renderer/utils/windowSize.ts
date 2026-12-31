/** Tamaño lógico de la ventana principal, en píxeles CSS. */
export interface WindowSize {
  width: number
  height: number
}

/** Tamaños por defecto: completo y compacto (el compacto coincide con el de Rust). */
export const DEFAULT_WINDOW_SIZES: { full: WindowSize; compact: WindowSize } = {
  full: { width: 1500, height: 860 },
  compact: { width: 670, height: 700 },
}

/** Mismos límites que `set_main_window_size` en Rust. */
const MIN_WIDTH = 400
const MAX_WIDTH = 3840
const MIN_HEIGHT = 300
const MAX_HEIGHT = 2160

export const WINDOW_SIZES_KEY = 't8_window_sizes'

function isWindowSize(value: unknown): value is WindowSize {
  if (!value || typeof value !== 'object') return false
  const { width, height } = value as Record<string, unknown>
  return typeof width === 'number' && typeof height === 'number'
    && Number.isFinite(width) && Number.isFinite(height)
    && width >= MIN_WIDTH && width <= MAX_WIDTH
    && height >= MIN_HEIGHT && height <= MAX_HEIGHT
}

/** Lee los tamaños guardados (texto JSON). Lo no válido vuelve al valor por defecto de cada modo. */
export function parseWindowSizes(raw: unknown): { full: WindowSize; compact: WindowSize } {
  let data: unknown = raw
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw) } catch { data = null }
  }
  const source = (data && typeof data === 'object') ? data as Record<string, unknown> : {}
  return {
    full: isWindowSize(source.full) ? source.full : DEFAULT_WINDOW_SIZES.full,
    compact: isWindowSize(source.compact) ? source.compact : DEFAULT_WINDOW_SIZES.compact,
  }
}
