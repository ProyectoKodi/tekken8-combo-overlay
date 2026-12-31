import { useEffect, useState } from 'react'
import { useOverlayStore, type ThemeColor } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import type { Language } from '../locales'
import HelpModal from './HelpModal'
import t8Logo from '../assets/brand/t8-logo.png'
import Icon from './ui/Icon'
import Tooltip from './ui/Tooltip'

/** Botón de icono de la cabecera: mismo estilo que la barra lateral (fondo rojo suave y marca roja si está activo). */
function IconToggle({ name, active, danger, title, onClick }: { name: Parameters<typeof Icon>[0]['name']; active?: boolean; danger?: boolean; title: string; onClick: () => void }) {
  const look = danger
    ? 'bg-t8-error/10 text-t8-error hover:bg-t8-error/20'
    : active
      ? 'bg-t8-red/10 text-t8-red'
      : 'text-t8-text-2 hover:bg-t8-graphite/20 hover:text-t8-text'
  return (
    // La cabecera está en el borde superior: el globo se muestra debajo para
    // que el recorte de la ventana no lo oculte.
    <Tooltip label={title} side="bottom">
      <button
        onClick={onClick}
        aria-label={title}
        aria-pressed={active ?? undefined}
        className={`group relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-t8 transition-colors duration-150 active:translate-y-px ${look}`}
      >
        {active && <span aria-hidden="true" className={`absolute bottom-0 left-1/2 h-[3px] w-6 -translate-x-1/2 rounded-t-full ${danger ? 'bg-t8-error' : 'bg-t8-red'}`} />}
        <Icon name={name} size={18} />
      </button>
    </Tooltip>
  )
}

export default function WindowControls() {
  // Selectores finos: la barra solo se re-renderiza si cambia algo que muestra
  const opacity = useOverlayStore((s) => s.opacity)
  const setOpacity = useOverlayStore((s) => s.setOpacity)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const clearCharacter = useOverlayStore((s) => s.clearCharacter)
  const themeColor = useOverlayStore((s) => s.themeColor)
  const setThemeColor = useOverlayStore((s) => s.setThemeColor)
  const language = useOverlayStore((s) => s.language)
  const setLanguage = useOverlayStore((s) => s.setLanguage)
  const t = useOverlayStore((s) => s.t)
  const isClickThrough = useOverlayStore((s) => s.isClickThrough)
  const toggleClickThrough = useOverlayStore((s) => s.toggleClickThrough)
  const isCompactMode = useOverlayStore((s) => s.isCompactMode)
  const setCompactMode = useOverlayStore((s) => s.setCompactMode)
  const saveWindowSize = useOverlayStore((s) => s.saveWindowSize)
  const isTournamentMode = useOverlayStore((s) => s.isTournamentMode)
  const toggleTournamentMode = useOverlayStore((s) => s.toggleTournamentMode)
  const isStreamerMode = useOverlayStore((s) => s.isStreamerMode)
  const toggleStreamerMode = useOverlayStore((s) => s.toggleStreamerMode)
  // F4.28: acceso a la configuración del HUD (control general).
  const setShowHudSettings = useOverlayStore((s) => s.setShowHudSettings)
  const [tekkenRunning, setTekkenRunning] = useState<boolean | null>(null)

  // Indicador de detección de Tekken 8 (watcher del proceso main)
  useEffect(() => {
    window.electronAPI.getTekkenStatus().then(setTekkenRunning).catch((err) => console.warn('[overlay] operación omitida:', err))
    const un = window.electronAPI.onTekkenStatus(setTekkenRunning)
    return un
  }, [])
  const [autoLaunch, setAutoLaunchState] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  useEffect(() => { window.electronAPI.getAutoLaunch().then(setAutoLaunchState) }, [])

  const handleAutoLaunch = async () => { const next = !autoLaunch; await window.electronAPI.setAutoLaunch(next); setAutoLaunchState(next) }
  const handleThemeChange = (e: React.ChangeEvent<HTMLSelectElement>) => setThemeColor(e.target.value as ThemeColor)
  const handleLangChange = (e: React.ChangeEvent<HTMLSelectElement>) => setLanguage(e.target.value as Language)
  // Guarda el tamaño actual de la ventana como tamaño del modo activo (completo o compacto)
  const handleSaveWindowSize = async () => {
    try {
      const saved = await saveWindowSize()
      pushToast(t('tips.size_saved', { width: saved.width, height: saved.height }), 'ok', 2500)
    } catch (error) {
      console.error('[windowSize] no se pudo guardar el tamaño:', error)
      pushToast(t('tips.size_save_failed'), 'error', 3000)
    }
  }

  const selectStyle = 'h-9 cursor-pointer rounded-t8 bg-transparent px-1.5 font-hud text-[10px] font-semibold text-t8-text-2 outline-none transition-colors duration-150 no-drag hover:bg-t8-graphite/20 hover:text-t8-text focus-visible:text-t8-text'

  return (
    <>
      <div className="drag-region flex h-14 items-center justify-between gap-2 border-b border-t8-border bg-t8-carbon/90 px-3">
        {/* Identidad + contexto (F4.32: sin nombre de usuario; vive en el banner) */}
        <div className="no-drag flex flex-shrink-0 items-center gap-1.5" data-safe>
          {selectedCharacter && (
            <button onClick={clearCharacter} className="flex cursor-pointer items-center gap-0.5 rounded-t8 px-1 py-0.5 font-hud text-[10px] font-semibold uppercase tracking-wider text-t8-text-2 transition-colors hover:bg-white/5 hover:text-t8-text" title={t('app.back')}>
              <Icon name="back" size={11} />
              {t('app.back')}
            </button>
          )}
          {/* Watcher de Tekken: píldora compacta con punto de estado */}
          {/* Marca T8: encendida mientras el juego corre, apagada si no */}
          <span
            className="flex h-8 items-center justify-center rounded-t8 px-1 transition-all duration-300"
            title={tekkenRunning ? t('tips.tekken_detected') : t('tips.tekken_hidden')}
            role="status"
          >
            <img
              src={t8Logo}
              alt={tekkenRunning ? t('tips.tekken_detected') : t('tips.tekken_hidden')}
              draggable={false}
              className={`h-6 w-auto select-none transition-all duration-300 ${
                tekkenRunning
                  ? 'opacity-100 drop-shadow-[0_0_6px_rgba(236,28,100,0.75)]'
                  : 'opacity-35 grayscale'
              }`}
            />
          </span>
        </div>

        {/* Controles esenciales */}
        <div className="no-drag flex min-w-0 flex-wrap items-center justify-end gap-1" data-safe>
          <IconToggle name="search" title={`${t('search.title')} (Ctrl+F)`} onClick={() => useOverlayStore.getState().setShowGlobalSearch(true)} />
          <IconToggle name="layout" title={t('hud.open_settings')} onClick={() => setShowHudSettings(true)} />
          <IconToggle name="help" title={t('tips.help')} onClick={() => setShowHelp(true)} />
          <IconToggle name="eye" active={isStreamerMode} title={t('tips.streamer_mode_hint')} onClick={toggleStreamerMode} />
          <IconToggle name="trophy" active={isTournamentMode} title={t('tips.tournament_mode')} onClick={toggleTournamentMode} />
          <IconToggle name="lock" danger={isClickThrough} active={isClickThrough} title={t('tips.lock_hint')} onClick={toggleClickThrough} />
          <span className="mx-0.5 h-5 w-px bg-t8-border" aria-hidden="true" />

          {/* Tamaños de ventana: completo y compacto (cada uno con su tamaño guardado) */}
          <IconToggle name="maximize" active={!isCompactMode} title={t('tips.size_full')} onClick={() => setCompactMode(false)} />
          <IconToggle name="ruler" active={isCompactMode} title={t('tips.size_compact')} onClick={() => setCompactMode(true)} />
          <IconToggle name="save" title={t('tips.save_size')} onClick={handleSaveWindowSize} />

          <span className="mx-0.5 h-5 w-px bg-t8-border" aria-hidden="true" />

          {/* Controles secundarios, compactados */}
          <select value={language} onChange={handleLangChange} className={selectStyle} title={t('tips.language')} aria-label={t('tips.language')}>
            <option value="es" className="bg-t8-graphite">ES</option>
            <option value="en" className="bg-t8-graphite">EN</option>
            <option value="pt" className="bg-t8-graphite">PT</option>
          </select>

          <select value={themeColor} onChange={handleThemeChange} className={selectStyle} title={`${t('tips.theme')}: ${t(`themes.${themeColor}`)}`} aria-label={t('tips.theme')}>
            <option value="rojo" className="bg-t8-graphite">🔴</option>
            <option value="dorado" className="bg-t8-graphite">🟡</option>
            <option value="azul" className="bg-t8-graphite">🔵</option>
            <option value="verde" className="bg-t8-graphite">🟢</option>
          </select>


          <IconToggle name="bolt" active={autoLaunch} title={t('tips.autostart')} onClick={handleAutoLaunch} />

          <input type="range" min={0.2} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(parseFloat(e.target.value))} className="h-1 w-10 cursor-pointer accent-overlay-accent" title={t('tips.opacity')} aria-label={t('tips.opacity')} />

          <span className="mx-0.5 h-5 w-px bg-t8-border" aria-hidden="true" />

          <button onClick={() => window.electronAPI.minimizeWindow()} className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 transition-colors duration-150 hover:bg-t8-graphite/20 hover:text-t8-text" title={t('tips.minimize')} aria-label={t('tips.minimize')}>
            <Icon name="minimize" size={18} />
          </button>
          <button onClick={() => window.electronAPI.closeWindow()} className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 transition-colors duration-150 hover:bg-t8-error/70 hover:text-white" title={t('tips.close_window')} aria-label={t('tips.close_window')}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>

      {/* MODAL DE AYUDA */}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </>
  )
}
