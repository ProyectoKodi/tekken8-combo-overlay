/**
 * F9.5 — Fuente del vídeo del combo (lógica pura).
 *
 * Solo se reproducen enlaces de YouTube (watch, youtu.be, shorts, embed).
 * Cualquier otro enlace se marca como no compatible en lugar de cargarlo en un
 * iframe, porque la mayoría de sitios bloquean el embed y el usuario vería
 * una página en blanco o de error sin explicación.
 */

export type VideoSourceIssue = 'not_youtube' | 'no_id' | 'invalid'

export type VideoSource =
  | { kind: 'youtube'; embedUrl: string }
  | { kind: 'unsupported'; reason: VideoSourceIssue }

/** Los identificadores de YouTube tienen 11 caracteres. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

export function videoSourceFor(url: string | null | undefined): VideoSource | null {
  if (!url) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { kind: 'unsupported', reason: 'invalid' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { kind: 'unsupported', reason: 'invalid' }
  }

  const host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, '')
  const segments = parsed.pathname.split('/').filter(Boolean)
  let id = ''
  if (host === 'youtu.be') {
    id = segments[0] ?? ''
  } else if (host === 'youtube.com') {
    const kind = segments[0]
    id = kind === 'shorts' || kind === 'embed' ? (segments[1] ?? '') : (parsed.searchParams.get('v') ?? '')
  } else {
    return { kind: 'unsupported', reason: 'not_youtube' }
  }

  if (!YOUTUBE_ID.test(id)) return { kind: 'unsupported', reason: 'no_id' }
  return {
    kind: 'youtube',
    embedUrl: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&playsinline=1&iv_load_policy=3`,
  }
}
