import { useEffect, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { DEFAULT_PROFILE, type RankData } from '../types/rank'
import { countBattles, ewgfErrorKey, ewgfPlayerCode, profileFields, summarizeBattles, wrappedStats, type BattleSummary } from '../utils/ewgf'
import { bannerPortrait, bannerRankArt } from '../utils/bannerAssets'
import { generateWrappedCard } from '../utils/wrappedCard'
import { pushToast } from '../store/toastStore'
import Button from './ui/Button'

type Loadable<T> = { status: 'idle' | 'loading' | 'done' | 'error'; data?: T; errorKey?: string; raw?: unknown }

const pct = (w: number, l: number) => (w + l > 0 ? Math.round((w / (w + l)) * 100) : 0)

/** Retrato de personaje con marco del tema; si no hay imagen, muestra la inicial. */
function Portrait({ char, size = 36 }: { char: string; size?: number }) {
  const src = char ? bannerPortrait(char) : null
  return src ? (
    <img src={src} alt="" draggable={false} style={{ width: size, height: size }} className="flex-shrink-0 rounded-t8 border border-t8-border-hi object-cover object-top" />
  ) : (
    <span style={{ width: size, height: size }} className="flex flex-shrink-0 items-center justify-center rounded-t8 border border-t8-border bg-t8-carbon font-hud text-[11px] text-t8-text-2">
      {char ? char.slice(0, 1) : '?'}
    </span>
  )
}

/** Tarjeta de la vista: cabecera pequeña y contenido. */
function Card({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-t8-lg border border-t8-border bg-t8-graphite/80 p-3 ${className}`}>
      <h4 className="mb-2 flex items-center gap-1.5 font-hud text-[10px] font-bold uppercase tracking-widest text-t8-text-2">
        <span className="inline-block h-2.5 w-[3px] rounded-full bg-t8-red" />
        {title}
      </h4>
      {children}
    </section>
  )
}

/** Barra de porcentaje de victorias. */
function WinBar({ wins, losses }: { wins: number; losses: number }) {
  const p = pct(wins, losses)
  return (
    <div className="h-1 overflow-hidden rounded-full bg-t8-red/70">
      <div className="h-full bg-t8-success" style={{ width: `${p}%` }} />
    </div>
  )
}

/** Resultado V/D con porcentaje, en una tarjeta grande. */
function WinBlock({ label, wl }: { label: string; wl: { wins: number; losses: number } }) {
  return (
    <div className="rounded-t8 border border-t8-border bg-t8-carbon/60 p-2.5">
      <div className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2">{label}</div>
      <div className="mt-1 font-hud text-2xl font-bold text-t8-text">{pct(wl.wins, wl.losses)}%</div>
      <div className="mt-0.5 font-mono text-[10px] text-t8-text-2">{wl.wins}W · {wl.losses}L</div>
      <div className="mt-2"><WinBar wins={wl.wins} losses={wl.losses} /></div>
    </div>
  )
}

/** Estado de la cuenta en ewgf.gg, integrado en la ventana principal. */
export default function EwgfStatusPanel({
  profile,
  onClose,
  onEditProfile,
}: {
  profile: RankData
  onClose: () => void
  onEditProfile: () => void
}) {
  const t = useOverlayStore((s) => s.t)
  const setRankData = useOverlayStore((s) => s.setRankData)
  const code = ewgfPlayerCode(profile.profileUrl)
  const key = (profile.ewgfApiKey ?? '').trim()
  const canQuery = Boolean(key && code)
  const [battles, setBattles] = useState<Loadable<number | null>>({ status: 'idle' })
  const [summary, setSummary] = useState<BattleSummary | null>(null)
  const [synced, setSynced] = useState(false)
  const [details, setDetails] = useState<Loadable<Array<[string, string]>>>({ status: 'idle' })

  const load = async () => {
    if (!canQuery) return
    setBattles({ status: 'loading' })
    setDetails({ status: 'loading' })
    const [b, p] = await Promise.allSettled([
      window.electronAPI.fetchEwgfBattles(code, key),
      window.electronAPI.fetchEwgfProfile(code, key),
    ])
    setBattles(b.status === 'fulfilled'
      ? { status: 'done', data: countBattles(b.value), raw: b.value }
      : { status: 'error', errorKey: ewgfErrorKey(b.reason) })
    if (b.status === 'fulfilled') {
      const sum = summarizeBattles(b.value, code)
      setSummary(sum)
      // Banner: solo el nombre de la partida más reciente. El rango no se sincroniza:
      // la API gratuita devuelve el rango de cuando se jugó la partida, no el actual.
      const current = { ...DEFAULT_PROFILE, ...((useOverlayStore.getState().rankData as Partial<RankData>) ?? {}) }
      const name = sum?.latest?.name || current.playerName
      if (sum?.latest && name !== current.playerName) {
        setRankData({ ...current, playerName: name })
        setSynced(true)
      }
    }
    setDetails(p.status === 'fulfilled'
      ? { status: 'done', data: profileFields(p.value) }
      : { status: 'error', errorKey: ewgfErrorKey(p.reason) })
  }

  useEffect(() => {
    void load()
    // Consulta única al abrir; el botón «Actualizar» la repite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Copia el JSON completo (sin el recorte visual) al portapapeles.
  const [copied, setCopied] = useState(false)
  const copyRaw = async () => {
    await navigator.clipboard.writeText(JSON.stringify(battles.raw, null, 2))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const regStatus = !key
    ? { text: t('stats.status_no_key'), tone: 'text-t8-text-2' }
    : battles.status === 'done'
      ? { text: t('stats.status_registered'), tone: 'text-t8-success' }
      : battles.status === 'error' && battles.errorKey
        ? { text: t(battles.errorKey), tone: 'text-t8-error' }
        : { text: t('stats.status_refreshing'), tone: 'text-t8-text-2' }

  // Tarjeta resumen en PNG a partir de las partidas ya cargadas (no hace consultas nuevas).
  const exportWrapped = async () => {
    const stats = summary ? wrappedStats(summary) : null
    if (!stats) return
    try {
      const blob = await generateWrappedCard(stats, summary?.latest?.name || profile.playerName, code, {
        title: t('stats.wrapped_title'),
        main: t('stats.wrapped_main'),
        games: t('stats.summary_games'),
        winRate: t('stats.wrapped_win_rate'),
        ofGames: t('stats.wrapped_of_games'),
        also: t('stats.wrapped_also'),
        brand: t('stats.wrapped_brand'),
      })
      if (!blob) throw new Error('canvas')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `ewgf-resumen-${Date.now()}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
      pushToast(t('stats.wrapped_saved'), 'ok')
    } catch {
      pushToast(t('toasts.export_error'), 'error')
    }
  }

  const mainChar = summary?.byChar[0]?.char ?? ''
  const rankArt = summary?.latest?.dan ? bannerRankArt(summary.latest.dan) : null

  return (
    <div className="flex min-h-0 flex-1 flex-col font-hud text-t8-text">
      {/* Cabecera de la vista */}
      <div className="flex items-center justify-between gap-2 border-b border-t8-border bg-t8-carbon/50 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-block h-3.5 w-[3px] rounded-full bg-t8-red" />
          <span className="truncate text-[12px] font-bold uppercase tracking-widest text-t8-red">{t('stats.status_title')}</span>
          <span className={`truncate text-[10px] ${regStatus.tone}`}>{regStatus.text}</span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <Button size="xs" onClick={exportWrapped} disabled={!summary}>{t('stats.wrapped_button')}</Button>
          <Button size="xs" onClick={onEditProfile}>{t('profile.title')}</Button>
          <Button size="xs" onClick={load} disabled={!canQuery || battles.status === 'loading'}>{t('stats.status_refresh')}</Button>
          <button onClick={onClose} className="no-drag cursor-pointer rounded-t8 border border-t8-border px-2 py-0.5 text-[10px] uppercase tracking-wider text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text" aria-label={t('stats.status_close')}>✕</button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {/* Fila 1: identidad y totales */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Card title={t('stats.summary_player')} className="lg:col-span-1">
            <div className="flex items-start gap-3">
              <Portrait char={mainChar} size={64} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-hud text-lg font-bold text-t8-text">{summary?.latest?.name || profile.playerName}</div>
                <div className="truncate font-mono text-[11px] text-t8-text-2">{summary?.latest?.dan || profile.rank}</div>
                <div className="font-mono text-[11px] text-t8-text-2">{summary?.latest?.power ? summary.latest.power.toLocaleString() : ''}</div>
                <div className="mt-1 font-mono text-[10px] text-t8-text-2/70">{code ? `ewgf.gg/player/${code}` : ''}</div>
              </div>
              {rankArt && <img src={rankArt} alt="" draggable={false} className="h-20 w-auto max-w-[40%] flex-shrink-0 object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.8)]" />}
            </div>
            {synced && <p className="pt-2 text-[10px] text-t8-success">{t('stats.summary_banner_synced')}</p>}
          </Card>

          <Card title={t('stats.summary_title')} className="lg:col-span-2">
            {summary ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <WinBlock label={t('stats.summary_total')} wl={summary.total} />
                <WinBlock label={t('stats.summary_ranked')} wl={summary.byType.ranked} />
                <WinBlock label={t('stats.summary_quick')} wl={summary.byType.quick} />
              </div>
            ) : (
              <p className="text-[11px] text-t8-text-2">
                {!key ? t('stats.status_no_key') : battles.status === 'error' && battles.errorKey ? t(battles.errorKey) : t('stats.status_refreshing')}
              </p>
            )}
            {summary && (
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] text-t8-text-2">
                <span>{t('stats.status_recent_battles')}: {battles.status === 'done' ? (battles.data ?? '—') : '—'}</span>
                <span>{t('stats.summary_days')}: {summary.activeDays}</span>
              </div>
            )}
          </Card>
        </div>

        {summary && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {/* Personajes */}
            <Card title={t('stats.summary_chars')}>
              <div className="space-y-1.5">
                {summary.byChar.map((c) => (
                  <div key={c.char} className="flex items-center gap-3 rounded-t8 border border-t8-border/50 bg-t8-carbon/40 p-2">
                    <Portrait char={c.char} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12px] font-semibold text-t8-text">{c.char}</span>
                        <span className={`font-hud text-lg font-bold leading-none ${pct(c.wins, c.losses) >= 50 ? 'text-t8-success' : 'text-t8-error'}`}>{pct(c.wins, c.losses)}%</span>
                      </div>
                      <div className="mt-1.5"><WinBar wins={c.wins} losses={c.losses} /></div>
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-t8-text-2">
                        <span>{c.wins}W · {c.losses}L</span>
                        <span>{c.wins + c.losses} {t('stats.summary_games')}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Rivales */}
            <Card title={t('stats.summary_rivals')}>
              <div className="space-y-1.5">
                {summary.rivals.slice(0, 8).map((r) => (
                  <div key={r.id} className="flex items-center gap-2.5 rounded-t8 border border-t8-border/50 bg-t8-carbon/40 p-1.5">
                    <Portrait char={r.lastChar} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <span className="truncate text-t8-text">{r.name || r.id}</span>
                        <span className="font-mono text-t8-text-2">{r.wins}-{r.losses} · <span className="text-t8-text">{pct(r.wins, r.losses)}%</span></span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-t8-text-2">
                        <span className="truncate">{r.dan}</span>
                        <span className="font-mono">{r.wins + r.losses} {t('stats.summary_games')}</span>
                      </div>
                      <div className="mt-1"><WinBar wins={r.wins} losses={r.losses} /></div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {summary && summary.recent.length > 0 && (
          <Card title={t('stats.summary_recent')}>
            <div className="divide-y divide-t8-border/50">
              {summary.recent.map((b, i) => (
                <div key={i} className="flex items-center gap-3 py-1.5 text-[11px]">
                  <span className={`w-9 text-center font-hud text-[10px] font-bold ${b.won ? 'text-t8-success' : 'text-t8-error'}`}>{b.won ? 'WIN' : 'LOSS'}</span>
                  <div className="flex items-center gap-1">
                    <Portrait char={b.myChar} size={26} />
                    <span className="text-t8-text-2">vs</span>
                    <Portrait char={b.oppChar} size={26} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-t8-text">{b.opponent || '—'} <span className="text-t8-text-2">· {b.oppDan}</span></div>
                    <div className="truncate text-[10px] text-t8-text-2">{b.stage}</div>
                  </div>
                  <span className="font-mono text-t8-text">{b.myRounds}-{b.oppRounds}</span>
                  <span className="w-14 text-right font-hud text-[9px] uppercase tracking-wider text-t8-text-2">{b.type === 'ranked' ? 'Ranked' : b.type === 'quick' ? 'Quick' : ''}</span>
                  <span className="hidden w-24 text-right font-mono text-[10px] text-t8-text-2 sm:inline">{b.at ? new Date(b.at).toLocaleDateString() : ''}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Card title={t('stats.status_profile_data')}>
            {details.status === 'done' && (details.data?.length ?? 0) > 0 &&
              details.data!.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-t8-border/50 py-1 text-[11px] last:border-b-0">
                  <span className="text-t8-text-2">{k}</span>
                  <span className="truncate text-right font-mono">{v}</span>
                </div>
              ))}
            {details.status === 'done' && (details.data?.length ?? 0) === 0 && (
              <p className="text-[11px] text-t8-text-2">{t('stats.status_no_profile_data')}</p>
            )}
            {details.status === 'error' && details.errorKey && (
              <p className={`text-[11px] ${details.errorKey === 'stats.ewgf_error_pro' ? 'text-t8-warning' : 'text-t8-error'}`}>
                {details.errorKey === 'stats.ewgf_error_pro' ? t('stats.status_pro_required') : t(details.errorKey)}
              </p>
            )}
            {details.status === 'loading' && <p className="text-[11px] text-t8-text-2">{t('stats.status_refreshing')}</p>}
          </Card>

          {battles.status === 'done' && (
            <details className="rounded-t8-lg border border-t8-border bg-t8-graphite/80 p-3">
              <summary className="cursor-pointer font-hud text-[10px] font-bold uppercase tracking-widest text-t8-text-2">{t('stats.status_raw')}</summary>
              <div className="mt-2 flex justify-end">
                <Button size="xs" onClick={copyRaw}>{copied ? t('stats.status_copied') : t('stats.status_copy')}</Button>
              </div>
              <pre className="mt-2 max-h-72 cursor-text select-text overflow-auto rounded-t8 border border-t8-border bg-t8-carbon p-2 font-mono text-[9px] text-t8-text-2 whitespace-pre-wrap break-all">
                {JSON.stringify(battles.raw, null, 2)}
              </pre>
            </details>
          )}
        </div>
      </div>
    </div>
  )
}
