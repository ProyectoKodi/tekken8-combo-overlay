/**
 * Puente de escritorio Electron → Tauri v2 (FASES 4.6.2, 4.6.3 y 4.6.4).
 *
 * El renderer nunca importó Electron: todos los accesos al escritorio pasan por
 * `window.electronAPI` (ver `src/renderer/electron.d.ts`). Esta capa instala una
 * implementación compatible con esa interfaz cuando la aplicación corre sobre
 * Tauri v2, de modo que los componentes actuales siguen funcionando sin cambios.
 *
 * Alcance deliberado:
 * - Conectados: favoritos, aprendidos (`toggle` + lectura), preferencias
 *   (`get_user_prefs`, `set_user_pref`, `apply_ui_scale`), ventana
 *   (`close_window`, `minimize_window`) y atajos (`get_hotkeys`, `set_hotkey`).
 * - El resto de métodos queda EXPLÍCITAMENTE no disponible: rechazo con
 *   `DesktopBridgeError` o acción ignorada con aviso. Nunca se devuelven datos
 *   simulados (`[]`, `false`, `{}`) para aparentar compatibilidad.
 * - `apply_ui_scale` persiste la escala, pero todavía no aplica zoom visual.
 *
 * Contrato de nombres:
 * - Los comandos Rust se registran en snake_case (`lib.rs`) y se invocan con ese
 *   nombre exacto; los argumentos se pasan como objeto camelCase (Tauri los
 *   mapea a los parámetros snake_case del comando).
 */
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type { Combo, FetchResult } from '../types/combo'
import type { UserPrefsDto, UpdateCheckResult } from '../electron'
import type { GamepadState } from '../utils/gamepadPad'

/** Interfaz heredada que consumen los componentes (electron.d.ts). */
type DesktopApi = Window['electronAPI']

/** Marca que inyecta Tauri v2 en la ventana antes de cargar la página. */
const TAURI_MARKER = '__TAURI_INTERNALS__'

export type DesktopBackend = 'electron' | 'tauri' | 'none'

/** Error controlado para métodos heredados aún no disponibles en Tauri. */
export class DesktopBridgeError extends Error {
  readonly code = 'NOT_AVAILABLE_IN_TAURI'
  readonly method: string

  constructor(method: string, message: string) {
    super(message)
    this.name = 'DesktopBridgeError'
    this.method = method
  }
}

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[desktop] ${message}`)
}

/** Consulta/escritura sin comando Rust: rechaza y avisa una sola vez. */
function unavailable(method: string): (...args: unknown[]) => Promise<never> {
  return () => {
    warnOnce(
      `call:${method}`,
      `"${method}" no está disponible en Tauri v2 todavía; no se devuelven datos simulados.`,
    )
    return Promise.reject(
      new DesktopBridgeError(method, `"${method}" no está disponible en Tauri v2 todavía.`),
    )
  }
}

/** Acción fire-and-forget sin equivalente Rust: se ignora y avisa una vez. */
function unavailableVoid(method: string): (...args: unknown[]) => void {
  return () => {
    warnOnce(
      `void:${method}`,
      `"${method}" no tiene equivalente en Tauri v2 todavía; la acción se ignora.`,
    )
  }
}

/**
 * Evento sin emisor Rust: devuelve un `unlisten` inerte y avisa una vez.
 * Se devuelve una función (no una promesa) para no romper los `useEffect` que
 * esperan una limpieza síncrona al desmontar.
 */
function unavailableEvent(method: string): (...args: unknown[]) => () => void {
  return () => {
    warnOnce(
      `event:${method}`,
      `el evento de "${method}" todavía no existe en Tauri v2; no se recibirán notificaciones.`,
    )
    return () => {}
  }
}

/**
 * Suscripción a eventos de Tauri con limpieza síncrona compatible con Electron.
 *
 * `listen()` devuelve `Promise<UnlistenFn>`: si el componente se desmonta antes
 * de que resuelva, el `unlisten` se ejecuta en cuanto llega para no dejar el
 * listener vivo (evita fugas y duplicados en React StrictMode).
 *
 * Preparado para las fases de eventos; en esta fase ningún canal se conecta
 * porque el backend Rust todavía no emite ninguno.
 */
export function subscribeTauriEvent<T>(event: string, handler: (payload: T) => void): () => void {
  let active = true
  let unlisten: UnlistenFn | null = null

  listen<T>(event, (e) => {
    if (active) handler(e.payload)
  })
    .then((fn) => {
      if (!active) {
        fn()
        return
      }
      unlisten = fn
    })
    .catch((error) => {
      console.error(`[desktop] no se pudo suscribir al evento "${event}":`, error)
    })

  return () => {
    active = false
    if (unlisten) {
      unlisten()
      unlisten = null
    }
  }
}

/** Registra fallos de comandos implementados sin silenciarlos. */
function reportCommandFailure(command: string, error: unknown): void {
  console.error(`[desktop] el comando "${command}" falló:`, error)
}

/**
 * Implementación de `window.electronAPI` sobre Tauri v2.
 * El orden de las claves sigue `electron.d.ts` para facilitar la auditoría.
 */
function createTauriBridge(): DesktopApi {
  return {
    // --- Combos: biblioteca cacheada (F4.6.8). La sincronización HTTP sigue
    // bloqueada por falta de cliente HTTP autorizado y se rechaza explícitamente.
    fetchCombos: (character: string) => invoke<FetchResult>('fetch_combos', { character }),
    getDynamicCharacters: () => invoke<Record<string, string>>('get_dynamic_characters'),
    clearCache: (character?: string) => invoke<boolean>('clear_cache', { character }),
    onComboRefreshProgress: (cb: (p: { character: string; page: number; maxPages: number }) => void) =>
      subscribeTauriEvent<{ character: string; page: number; maxPages: number }>('combos-progress', (payload) => cb(payload)),
    refreshCharacterCombos: (character: string, slug: string) =>
      invoke<number>('refresh_character_combos', { character, slug }),
    syncAllCharacters: () =>
      invoke<{
        state: string
        total: number
        nuevos: number
        failed: string[]
        alreadyRunning?: boolean
        pages: number
        characters: number
        truncated: boolean
      }>('sync_all_characters'),
    // F4.7.6: eventos de sincronización emitidos desde el comando Rust.
    onSyncProgress: (cb: (p: { done: number; total: number; current?: string }) => void) =>
      subscribeTauriEvent<{ done: number; total: number; current?: string }>('sync-progress', (payload) => cb(payload)),
    onNewCharactersFound: (cb: (p: { names: string[] }) => void) =>
      subscribeTauriEvent<{ names: string[] }>('new-characters-found', (payload) => cb(payload)),
    onSyncInProgress: (cb: () => void) =>
      subscribeTauriEvent<void>('sync-in-progress', () => cb()),

    // --- Rutina y búsqueda global conectadas (F4.11.1); respaldos pendientes ---
    getRoutineCombos: () => invoke<Combo[]>('get_routine_combos'),
    getGlobalCombos: (query: string) =>
      invoke<Array<{ character: string; combo: Combo }>>('get_global_combos', { query }),
    getCacheFreshness: () => invoke<Record<string, number>>('get_cache_freshness'),
    listBackups: unavailable('listBackups'),
    restoreBackup: unavailable('restoreBackup'),
    getMasteryProgress: () =>
      invoke<Record<string, { learned: number; total: number }>>('get_mastery_progress'),
    getPendingNews: () => invoke<Record<string, number>>('get_pending_news'),
    pickBannerImage: unavailable('pickBannerImage'),
    togglePracticePosition: () =>
      invoke<{ ok: boolean; position: 'top' | 'bottom' }>('toggle_practice_position'),
    getSharePortrait: unavailable('getSharePortrait'),

    // --- Discord: Rich Presence pendiente (sin plugin ni integración Rust) ---
    getDiscordStatus: unavailable('getDiscordStatus'),
    setDiscordClientId: unavailable('setDiscordClientId'),
    // F4.21-B: cuenta de Discord (OAuth). Los tokens viven solo en Rust.
    getDiscordIdentity: () => invoke<{ userId: string; username: string; avatarUrl: string | null } | null>('discord_identity'),
    startDiscordLogin: () =>
      invoke<{ userId: string; username: string; avatarUrl: string | null }>('discord_start_login'),
    disconnectDiscord: async () => {
      await invoke('discord_logout')
      return { ok: true }
    },
    // F4.35: diagnóstico del micrófono (solo eventos técnicos acotados).
    micDiagnostic: (event: string, detail: string) => {
      invoke('mic_diagnostic', { event, detail }).catch((error) =>
        reportCommandFailure('mic_diagnostic', error),
      )
    },
    // F4.36: borra la denegación guardada de micrófono para el origen propio.
    micPermissionReset: (origin: string) => invoke<void>('mic_permission_reset', { origin }),

    // --- Ventana ---
    // F4.7.4: click-through y hover migrados a comandos Rust reales. Comparten
    // el mismo estado que la accion de hotkey `toggleClickThrough` (F4.7.1).
    toggleClickThrough: () => {
      invoke('toggle_click_through').catch((error) =>
        reportCommandFailure('toggle_click_through', error),
      )
    },
    setClickThroughHover: (safe: boolean) => {
      invoke('set_click_through_hover', { safe }).catch((error) =>
        reportCommandFailure('set_click_through_hover', error),
      )
    },
    // F4.10.5.1-A.1-R.3.1: la zona segura se detecta en Rust con la posición
    // real del cursor, porque `WS_EX_TRANSPARENT` impide recibir `mousemove`.
    // El renderer solo informa de la altura de la barra superior en px CSS.
    setClickThroughSafeHeight: (height: number) => {
      invoke('set_click_through_safe_height', { height }).catch((error) =>
        reportCommandFailure('set_click_through_safe_height', error),
      )
    },
    // Detección por nombre de proceso en Rust (tekken_watch.rs); solo lectura.
    getTekkenStatus: () => invoke<boolean>('get_tekken_status'),
    onTekkenStatus: (cb: (running: boolean) => void) =>
      subscribeTauriEvent<boolean>('tekken-status', (payload) => cb(payload)),
    closeWindow: () => {
      invoke<boolean>('close_window').catch((error) => reportCommandFailure('close_window', error))
    },
    minimizeWindow: () => {
      invoke<boolean>('minimize_window').catch((error) =>
        reportCommandFailure('minimize_window', error),
      )
    },
    setMainWindowSize: (width: number, height: number) => {
      invoke<void>('set_main_window_size', { width, height }).catch((error) =>
        reportCommandFailure('set_main_window_size', error),
      )
    },
    getMainWindowSize: () => invoke<[number, number]>('get_main_window_size'),

    // --- Favoritos y aprendidos (comandos Rust verificados) ---
    getFavorites: () => invoke<string[]>('get_favorites'),
    toggleFavorite: (id: string) => invoke<boolean>('toggle_favorite', { id }),
    toggleLearned: (id: string) => invoke<boolean>('toggle_learned', { id }),
    getLearnedCombos: () => invoke<string[]>('get_learned_combos'),
    // F7.4.1-D1: el comando Rust devuelve Result<(), String>; en éxito
    // Tauri resuelve `null` y en error rechaza (`saveComboNote` lo normaliza).
    saveCustomNote: (comboId: string, note: string) =>
      invoke<null>('save_custom_note', { comboId, note }),
    // F4.19-B: imágenes propias persistidas por Rust en un archivo aparte.
    saveCustomImage: async (slot: 'banner' | 'portrait', dataUrl: string) => {
      await invoke<boolean>('save_custom_image', { slot, dataUrl })
      return { ok: true }
    },
    getCustomImage: (slot: 'banner' | 'portrait') => invoke<string | null>('get_custom_image', { slot }),
    clearCustomImage: async (slot: 'banner' | 'portrait') => {
      await invoke<boolean>('clear_custom_image', { slot })
      return { ok: true }
    },
    exportProfile: unavailable('exportProfile'),
    importProfile: unavailable('importProfile'),

    // --- Ventana de práctica (F4.11.2): comandos y eventos Rust reales ---
    openPractice: (combo: Combo) => {
      invoke('open_practice', { combo }).catch((error) =>
        reportCommandFailure('open_practice', error),
      )
    },
    closePractice: () => {
      invoke('close_practice').catch((error) =>
        reportCommandFailure('close_practice', error),
      )
    },
    getPendingPracticeCombo: () =>
      invoke<{ combo: Combo | null; index: number; total: number }>(
        'get_pending_practice_combo',
      ),
    practiceNavigate: (dir: 1 | -1) => {
      invoke('practice_navigate', { dir }).catch((error) =>
        reportCommandFailure('practice_navigate', error),
      )
    },
    getPracticeMini: () => invoke<boolean>('get_practice_mini'),
    togglePracticeMini: () => {
      invoke('toggle_practice_mini').catch((error) =>
        reportCommandFailure('toggle_practice_mini', error),
      )
    },
    onPracticeMini: (cb: (mini: boolean) => void) =>
      subscribeTauriEvent<boolean>('practice-mini', cb),
    onGamepadState: (cb: (state: GamepadState) => void) =>
      subscribeTauriEvent<GamepadState>('gamepad-state', cb),
    getPracticeStats: () =>
      invoke<{ todaySeconds: number; streak: number }>('get_practice_stats'),
    practiceHeartbeat: () => {
      invoke('practice_heartbeat').catch((error) =>
        reportCommandFailure('practice_heartbeat', error),
      )
    },
    // Tauri no interpreta `-webkit-app-region: drag` (es exclusivo de
    // Electron): la mini-tarjeta arrastra la ventana con esta llamada.
    startWindowDrag: () => {
      getCurrentWindow()
        .startDragging()
        .catch((error) => reportCommandFailure('start_dragging', error))
    },

    // --- Ventana de vídeo: migrada de Electron a Tauri v2 (F4.11.3) ---
    openVideo: (url: string) => {
      invoke('open_video', { url }).catch((error) =>
        reportCommandFailure('open_video', error),
      )
    },
    closeVideo: () => {
      invoke('close_video').catch((error) =>
        reportCommandFailure('close_video', error),
      )
    },
    getPendingVideo: (): Promise<string | null> => invoke('get_pending_video'),
    onVideoUrl: (cb: (url: string) => void) =>
      subscribeTauriEvent<string>('video-url', cb),
    openExternal: (url: string) => {
      invoke('open_external', { url }).catch((error) =>
        reportCommandFailure('open_external', error),
      )
    },
    fetchEwgfBattles: (tekkenId: string, apiKey: string) =>
      invoke<unknown>('fetch_ewgf_battles', { tekkenId, apiKey }),
    fetchEwgfProfile: (playerCode: string, apiKey: string) =>
      invoke<unknown>('fetch_ewgf_profile', { playerCode, apiKey }),

    // --- Auto-arranque: conectado a comandos Rust reales ---
    getAutoLaunch: () => invoke<boolean>('get_auto_launch'),
    setAutoLaunch: (enable: boolean) => invoke<boolean>('set_auto_launch', { enabled: enable }),

    // --- V3.10: comprobación manual de actualizaciones ---
    checkForUpdates: () => invoke<UpdateCheckResult>('check_for_updates'),

    // --- Ventana: opacidad funcional ---
    setOpacity: (opacity: number) => invoke('set_opacity', { value: opacity }),

    // --- Preferencias (comandos Rust verificados) ---
    getUserPrefs: () => invoke<UserPrefsDto>('get_user_prefs'),
    setUserPref: async (key: string, value: unknown) => {
      // Rust valida clave, tipo y rango antes de escribir. Los errores de
      // validación o persistencia se propagan al consumidor (no hay éxito falso).
      await invoke<boolean>('set_user_pref', { key, value })
      return { ok: true }
    },
    applyUiScale: async (scale: number) => {
      // Valida la escala. La persistencia es responsabilidad separada (setUserPref).
      await invoke<boolean>('apply_ui_scale', { value: scale })
      return { ok: true }
    },
    migrateLegacyPrefs: (patch: Record<string, unknown>) =>
      invoke<UserPrefsDto>('migrate_legacy_prefs', { patch }),

    // --- Hotkeys (F4.6.4): defaults heredados + personalizaciones persistidas.
    // Rust registra el atajo global para `toggleOverlay`, `toggleClickThrough` y
    // `streamerMode`; `practicePrev`/`practiceNext` solo persisten configuración
    // hasta que exista la ventana de práctica.
    getHotkeys: () => invoke<Record<string, string>>('get_hotkeys'),
    setHotkey: async (action: string, accelerator: string) => {
      // El contrato heredado usa `{ ok, error? }`; los fallos de validación,
      // registro o persistencia llegan como `ok: false` con su código real.
      return invoke<{ ok: boolean; error?: string }>('set_hotkey', {
        action,
        accelerator,
      })
    },

    // --- Eventos de atajos y práctica ---
    onPracticeCombo: (
      cb: (payload: { combo: Combo | null; index: number; total: number }) => void,
    ) => subscribeTauriEvent<{ combo: Combo | null; index: number; total: number }>('practice-combo', cb),
    // Eventos emitidos por los atajos reales registrados en Rust (F4.7.1).
    onHotkeyClickThrough: (cb: (isIgnoring: boolean) => void) =>
      subscribeTauriEvent<boolean>('hotkey-click-through', (isIgnoring) => cb(isIgnoring)),
    onHotkeyStreamer: (cb: () => void) =>
      subscribeTauriEvent<void>('hotkey-streamer-mode', () => cb()),

    // --- Actualizador: pendiente (plugin no instalado) ---
    onUpdateAvailable: unavailableEvent('onUpdateAvailable'),
    onUpdateDownloaded: unavailableEvent('onUpdateDownloaded'),
    startUpdateDownload: unavailableVoid('startUpdateDownload'),
    quitAndInstall: unavailableVoid('quitAndInstall'),
  }
}

/**
 * Evita el ruido de un rechazo por cada render: los `DesktopBridgeError` ya se
 * avisaron al invocarse y se registran una sola vez.
 */
function installRejectionGuard(): void {
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason instanceof DesktopBridgeError) event.preventDefault()
  })
}

export function detectDesktopBackend(): DesktopBackend {
  if (typeof window === 'undefined') return 'none'
  if (TAURI_MARKER in window) return 'tauri'
  if (window.electronAPI) return 'electron'
  return 'none'
}

/**
 * Instala el puente antes de montar React. Debe llamarse una única vez desde
 * `main.tsx`; los componentes no crean instancias propias.
 *
 * - Electron: no toca nada (el preload ya expuso `window.electronAPI`).
 * - Tauri: instala el adaptador si el preload de Electron no existe.
 * - Sin backend: avisa y no instala nada (la UI mostrará su estado de error).
 */
export function installDesktopBridge(): DesktopBackend {
  const backend = detectDesktopBackend()

  if (backend === 'electron') return backend

  if (backend === 'tauri') {
    if (!window.electronAPI) window.electronAPI = createTauriBridge()
    installRejectionGuard()
    return backend
  }

  console.error(
    '[desktop] no se detectó backend de escritorio (ni Electron ni Tauri); ' +
      'la UI no puede acceder al escritorio. Usa `npm run tauri dev`.',
  )
  return backend
}
