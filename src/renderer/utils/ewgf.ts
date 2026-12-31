/** Código del jugador en ewgf.gg (`https://ewgf.gg/player/<código>`). Vacío si el enlace no es de ewgf. */
export function ewgfPlayerCode(profileUrl: string | undefined): string {
  const match = /^https:\/\/(?:www\.)?ewgf\.gg\/player\/([A-Za-z0-9_-]+)\/?$/i.exec((profileUrl ?? '').trim())
  return match ? match[1] : ''
}

/** Cuenta las partidas de la respuesta de ewgf. El formato exacto no está verificado: acepta una lista o `{ data: [...] }`. */
export function countBattles(payload: unknown): number | null {
  if (Array.isArray(payload)) return payload.length
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const data = (payload as { data: unknown }).data
    if (Array.isArray(data)) return data.length
  }
  return null
}

/** Clave de traducción para un código de error EWGF_* devuelto por el comando Rust. */
export function ewgfErrorKey(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error)
  switch (code) {
    case 'EWGF_KEY_INVALID':
      return 'stats.ewgf_error_key'
    case 'EWGF_RATE_LIMIT':
      return 'stats.ewgf_error_rate'
    case 'EWGF_NOT_FOUND':
      return 'stats.ewgf_error_not_found'
    case 'EWGF_ID_INVALID':
      return 'stats.ewgf_error_id'
    case 'EWGF_PRO_REQUIRED':
      return 'stats.ewgf_error_pro'
    default:
      return 'stats.ewgf_error_generic'
  }
}

/** Campos sencillos (texto, número, booleano) del perfil de ewgf, para mostrarlos tal cual. */
export function profileFields(payload: unknown): Array<[string, string]> {
  const source = payload && typeof payload === 'object' && 'data' in payload ? (payload as { data: unknown }).data : payload
  if (!source || typeof source !== 'object' || Array.isArray(source)) return []
  return Object.entries(source as Record<string, unknown>)
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [k, String(v)])
}

export interface WL { wins: number; losses: number }

/** Partida reciente desde el lado del jugador. */
export interface RecentBattle {
  at: string
  won: boolean
  type: 'ranked' | 'quick' | 'other'
  myChar: string
  oppChar: string
  opponent: string
  oppDan: string
  /** Rondas del jugador y del rival. */
  myRounds: number
  oppRounds: number
  stage: string
}

/** Rival agrupado por su código de Tekken. */
export interface Rival extends WL {
  id: string
  name: string
  dan: string
  lastChar: string
  lastAt: string
}

export interface BattleSummary {
  total: WL
  byType: { ranked: WL; quick: WL }
  byChar: Array<WL & { char: string }>
  activeDays: number
  /** Datos del jugador tomados de su partida más reciente (nombre, rango, poder). */
  latest: { name: string; dan: string; power: number } | null
  /** Últimas partidas, la más reciente primero (máximo 10). */
  recent: RecentBattle[]
  /** Rivales ordenados por partidas jugadas. */
  rivals: Rival[]
}

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v))
const num = (v: unknown) => Number(v) || 0

/** Resume las partidas del jugador (`code` = código del enlace de ewgf). Devuelve null si el formato no es una lista. */
export function summarizeBattles(payload: unknown, code: string): BattleSummary | null {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : null
  if (!list) return null

  const summary: BattleSummary = {
    total: { wins: 0, losses: 0 },
    byType: { ranked: { wins: 0, losses: 0 }, quick: { wins: 0, losses: 0 } },
    byChar: [],
    activeDays: 0,
    latest: null,
    recent: [],
    rivals: [],
  }
  const days = new Set<string>()
  const chars = new Map<string, WL>()
  const rivals = new Map<string, Rival>()
  const entries: RecentBattle[] = []
  let latestAt = ''

  for (const raw of list as Array<Record<string, unknown>>) {
    const side = raw.p1_tekken_id === code ? 1 : raw.p2_tekken_id === code ? 2 : 0
    if (!side) continue
    const won = raw.winner === side
    const bucket = (w: WL) => (won ? w.wins++ : w.losses++)
    bucket(summary.total)
    if (raw.battle_type === 'RANKED_BATTLE') bucket(summary.byType.ranked)
    if (raw.battle_type === 'QUICK_BATTLE') bucket(summary.byType.quick)
    const my = side === 1 ? 'p1' : 'p2'
    const opp = side === 1 ? 'p2' : 'p1'
    const myChar = str(raw[`${my}_char`])
    const c = chars.get(myChar) ?? { wins: 0, losses: 0 }
    bucket(c)
    chars.set(myChar, c)
    const at = str(raw.battle_at)
    days.add(at.slice(0, 10))
    if (at > latestAt) {
      latestAt = at
      summary.latest = {
        name: str(raw[`${my}_name`]),
        dan: str(raw[`${my}_dan_rank`]),
        power: num(raw[`${my}_tekken_power`]),
      }
    }

    const type = raw.battle_type === 'RANKED_BATTLE' ? 'ranked' : raw.battle_type === 'QUICK_BATTLE' ? 'quick' : 'other'
    const battle: RecentBattle = {
      at,
      won,
      type,
      myChar,
      oppChar: str(raw[`${opp}_char`]),
      opponent: str(raw[`${opp}_name`]),
      oppDan: str(raw[`${opp}_dan_rank`]),
      myRounds: num(raw[`${my}_rounds_won`]),
      oppRounds: num(raw[`${opp}_rounds_won`]),
      stage: str(raw.stage),
    }
    entries.push(battle)

    const rivalId = str(raw[`${opp}_tekken_id`])
    if (rivalId) {
      const r = rivals.get(rivalId) ?? { id: rivalId, name: battle.opponent, dan: '', lastChar: '', lastAt: '', wins: 0, losses: 0 }
      bucket(r)
      if (at >= r.lastAt) {
        r.lastAt = at
        r.lastChar = battle.oppChar
        r.name = battle.opponent
        r.dan = battle.oppDan
      }
      rivals.set(rivalId, r)
    }
  }

  summary.byChar = [...chars.entries()]
    .map(([char, w]) => ({ char, ...w }))
    .sort((a, b) => b.wins + b.losses - (a.wins + a.losses))
  summary.activeDays = days.size
  summary.recent = entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 10)
  summary.rivals = [...rivals.values()].sort((a, b) => b.wins + b.losses - (a.wins + a.losses))
  return summary
}

export interface WrappedStats {
  main: string
  games: number
  winRate: number
  /** Porcentaje de partidas jugadas con el personaje principal. */
  mainShare: number
  also: Array<{ char: string; games: number }>
}

/** Resumen de Wrapped a partir del resumen de partidas. Null si no hay partidas. */
export function wrappedStats(summary: BattleSummary): WrappedStats | null {
  const games = summary.total.wins + summary.total.losses
  const first = summary.byChar[0]
  if (!games || !first) return null
  const pct = (w: number, l: number) => (w + l > 0 ? Math.round((w / (w + l)) * 100) : 0)
  return {
    main: first.char,
    games,
    winRate: pct(summary.total.wins, summary.total.losses),
    mainShare: Math.round(((first.wins + first.losses) / games) * 100),
    also: summary.byChar.slice(1, 6).map((c) => ({ char: c.char, games: c.wins + c.losses })),
  }
}
