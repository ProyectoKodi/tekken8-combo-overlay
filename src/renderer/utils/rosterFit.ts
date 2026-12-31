// Calcula columnas y tamaño de celda del roster para que quepa en un área de ancho×alto fijos.
const MIN_TILE = 24 // shortcut: por debajo de este tamaño el retrato se recorta, subir si las celdas se ven ilegibles
const MAX_TILE = 110

/** Busca el mayor tamaño de celda (cuadrada) con el que `count` celdas caben en `width`×`height`. */
export function fitRosterGrid(width: number, height: number, count: number, gap: number): { cols: number; size: number } {
  for (let size = MAX_TILE; size >= MIN_TILE; size--) {
    const cols = Math.max(1, Math.floor((width + gap) / (size + gap)))
    const rows = Math.ceil(count / cols)
    if (rows * size + (rows - 1) * gap <= height) return { cols, size }
  }
  const cols = Math.max(1, Math.floor((width + gap) / (MIN_TILE + gap)))
  return { cols, size: MIN_TILE }
}
