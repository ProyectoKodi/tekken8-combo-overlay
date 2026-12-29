import { useEffect, useState } from 'react'
import { useOverlayStore, type ThemeColor } from '../store/overlayStore'
import type { Language } from '../locales'
import HelpModal from './HelpModal'
import Icon from './ui/Icon'
import Tooltip from './ui/Tooltip'

/** Botón de icono de la cabecera con estado activo opcional. */
function IconToggle({ name, active, danger, title, onClick }: { name: Parameters<typeof Icon>[0]['name']; active?: boolean; danger?: boolean; title: string; onClick: () => void }) {
  const look = danger
    ? 'border-t8-error/50 bg-t8-error/15 text-t8-error hover:bg-t8-error/25'
    : active
      ? 'border-t8-red/60 bg-t8-red/20 text-t8-red hover:bg-t8-red/30'
      : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
  return (
    // La cabecera está en el borde superior: el globo se muestra debajo para
    // que el recorte de la ventana no lo oculte.
    <Tooltip label={title} side="bottom">
      <button
        onClick={onClick}
        aria-label={title}
        aria-pressed={active ?? undefined}
        className={`flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 border transition-colors duration-120 ${look}`}
      >
        <Icon name={name} size={12} />
      </button>
    </Tooltip>
  )
}

export default function WindowControls() {
  // Selectores finos: la barra solo se re-renderiza si cambia algo que muestra
  const opacity = useOverlayStore((s) => s.opacity)
  const setOpacity = useOverlayStore((s) => s.setOpacity)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const selectorMode = useOverlayStore((s) => s.selectorMode)
  const setSelectorMode = useOverlayStore((s) => s.setSelectorMode)
  const clearCharacter = useOverlayStore((s) => s.clearCharacter)
  const themeColor = useOverlayStore((s) => s.themeColor)
  const setThemeColor = useOverlayStore((s) => s.setThemeColor)
  const language = useOverlayStore((s) => s.language)
  const setLanguage = useOverlayStore((s) => s.setLanguage)
  const t = useOverlayStore((s) => s.t)
  const isClickThrough = useOverlayStore((s) => s.isClickThrough)
  const toggleClickThrough = useOverlayStore((s) => s.toggleClickThrough)
  const isCompactMode = useOverlayStore((s) => s.isCompactMode)
  const toggleCompactMode = useOverlayStore((s) => s.toggleCompactMode)
  const isTournamentMode = useOverlayStore((s) => s.isTournamentMode)
  const toggleTournamentMode = useOverlayStore((s) => s.toggleTournamentMode)
  const isStreamerMode = useOverlayStore((s) => s.isStreamerMode)
  const toggleStreamerMode = useOverlayStore((s) => s.toggleStreamerMode)
  // F4.28: acceso a la configuración del HUD (control general).
  const setShowHudSettings = useOverlayStore((s) => s.setShowHudSettings)
  const [tekkenRunning, setTekkenRunning] = useState<boolean | null>(null)

  // Indicador de detección de Tekken 8 (watcher del proceso main)
  useEffect(() => {
    window.electronAPI.getTekkenStatus().then(setTekkenRunning).catch(() => {})
    const un = window.electronAPI.onTekkenStatus(setTekkenRunning)
    return un
  }, [])
  const [autoLaunch, setAutoLaunchState] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  useEffect(() => { window.electronAPI.getAutoLaunch().then(setAutoLaunchState) }, [])

  const handleAutoLaunch = async () => { const next = !autoLaunch; await window.electronAPI.setAutoLaunch(next); setAutoLaunchState(next) }
  const handleThemeChange = (e: React.ChangeEvent<HTMLSelectElement>) => setThemeColor(e.target.value as ThemeColor)
  const handleLangChange = (e: React.ChangeEvent<HTMLSelectElement>) => setLanguage(e.target.value as Language)

  const selectStyle = 'h-5 rounded-t8 border border-t8-border bg-t8-graphite px-1 font-hud text-[9px] text-t8-text-2 outline-none transition-colors duration-120 hover:border-t8-border-hi hover:text-t8-text focus:border-t8-red no-drag cursor-pointer'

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
          <span
            className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-hud text-[8px] font-bold uppercase tracking-wider transition-all ${
              tekkenRunning
                ? 'border-t8-success/60 bg-t8-success/15 text-t8-success'
                : 'border-t8-border bg-white/[0.03] text-t8-text-2/60'
            }`}
            title={tekkenRunning ? t('tips.tekken_detected') : t('tips.tekken_hidden')}
          >
            <span className={`h-1 w-1 rounded-full ${tekkenRunning ? 'animate-pulse bg-t8-success' : 'bg-t8-text-2/40'}`} />
            Tekken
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
          <IconToggle name="ruler" active={isCompactMode} title={t('tips.compact_mode')} onClick={toggleCompactMode} />

          <span className="mx-0.5 h-3 w-px bg-t8-border" aria-hidden="true" />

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

          <span className="mx-0.5 h-3 w-px bg-t8-border" aria-hidden="true" />

          <button onClick={() => window.electronAPI.minimizeWindow()} className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" title={t('tips.minimize')} aria-label={t('tips.minimize')}>
            <Icon name="minimize" size={12} />
          </button>
          {/* Selector de personajes: Completo/Compacto entre minimizar y cerrar */}
          {!selectedCharacter && (
            <button
              onClick={() => setSelectorMode(selectorMode === 'fullscreen' ? 'compact' : 'fullscreen')}
              className={`flex h-5 cursor-pointer items-center justify-center rounded-t8 border px-1.5 font-hud text-[9px] font-bold uppercase tracking-wider transition-colors ${selectorMode === 'fullscreen' ? 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text' : 'border-t8-red/60 bg-t8-red/20 text-t8-red'}`}
              title={selectorMode === 'fullscreen' ? t('mode.compact') : t('mode.fullscreen')}
              aria-label={selectorMode === 'fullscreen' ? t('mode.compact') : t('mode.fullscreen')}
              aria-pressed={selectorMode === 'fullscreen'}
            >
              {selectorMode === 'fullscreen' ? t('mode.fullscreen_label') : t('mode.compact_label')}
            </button>
          )}
          <button onClick={() => window.electronAPI.closeWindow()} className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 transition-colors hover:bg-t8-error/70 hover:text-white" title={t('tips.close_window')} aria-label={t('tips.close_window')}>
            <Icon name="close" size={12} />
          </button>
        </div>
      </div>

      {/* MODAL DE AYUDA */}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </>
  )
}
