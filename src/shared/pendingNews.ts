/**
 * Contrato de novedades pendientes de combos (M1-A).
 *
 * `getPendingNews` (comando Tauri `get_pending_news`) devuelve el mapa
 * `pendingNews` por personaje y, en la misma llamada, marca los conteos como
 * consumidos en disco. Un valor `0` significa "ya avisado": no debe volver a
 * mostrarse en el siguiente arranque. Solo los conteos `> 0` generan aviso.
 *
 * Estas funciones puras centralizan esa regla para que el renderer no la
 * reinterprete y para poder probarla sin backend.
 */

export interface PendingNewsEntry {
  character: string
  count: number
}

/** Entradas con novedades reales (conteo positivo y finito); ignora ceros y basura. */
export function pendingNewsEntries(
  news: Record<string, number> | null | undefined,
): PendingNewsEntry[] {
  if (!news || typeof news !== 'object') return []
  const entries: PendingNewsEntry[] = []
  for (const [character, count] of Object.entries(news)) {
    if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
      entries.push({ character, count })
    }
  }
  return entries
}

/** Total de combos nuevos pendientes sumando los conteos ya filtrados. */
export function pendingNewsTotal(entries: readonly PendingNewsEntry[]): number {
  return entries.reduce((total, entry) => total + entry.count, 0)
}

/** Nombres breves para el aviso: hasta `limit`, el resto se resume como `+N`. */
export function pendingNewsNames(entries: readonly PendingNewsEntry[], limit = 3): string {
  const names = entries.slice(0, limit).map((entry) => entry.character).join(', ')
  const rest = entries.length - limit
  return rest > 0 ? `${names} +${rest}` : names
}
