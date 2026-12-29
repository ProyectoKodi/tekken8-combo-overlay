import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import Icon from './ui/Icon'

/**
 * F4.28 — Controles rápidos del HUD.
 *
 * Acciones sobre el primer combo de la lista filtrada: practicar o abrir su
 * vídeo (si tiene fuente). No duplica vistas ni mantiene estado propio.
 */
export default function QuickControls() {
  const combos = useOverlayStore((s) => s.combos)
  const loading = useOverlayStore((s) => s.loading)
  const t = useOverlayStore((s) => s.t)

  const firstCombo = () => useOverlayStore.getState().filteredCombos()[0]

  const openPractice = () => {
    const combo = firstCombo()
    if (!combo) { pushToast(t('hud.quick_empty'), 'info', 3000); return }
    useOverlayStore.getState().addRecentCombo(combo)
    window.electronAPI.openPractice(combo)
  }

  const openVideo = () => {
    const combo = firstCombo()
    if (!combo?.source) { pushToast(t('hud.quick_no_video'), 'info', 3000); return }
    window.electronAPI.openVideo(combo.source)
  }

  const disabled = loading || combos.length === 0
  const base = 'flex cursor-pointer items-center gap-1 rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors duration-120 disabled:cursor-not-allowed disabled:opacity-35'

  return (
    <div className="flex items-center gap-1">
      <span className="mr-0.5 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/50">{t('hud.quick')}</span>
      <button onClick={openPractice} disabled={disabled} className={`${base} border-t8-red/40 bg-t8-red/10 text-t8-red hover:bg-t8-red/20`} title={t('hud.quick_practice')}>
        <Icon name="play" size={9} /> {t('hud.quick_practice')}
      </button>
      <button onClick={openVideo} disabled={disabled} className={`${base} border-t8-border-hi bg-t8-elevated text-t8-text hover:bg-t8-border-hi`} title={t('hud.quick_video')}>
        <Icon name="video" size={9} /> {t('hud.quick_video')}
      </button>
    </div>
  )
}
