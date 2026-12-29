import React, { useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import type { RankData } from '../types/rank'
import { DEFAULT_PROFILE } from '../types/rank'
import { TEKKEN_RANKS } from '../utils/bannerLookup'
import PlayerBanner from './PlayerBanner'
import ProfileEditor from './ProfileEditor'
import Icon from './ui/Icon'
import Button from './ui/Button'
import ProgressBar from './ui/ProgressBar'

const RANGOS = TEKKEN_RANKS

const RankTracker: React.FC = () => {
  const rankData = useOverlayStore((s) => s.rankData)
  const setRankData = useOverlayStore((s) => s.setRankData)
  const t = useOverlayStore((s) => s.t)
  const [showRankDetails, setShowRankDetails] = useState(false)
  // F4.19-B: editor del Perfil del jugador (componente independiente).
  const [showProfile, setShowProfile] = useState(false)
  // Copia local para edición: no se persiste hasta pulsar Guardar
  const [editData, setEditData] = useState<Partial<RankData> | null>(null)

  const openEditor = () => {
    setEditData(rankData ? { ...rankData } : { ...DEFAULT_PROFILE })
    setShowRankDetails(true)
  }

  const cancelEdit = () => {
    setEditData(null)
    setShowRankDetails(false)
  }

  const wins = Number(rankData?.wins ?? 0)
  const losses = Number(rankData?.losses ?? 0)
  const total = wins + losses
  const winRate = total > 0 ? Math.round((wins / total) * 100) : 0

  const updateEditData = (partial: Partial<RankData>) => {
    setEditData((prev) => ({ ...(prev ?? rankData ?? DEFAULT_PROFILE), ...partial }))
  }

  const saveEdit = () => {
    const data = editData ?? rankData
    if (!data) { setShowRankDetails(false); return }
    const wins = Number(data.wins ?? 0)
    const losses = Number(data.losses ?? 0)
    if (!Number.isFinite(wins) || !Number.isFinite(losses) || wins < 0 || losses < 0) {
      pushToast(t('toasts.invalid_rank_data'), 'error', 5000)
      return
    }
    setRankData({ ...data, wins, losses } as RankData)
    setEditData(null)
    setShowRankDetails(false)
  }

  const formData = editData ?? rankData
  const fieldStyle = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-hud text-xs text-t8-text outline-none transition-colors focus:border-t8-red'

  // F4.20-E: el banner del perfil vuelve a la ventana principal. Se alimenta del
  // mismo `rankData` del store que guarda el editor, así que al guardar se
  // actualiza al instante y, tras reiniciar, `initPrefs` lo recupera.
  const profile: RankData = { ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) }

  return (
    <div className="no-drag relative flex w-full flex-col gap-1.5 rounded-t8-lg border border-t8-border bg-t8-graphite/80 p-2 font-hud text-t8-text shadow-t8-card">
      <PlayerBanner profile={profile} onEdit={() => setShowProfile(true)} />

      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex items-center gap-2 font-mono text-[10px]">
            <span className="text-t8-success">{wins}W</span>
            <span className="text-t8-text-2/40">/</span>
            <span className="text-t8-error">{losses}L</span>
            <span className="text-t8-text-2">{winRate}%</span>
          </span>
          <ProgressBar value={winRate} max={100} tone="info" className="max-w-[120px] flex-1" />
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <Button size="xs" onClick={openEditor}>
            <Icon name="settings" size={10} /> {t('ui.configure')}
          </Button>
          {/* F4.19-B: entrada al editor del Perfil del jugador */}
          <Button size="xs" variant="primary" onClick={() => setShowProfile(true)}>
            <Icon name="eye" size={10} /> {t('ui.profile_button')}
          </Button>
        </div>
      </div>

      {showRankDetails && formData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-t8-lg border border-t8-border-hi bg-t8-graphite p-5 text-t8-text shadow-t8-panel">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-hud text-xs font-bold uppercase tracking-widest text-t8-red">
                <Icon name="trophy" size={12} /> Rank Tracker
              </h3>
              <button onClick={cancelEdit} className="cursor-pointer rounded p-0.5 text-t8-text-2 hover:bg-white/10 hover:text-t8-text" aria-label={t('tips.close_window')}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <div className="mb-4 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-hud text-[9px] uppercase tracking-widest text-t8-text-2/70">{t('profile.section_rank')}</label>
                <select className={fieldStyle} value={formData.rank || 'Beginner'} onChange={(e) => updateEditData({ rank: e.target.value })}>
                  <option value="Beginner">{t('ui.rank_beginner')}</option>
                  {RANGOS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-hud text-[9px] uppercase tracking-widest text-t8-text-2/70">{t('ui.wins')}</label>
                <input type="number" min={0} value={formData.wins ?? 0} onChange={(e) => updateEditData({ wins: Math.max(0, Number(e.target.value) || 0) })} className={fieldStyle} />
              </div>
              <div>
                <label className="mb-1 block font-hud text-[9px] uppercase tracking-widest text-t8-text-2/70">{t('ui.losses')}</label>
                <input type="number" min={0} value={formData.losses ?? 0} onChange={(e) => updateEditData({ losses: Math.max(0, Number(e.target.value) || 0) })} className={fieldStyle} />
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" size="md" onClick={cancelEdit} className="flex-1">{t('profile.cancel')}</Button>
              <Button variant="primary" size="md" onClick={saveEdit} className="flex-1">{t('profile.save')}</Button>
            </div>
          </div>
        </div>
      )}

      <ProfileEditor open={showProfile} onClose={() => setShowProfile(false)} />
    </div>
  )
}
export default RankTracker
