import { useEffect, useMemo, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { winRateOf, type RankData } from '../types/rank'
import { countBattles, ewgfErrorKey, ewgfPlayerCode } from '../utils/ewgf'
import Button from './ui/Button'
import { readRankHistory, type RankSnapshot } from '../utils/rankHistory'

type Progress = Record<string, { learned: number; total: number }>

/** Estadísticas del jugador a partir de datos locales (W/L, combos aprendidos) + enlace de perfil pegado por el usuario. */
export default function PlayerStats({ profile }: { profile: RankData }) {
  const t = useOverlayStore((s) => s.t)
  const [progress, setProgress] = useState<Progress>({})

  useEffect(() => {
    window.electronAPI.getMasteryProgress().then(setProgress).catch(() => setProgress({}))
  }, [])

  const { learned, total, top } = useMemo(() => {
    const entries = Object.entries(progress)
    const learnedSum = entries.reduce((sum, [, e]) => sum + e.learned, 0)
    const totalSum = entries.reduce((sum, [, e]) => sum + e.total, 0)
    const ranking = entries
      .filter(([, e]) => e.total > 0)
      .map(([name, e]) => ({ name, pct: Math.round((e.learned / e.total) * 100), learned: e.learned, total: e.total }))
      .sort((a, b) => b.pct - a.pct || b.learned - a.learned)
      .slice(0, 3)
    return { learned: learnedSum, total: totalSum, top: ranking }
  }, [progress])

  // Solo https: el enlace lo pega el usuario y no se abre nada más
  const safeUrl = profile.profileUrl && /^https:\/\//i.test(profile.profileUrl) ? profile.profileUrl : ''
  const matches = (profile.wins ?? 0) + (profile.losses ?? 0)
  const history = useMemo(() => readRankHistory(), [profile.rank, profile.points])

  // Partidas recientes de ewgf: solo si el usuario pegó su propia clave
  const [battles, setBattles] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; count?: number | null; errorKey?: string }>({ status: 'idle' })
  const ewgfCode = ewgfPlayerCode(profile.profileUrl)
  const canLoadBattles = Boolean(profile.ewgfApiKey && ewgfCode)
  const loadBattles = async () => {
    setBattles({ status: 'loading' })
    try {
      const data = await window.electronAPI.fetchEwgfBattles(ewgfCode, profile.ewgfApiKey ?? '')
      setBattles({ status: 'done', count: countBattles(data) })
    } catch (error) {
      setBattles({ status: 'error', errorKey: ewgfErrorKey(error) })
    }
  }

  return (
    <div className="no-drag mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-t8 border border-t8-border bg-t8-carbon/60 px-3 py-1.5 font-hud text-[10px] text-t8-text-2">
      <span>
        <span className="uppercase tracking-wider text-t8-text-2/60">{t('stats.matches')}</span>{' '}
        <span className="font-mono text-t8-success">{profile.wins ?? 0}W</span>{' '}
        <span className="font-mono text-t8-error">{profile.losses ?? 0}L</span>{' '}
        <span className="font-mono text-t8-text">{matches > 0 ? `${winRateOf(profile)}%` : '—'}</span>
      </span>
      <span>
        <span className="uppercase tracking-wider text-t8-text-2/60">{t('stats.combos_learned')}</span>{' '}
        <span className="font-mono text-t8-text">{learned}/{total}</span>
      </span>
      {top.length > 0 && (
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <span className="uppercase tracking-wider text-t8-text-2/60">{t('stats.top_characters')}</span>
          {top.map((c) => (
            <span key={c.name} className="font-mono text-t8-text">{c.name} {c.pct}%</span>
          ))}
        </span>
      )}
      {canLoadBattles && (
        <span className="flex items-center gap-1.5">
          <Button size="xs" onClick={loadBattles}>
            {t('stats.load_battles')}
          </Button>
          {battles.status === 'loading' && <span className="text-t8-text-2/60">{t('stats.loading')}</span>}
          {battles.status === 'done' && (
            <span>
              <span className="uppercase tracking-wider text-t8-text-2/60">{t('stats.recent_battles')}</span>{' '}
              <span className="font-mono text-t8-text">{battles.count ?? '—'}</span>
            </span>
          )}
          {battles.status === 'error' && battles.errorKey && (
            <span className="text-t8-error">{t(battles.errorKey)}</span>
          )}
        </span>
      )}
      {history.length >= 2 && <RankSparkline history={history} label={t('stats.rank_history')} />}
      {safeUrl && (
        <Button size="xs" className="ml-auto" onClick={() => window.electronAPI.openExternal(safeUrl)}>
          {t('stats.open_profile')}
        </Button>
      )}
    </div>
  )
}

/** Gráfica mínima de los puntos guardados en cada cambio de rango. */
function RankSparkline({ history, label }: { history: RankSnapshot[]; label: string }) {
  const values = history.map((h) => h.points)
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${100 - ((v - min) / span) * 100}`).join(' ')
  const last = history[history.length - 1]
  return (
    <span className="flex items-center gap-1.5">
      <span className="uppercase tracking-wider text-t8-text-2/60">{label}</span>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-5 w-24 text-t8-red" aria-hidden="true">
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="font-mono text-t8-text">{last.rank} {last.points}</span>
    </span>
  )
}
