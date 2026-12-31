import { useEffect } from 'react'
import { useOverlayStore } from './store/overlayStore'
import { readAutoSyncEnabled, shouldAutoSync } from './utils/autoSync'
import { pushToast } from './store/toastStore'
import { REVIEW_KEY, dueIds, parseReviewState } from './utils/reviewSchedule'
import { combosToShareText } from './utils/comboShare'
import { notifyIfBackground } from './utils/systemNotify'
import WindowControls from './components/WindowControls'
import Toasts from './components/Toasts'
import SearchBar from './components/SearchBar'
import CharacterSelector from './components/CharacterSelector'
import FilterBar from './components/FilterBar'
import ComboList from './components/ComboList'
import PracticeView from './components/PracticeView'
import GamepadWindow from './components/GamepadWindow'
import VideoView from './components/VideoView'
import SyncButton from './components/SyncButton'
import UpdateBanner from './components/UpdateBanner'
import PlayerBanner from './components/PlayerBanner'
import PlayerStats from './components/PlayerStats'
import ProfileEditor from './components/ProfileEditor'
import Onboarding from './components/Onboarding'
import GlobalSearch from './components/GlobalSearch'
import FrameDataExplorer from './components/FrameDataExplorer'
import PunishmentTrainer from './components/PunishmentTrainer'

import MatchupDatabase from './components/MatchupDatabase'
import VoiceRooms from './components/VoiceRooms'
import HudSettings from './components/HudSettings'
import SideNav from './components/SideNav'
import EwgfStatusPanel from './components/EwgfStatusModal'
import EmptyState from './components/ui/EmptyState'
import { HUD_PANELS, PANEL_HEIGHTS, orderedPanels } from './hud/hudLayout'
import { resolveEffectiveView } from './navigation'
import { useState } from 'react'
import { bannerPortrait } from './utils/bannerAssets'
import { DEFAULT_PROFILE, type RankData } from './types/rank'
import { loadLibraryOnStartup } from '../shared/startupLibrary'

const isPracticeMode = new URLSearchParams(window.location.search).get('mode') === 'practice'
const isVideoMode = new URLSearchParams(window.location.search).get('mode') === 'video'
const isGamepadMode = new URLSearchParams(window.location.search).get('mode') === 'gamepad'

export default function App() {
  // Selectores finos: la raíz no se re-renderiza con cada cambio del store
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const copyComboList = () => {
    const s = useOverlayStore.getState()
    const text = combosToShareText(s.filteredCombos(), s.selectedCharacter ?? "")
    navigator.clipboard.writeText(text).then(
      () => pushToast(s.t('toasts.list_copied'), 'ok'),
      () => pushToast(s.t('toasts.export_error'), 'error'),
    )
  }
  const comboRefreshPage = useOverlayStore((s) => s.comboRefreshPage)
  const comboRefreshMax = useOverlayStore((s) => s.comboRefreshMax)
  const loadFavorites = useOverlayStore((s) => s.loadFavorites)
  const showOnlyRecent = useOverlayStore((s) => s.showOnlyRecent)
  const setShowOnlyRecent = useOverlayStore((s) => s.setShowOnlyRecent)
  const isFocusMode = useOverlayStore((s) => s.isFocusMode)
  const toggleFocusMode = useOverlayStore((s) => s.toggleFocusMode)
  const isCompactMode = useOverlayStore((s) => s.isCompactMode)
  const t = useOverlayStore((s) => s.t)
  const setClickThrough = useOverlayStore((s) => s.setClickThrough)
  const toggleStreamerMode = useOverlayStore((s) => s.toggleStreamerMode)
  const initPrefs = useOverlayStore((s) => s.initPrefs)
  const isClickThrough = useOverlayStore((s) => s.isClickThrough)
  const compactList = useOverlayStore((s) => s.compactList)
  const setCompactList = useOverlayStore((s) => s.setCompactList)
  const alwaysShowActions = useOverlayStore((s) => s.alwaysShowActions)
  const setAlwaysShowActions = useOverlayStore((s) => s.setAlwaysShowActions)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [showStatus, setShowStatus] = useState(false)
  // F4.22: el banner es el único elemento del jugador en la ventana principal.
  const rankData = useOverlayStore((s) => s.rankData)
  const [syncReady, setSyncReady] = useState(false)
  const showGlobalSearch = useOverlayStore((s) => s.showGlobalSearch)
  const setShowGlobalSearch = useOverlayStore((s) => s.setShowGlobalSearch)
  const activeView = useOverlayStore((s) => s.activeView)
  // F4.28: disposición modular del HUD.
  const hudConfig = useOverlayStore((s) => s.hudConfig)
  const setShowHudSettings = useOverlayStore((s) => s.setShowHudSettings)
  const stackableVisible = orderedPanels(hudConfig).filter(
    (id) => hudConfig.panels[id].visible && HUD_PANELS[id].stackable,
  )
  // Si el panel de la vista activa está oculto, se cae al navegador de combos;
  // si también está oculto, se muestra un aviso con acceso a la configuración.
  const effectiveView = resolveEffectiveView(activeView, hudConfig)
  const syncStatus = useOverlayStore((s) => s.syncStatus)
  const cachedCharacters = useOverlayStore((s) => s.syncInfo.cachedCharacterCount)
  const showFirstSync =
    syncReady &&
    !selectedCharacter &&
    cachedCharacters === 0 &&
    ['not_loaded', 'syncing', 'error', 'offline'].includes(syncStatus)

  if (isVideoMode) return <VideoView />
  if (isPracticeMode) return <PracticeView />
  if (isGamepadMode) return <GamepadWindow />

  // Aviso de conexión: sin red fallan las recargas de combos y la sincronización
  useEffect(() => {
    const off = () => pushToast(useOverlayStore.getState().t('toasts.offline'), 'warn', 6000)
    const on = () => pushToast(useOverlayStore.getState().t('toasts.online'), 'ok')
    window.addEventListener('offline', off)
    window.addEventListener('online', on)
    return () => {
      window.removeEventListener('offline', off)
      window.removeEventListener('online', on)
    }
  }, [])

  useEffect(() => {
    initPrefs().then(() => {
      // Recorrido inicial solo para usuarios nuevos (una vez)
      window.electronAPI.getUserPrefs().then((p) => {
        if (!p.onboarded) setShowOnboarding(true)
        // Vuelve a cargar el último personaje elegido (se guarda en setCharacter).
        const store = useOverlayStore.getState()
        if (p.lastCharacter && !store.selectedCharacter) store.setCharacter(p.lastCharacter)
      }).catch((err) => console.warn('[overlay] operación omitida:', err))

      // La caché ya se mostró durante initPrefs/loadCombos. El arranque solo
      // consulta el estado local: la descarga completa es manual (R.4).
      const store = useOverlayStore.getState()
      void loadLibraryOnStartup(store).finally(() => {
        setSyncReady(true)
        const after = useOverlayStore.getState()
        if (shouldAutoSync(readAutoSyncEnabled(), after.syncStatus, navigator.onLine)) void after.syncLibrary()
      })
    })
  }, [initPrefs])
  useEffect(() => { loadFavorites() }, [loadFavorites])

  // Repaso espaciado: avisa al abrir si hay combos vencidos (una sola vez por arranque).
  useEffect(() => {
    const s = useOverlayStore.getState()
    const due = dueIds(parseReviewState(localStorage.getItem(REVIEW_KEY)), Date.now()).length
    if (due > 0) pushToast(s.t(due === 1 ? 'review.due_toast_one' : 'review.due_toast', { n: due }), 'info', 6000)
  }, [])
  // Recordatorio fuera de la app: con la ventana oculta avisa como máximo una vez al día.
  useEffect(() => {
    let notifiedDay = ''
    const id = setInterval(() => {
      const day = new Date().toDateString()
      if (notifiedDay === day) return
      const due = dueIds(parseReviewState(localStorage.getItem(REVIEW_KEY)), Date.now()).length
      const s = useOverlayStore.getState()
      if (due > 0 && notifyIfBackground(s.t('notify.review_title'), s.t('notify.review_body', { n: due }))) notifiedDay = day
    }, 30 * 60 * 1000)
    return () => clearInterval(id)
  }, [])
  // Cualquier cambio de sección (barra lateral, atajos, HUD) cierra el panel Estado.
  useEffect(() => { setShowStatus(false) }, [activeView])

  useEffect(() => {
    const unlisten = window.electronAPI.onHotkeyClickThrough((isIgnoring) => { setClickThrough(isIgnoring) })
    return () => { if (typeof unlisten === 'function') unlisten() }
  }, [setClickThrough])

  // Primer bloqueo: toast con la pista de cómo desbloquear con el mouse
  useEffect(() => {
    if (isClickThrough && !localStorage.getItem('t8_lock_hint_shown')) {
      localStorage.setItem('t8_lock_hint_shown', '1')
      pushToast(t('toasts.lock_hint'), 'info', 6000)
    }
  }, [isClickThrough, t])

  // Cierre bloqueado por una sincronización en curso
  useEffect(() => {
    const un = window.electronAPI.onSyncInProgress(() => pushToast(t('toasts.sync_running'), 'warn', 5000))
    return un
  }, [t])

  // Ctrl+F: buscador global en el caché de todos los personajes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setShowGlobalSearch(!useOverlayStore.getState().showGlobalSearch)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setShowGlobalSearch])

  // Personajes nuevos descubiertos durante el Sync (DLC): toast con salto directo
  useEffect(() => {
    const un = window.electronAPI.onNewCharactersFound(({ names }) => {
      if (!names?.length) return
      const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '')
      const key = names.length === 1 ? 'toasts.new_chars_one' : 'toasts.new_chars'
      pushToast(
        t(key, { count: names.length, names: shown }),
        'info',
        12000,
        [],
        () => useOverlayStore.getState().setCharacter(names[0]),
      )
    })
    return un
  }, [t])

  // Progreso real de sincronización: páginas informadas por el evento de Rust.
  // El evento solo actualiza progreso; el estado terminal lo fija syncLibrary().
  useEffect(() => {
    const un = window.electronAPI.onSyncProgress(({ done, total, current }) => {
      useOverlayStore.getState().setSyncProgress(done, total, current ?? null)
    })
    return un
  }, [])

  // Zona segura del candado (F4.10.5.1-A.1-R.3.1). Con el candado activo la
  // ventana aplica `WS_EX_TRANSPARENT | WS_EX_LAYERED`, así que el webview deja
  // de recibir `mousemove` y no puede detectar la entrada del cursor. El main
  // vigila la posición real del cursor y suspende el click-through sobre la
  // franja superior; aquí solo se informa de su altura en px CSS.
  useEffect(() => {
    if (!isClickThrough) {
      window.electronAPI.setClickThroughSafeHeight(0)
      return
    }
    const report = () => {
      let bottom = 0
      document.querySelectorAll('[data-safe]').forEach((el) => {
        bottom = Math.max(bottom, el.getBoundingClientRect().bottom)
      })
      window.electronAPI.setClickThroughSafeHeight(bottom)
    }
    report()
    window.addEventListener('resize', report)
    return () => {
      window.removeEventListener('resize', report)
      window.electronAPI.setClickThroughSafeHeight(0)
    }
  }, [isClickThrough])

  useEffect(() => {
    const unStreamer = window.electronAPI.onHotkeyStreamer(() => toggleStreamerMode())
    return () => { unStreamer() }
  }, [toggleStreamerMode])

  const transitionClass = 'opacity-100 transition-opacity duration-150'
  const containerBgClass = 'bg-transparent'
  // F8.3: botones de la barra de combos con una sola forma y estados por token.
  const toolbarBtn = 'no-drag inline-flex h-6 cursor-pointer items-center justify-center rounded-t8 border font-hud text-[9px] font-semibold uppercase tracking-wider transition-colors duration-120'
  const toolbarBtnOff = 'border-t8-border bg-transparent text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'

  return (
    <div className={`h-full flex flex-col ${transitionClass} ${containerBgClass}`}>
      <UpdateBanner />
      <WindowControls />

      {/* F4.30: barra lateral de navegación + contenido principal a la derecha. */}
      <div className="flex min-h-0 flex-1">
        <SideNav
          onStatus={() => setShowStatus(true)}
          statusOpen={showStatus}
          onNavigate={() => setShowStatus(false)}
        />
        <div className="flex min-w-0 flex-1 flex-col">

      {!isFocusMode && !isCompactMode && (
        <div className={`flex flex-col ${hudConfig.density === 'compact' ? 'gap-1 px-2 pb-0.5 pt-1' : 'gap-1.5 px-3 pb-1 pt-2'}`}>
          {/* F4.22/F4.28: perfil compacto según la disposición del HUD.
              F4.39: los controles rápidos («Rápido») se retiran de la pantalla principal. */}
          {stackableVisible.map((id) =>
            id === 'profile' ? (
              <PlayerBanner
                key={id}
                profile={{ ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) }}
                onEdit={() => setShowProfile(true)}
                height={PANEL_HEIGHTS[hudConfig.panels.profile.size]}
                showCaption={hudConfig.showTitles}
              />
            ) : null,
          )}
          {stackableVisible.includes('profile') && (
            <PlayerStats profile={{ ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) }} />
          )}
          {effectiveView === 'combos' && <SearchBar />}
        </div>
      )}

      {showFirstSync && (
        <div className="mx-4 mt-2 flex items-center gap-3 rounded-t8 border border-t8-warning/30 bg-t8-warning/10 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] font-hud font-semibold text-white/80">
              {syncStatus === 'syncing' ? t('sync.syncing') : t('sync.not_loaded')}
            </p>
            {syncStatus !== 'syncing' && (
              <p className="text-[10px] text-white/45">{t('sync.first_sync_hint')}</p>
            )}
          </div>
          <div className="ml-auto flex-shrink-0">
            <SyncButton />
          </div>
        </div>
      )}

      {showStatus ? (
        <EwgfStatusPanel
          profile={{ ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) }}
          onClose={() => setShowStatus(false)}
          onEditProfile={() => { setShowStatus(false); setShowProfile(true) }}
        />
      ) : effectiveView === 'hidden' ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon="layout"
            title={t('hud.hidden_combos')}
            hint={t('hud.hidden_combos_hint')}
            action={
              <button onClick={() => setShowHudSettings(true)} className="cursor-pointer rounded-t8 border border-t8-red/50 bg-t8-red/15 px-3 py-1 font-hud text-[10px] font-semibold uppercase tracking-wider text-t8-red transition-colors hover:bg-t8-red/25">
                {t('hud.open_settings')}
              </button>
            }
          />
        </div>
      ) : effectiveView === 'framedata' ? (
        <FrameDataExplorer />
      ) : effectiveView === 'punishment' ? (
        <PunishmentTrainer />
      ) : effectiveView === 'matchup' ? (
        <MatchupDatabase />
      ) : effectiveView === 'voice' ? (
        <VoiceRooms />
      ) : selectedCharacter ? (
        <>
          {!isCompactMode && (
            <div className="flex items-center gap-2.5 border-b border-t8-border bg-t8-carbon/50 px-3 py-1.5">
              {bannerPortrait(selectedCharacter) && (
                <img src={bannerPortrait(selectedCharacter)!} alt="" draggable={false} className="h-7 w-7 flex-shrink-0 rounded-t8 border border-t8-border-hi object-cover object-top" />
              )}
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-hud text-[12px] font-bold leading-tight tracking-wide text-t8-red">{selectedCharacter}</span>
                <span className="font-hud text-[8px] uppercase tracking-[0.18em] text-t8-text-2/60">{t('app.combos')}</span>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
                {!isFocusMode && <CacheAge />}
                {!isFocusMode && <SyncButton />}
                <button onClick={() => setShowOnlyRecent(!showOnlyRecent)} aria-pressed={showOnlyRecent} className={`${toolbarBtn} px-2 ${showOnlyRecent ? 'border-t8-info/60 bg-t8-info/15 text-t8-info' : toolbarBtnOff}`}>{t('actions.recent')}</button>
                {/* Densidad de lista: tarjetas cómodas ↔ una línea por combo */}
                <button onClick={() => setCompactList(!compactList)} aria-pressed={compactList} className={`${toolbarBtn} px-1.5 ${compactList ? 'border-t8-red/60 bg-t8-red/15 text-t8-red' : toolbarBtnOff}`} title={`${t('settings.compact_list')} — ${t('settings.compact_list_hint')}`}>{compactList ? '≡' : '▤'}</button>
                <button onClick={() => setAlwaysShowActions(!alwaysShowActions)} aria-pressed={alwaysShowActions} className={`${toolbarBtn} px-1.5 ${alwaysShowActions ? 'border-t8-red/60 bg-t8-red/15 text-t8-red' : toolbarBtnOff}`} title={`${t('settings.always_actions')} — ${t('settings.always_actions_hint')}`}>{alwaysShowActions ? '★' : '☆'}</button>
                <button onClick={toggleFocusMode} aria-pressed={isFocusMode} className={`${toolbarBtn} px-2 ${isFocusMode ? 'border-t8-orange/60 bg-t8-orange/15 text-t8-orange' : toolbarBtnOff}`}>{t('actions.focus')}</button>
                {!isFocusMode && (<>
                  <button onClick={copyComboList} title={t('actions.copy_list')} className={`${toolbarBtn} px-2 ${toolbarBtnOff}`}>⧉</button>
                  <button onClick={() => useOverlayStore.getState().refreshCombos()} className={`${toolbarBtn} px-2 ${toolbarBtnOff}`}>{comboRefreshPage > 0 ? `${comboRefreshPage}/${comboRefreshMax}` : t('actions.reload')}</button>
                  </>
                )}
              </div>
            </div>
          )}

          {!isFocusMode && !isCompactMode && <FilterBar />}
          <ComboList />
        </>
      ) : (
        <CharacterSelector />
      )}

        </div>
      </div>

      <Toasts />
      {showGlobalSearch && <GlobalSearch onClose={() => setShowGlobalSearch(false)} />}
      {showOnboarding && <Onboarding onDone={() => setShowOnboarding(false)} />}
      <ProfileEditor open={showProfile} onClose={() => setShowProfile(false)} />
      <HudSettings />
    </div>
  )
}

/** Antigüedad del caché del personaje actual (junto al botón Recargar). */
function CacheAge() {
  const fetchedAt = useOverlayStore((s) => s.fetchedAt)
  if (!fetchedAt) return null
  const mins = Math.floor((Date.now() - fetchedAt) / 60000)
  const label = mins < 1 ? '<1 min' : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`
  return (
    <span
      className="no-drag flex-shrink-0 font-mono text-[9px] text-t8-text-2/50"
      title={new Date(fetchedAt).toLocaleString()}
    >
      {label}
    </span>
  )
}
