/**
 * Repaso espaciado de combos aprendidos. Cada repaso correcto alarga el
 * intervalo; un combo sin repasar aparece como pendiente cuando vence.
 */
export const REVIEW_KEY = 't8_review_v1'
const DAY_MS = 24 * 60 * 60 * 1000
/** Días hasta el siguiente repaso según el nivel alcanzado. */
export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30, 60]

export interface ReviewEntry { level: number; due: number }
export type ReviewState = Record<string, ReviewEntry>

export function parseReviewState(raw: string | null): ReviewState {
  if (!raw) return {}
  try {
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object') return {}
    const out: ReviewState = {}
    for (const [id, value] of Object.entries(data as Record<string, unknown>)) {
      const entry = value as Partial<ReviewEntry>
      if (typeof entry?.level === 'number' && typeof entry?.due === 'number'
        && Number.isInteger(entry.level) && entry.level >= 0 && entry.level < REVIEW_INTERVALS_DAYS.length) {
        out[id] = { level: entry.level, due: entry.due }
      }
    }
    return out
  } catch {
    return {}
  }
}

/** Programa el primer repaso de un combo recién aprendido (no toca los existentes). */
export function scheduleLearned(state: ReviewState, id: string, now: number): ReviewState {
  if (state[id]) return state
  return { ...state, [id]: { level: 0, due: now + REVIEW_INTERVALS_DAYS[0] * DAY_MS } }
}

/** Marca un repaso hecho: sube de nivel y fija el siguiente vencimiento. */
export function markReviewed(state: ReviewState, id: string, now: number): ReviewState {
  const current = state[id] ?? { level: -1, due: now }
  const level = Math.min(current.level + 1, REVIEW_INTERVALS_DAYS.length - 1)
  return { ...state, [id]: { level, due: now + REVIEW_INTERVALS_DAYS[level] * DAY_MS } }
}

export function removeReview(state: ReviewState, id: string): ReviewState {
  if (!state[id]) return state
  const next = { ...state }
  delete next[id]
  return next
}

export function dueIds(state: ReviewState, now: number): string[] {
  return Object.keys(state).filter((id) => state[id].due <= now)
}

/** Clave de orden: próximo vencimiento; los no programados van al final. */
export function reviewSortKey(state: ReviewState, id: string): number {
  return state[id]?.due ?? Number.MAX_SAFE_INTEGER
}
