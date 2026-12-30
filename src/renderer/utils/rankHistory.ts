export interface RankSnapshot {
  date: string
  rank: string
  points: number
}

export const RANK_HISTORY_KEY = 't8_rank_history'
const MAX_SNAPSHOTS = 200

/** Añade un registro si el rango o los puntos cambian; sin cambios devuelve la misma lista. */
export function appendRankSnapshot(list: RankSnapshot[], data: { rank: string; points: string }, date: string): RankSnapshot[] {
  const points = Number(data.points)
  if (!data.rank || !Number.isFinite(points)) return list
  const last = list[list.length - 1]
  if (last && last.rank === data.rank && last.points === points) return list
  return [...list, { date, rank: data.rank, points }].slice(-MAX_SNAPSHOTS)
}

export function readRankHistory(): RankSnapshot[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RANK_HISTORY_KEY) ?? '[]')
    return Array.isArray(raw) ? (raw as RankSnapshot[]) : []
  } catch {
    return []
  }
}

export function writeRankHistory(list: RankSnapshot[]): void {
  localStorage.setItem(RANK_HISTORY_KEY, JSON.stringify(list))
}
