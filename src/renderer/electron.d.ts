import type { Combo, FetchResult } from './types/combo'

/** V3.10: resultado de la comprobación manual de actualizaciones. */
export interface UpdateCheckResult {
  /** "up_to_date" | "update_available" | "error" */
  status: 'up_to_date' | 'update_available' | 'error'
  /** Versión instalada actualmente. */
  current: string
  /** Última versión publicada en GitHub, si la consulta tuvo éxito. */
  latest?: string
  /** URL de la página de releases para descarga manual. */
  url?: string
  /** Mensaje de error cuando status == "error". */
  message?: string
}

/** F4.21-B: identidad pública de Discord expuesta al renderer. */
export interface DiscordIdentity {
  userId: string
  username: string
  avatarUrl: string | null
}

/**
 * Estructura real de `user-prefs.json`, derivada de `UserPrefs` en models.rs.
 * El índice abierto permite conservar claves futuras/desconocidas que Rust no
 * elimina al actualizar una preferencia individual.
 */
export interface UserPrefsDto {
  theme: string
  language: string
  tekkenId: string
  recentCombos: Combo[]
  rankData: Record<string, unknown> | null
  uiScale: number
  hotkeys: Record<string, string>
  customBannerUrl: string
  practicePosition: 'top' | 'bottom'
  discordClientId: string
  discoveredCharacters: Record<string, string>
  practiceMini: boolean
  practiceMiniPos: { x: number; y: number }
  onboarded: boolean
  lastCharacter: string
  restoreLastView: boolean
  alwaysShowActions: boolean
  oled: boolean
  compactList: boolean
  soundFeedback: boolean
  practiceStats: { lastDate?: string; streak?: number; todaySeconds?: number }
  [key: string]: unknown
}

declare global {
  interface Window {
    electronAPI: {
      fetchCombos: (character: string) => Promise<FetchResult>
      getDynamicCharacters: () => Promise<Record<string, string>>
      clearCache: (character?: string) => Promise<boolean>
      refreshCharacterCombos: (character: string, slug: string) => Promise<number>
      onComboRefreshProgress: (cb: (p: { character: string; page: number; maxPages: number }) => void) => () => void
      syncAllCharacters: () => Promise<{
        total: number
        nuevos: number
        failed: string[]
        alreadyRunning?: boolean
        state?: string
        pages?: number
        characters?: number
        truncated?: boolean
      }>
      onSyncProgress: (cb: (p: any) => void) => () => void
      onNewCharactersFound: (cb: (p: { names: string[] }) => void) => () => void
      getRoutineCombos: () => Promise<Combo[]>
      getGlobalCombos: (query: string) => Promise<Array<{ character: string; combo: Combo }>>
      getCacheFreshness: () => Promise<Record<string, number>>
      listBackups: () => Promise<Array<{ file: string; mtimeMs: number; size: number }>>
      restoreBackup: (file: string) => Promise<{ ok: boolean; error?: string }>
      onSyncInProgress: (cb: () => void) => () => void
      getMasteryProgress: () => Promise<Record<string, { learned: number; total: number }>>
      getPendingNews: () => Promise<Record<string, number>>
      pickBannerImage: () => Promise<{ ok: boolean; url?: string; error?: string }>
      togglePracticePosition: () => Promise<{ ok: boolean; position: 'top' | 'bottom' }>
      getSharePortrait: (name: string) => Promise<{ url: string | null }>

      getDiscordStatus: () => Promise<'disabled' | 'not-running' | 'connected'>
      setDiscordClientId: (clientId: string) => Promise<{ ok: boolean; status: string }>
      /** F4.21-B: identidad pública de la sesión de Discord (nunca tokens). */
      getDiscordIdentity: () => Promise<DiscordIdentity | null>
      startDiscordLogin: () => Promise<DiscordIdentity>
      disconnectDiscord: () => Promise<{ ok: boolean }>
      /** F4.35: registra un evento técnico del diagnóstico de micrófono. */
      micDiagnostic: (event: string, detail: string) => void
      /** F4.36: reinicia la denegación guardada de micrófono para el origen propio. */
      micPermissionReset: (origin: string) => Promise<void>

      toggleClickThrough: () => void
      setClickThroughHover: (safe: boolean) => void
      setClickThroughSafeHeight: (height: number) => void
      getTekkenStatus: () => Promise<boolean>
      onTekkenStatus: (cb: (running: boolean) => void) => () => void
      setOpacity: (opacity: number) => void
      closeWindow: () => void
      minimizeWindow: () => void
      /** Ajusta la ventana principal al tamaño lógico indicado (validado en Rust). */
      setMainWindowSize: (width: number, height: number) => void
      /** Tamaño lógico actual de la ventana principal. */
      getMainWindowSize: () => Promise<[number, number]>
      /** Partidas recientes de ewgf.gg con la clave del propio usuario. Rechaza con un código EWGF_*. */
      fetchEwgfBattles: (tekkenId: string, apiKey: string) => Promise<unknown>
      fetchEwgfProfile: (playerCode: string, apiKey: string) => Promise<unknown>
      /** Solo Tauri: arrastra la ventana actual (Electron usa `-webkit-app-region`). */
      startWindowDrag?: () => void

      getFavorites: () => Promise<string[]>
      toggleFavorite: (id: string) => Promise<boolean>
      toggleLearned: (id: string) => Promise<boolean>
      getLearnedCombos: () => Promise<string[]>
      /**
       * F7.4.1-D1: Tauri (`Result<(), String>`) resuelve `null` en éxito y
       * rechaza en error; Electron heredado resuelve `{ ok: boolean }`.
       */
      saveCustomNote: (comboId: string, note: string) => Promise<{ ok: boolean } | null | void>
      /** F4.19-B: imagen propia persistente del perfil (`banner` | `portrait`). */
      saveCustomImage: (slot: 'banner' | 'portrait', dataUrl: string) => Promise<{ ok: boolean }>
      getCustomImage: (slot: 'banner' | 'portrait') => Promise<string | null>
      clearCustomImage: (slot: 'banner' | 'portrait') => Promise<{ ok: boolean }>
      exportProfile: () => Promise<{ ok: boolean; error?: string }>
      importProfile: () => Promise<{ ok: boolean; error?: string }>
      openPractice: (combo: Combo) => void
      closePractice: () => void
      getPendingPracticeCombo: () => Promise<{ combo: Combo | null; index: number; total: number }>
      practiceNavigate: (dir: 1 | -1) => void
      getPracticeMini: () => Promise<boolean>
      togglePracticeMini: () => void
      onPracticeMini: (cb: (mini: boolean) => void) => () => void
      onGamepadState: (cb: (state: import('./utils/gamepadPad').GamepadState) => void) => () => void
      getPracticeStats: () => Promise<{ todaySeconds: number; streak: number }>
      practiceHeartbeat: () => void

      openVideo: (url: string) => void
      closeVideo: () => void
      getPendingVideo: () => Promise<string | null>
      onVideoUrl: (cb: (url: string) => void) => () => void
      openExternal: (url: string) => void

      getAutoLaunch: () => Promise<boolean>
      setAutoLaunch: (enable: boolean) => Promise<boolean>

      getUserPrefs: () => Promise<UserPrefsDto>
      setUserPref: (key: string, value: unknown) => Promise<{ ok: boolean }>
      applyUiScale: (scale: number) => Promise<{ ok: boolean }>
      migrateLegacyPrefs: (patch: Record<string, unknown>) => Promise<Record<string, any>>

      getHotkeys: () => Promise<Record<string, string>>
      setHotkey: (action: string, accelerator: string) => Promise<{ ok: boolean; error?: string }>

      onPracticeCombo: (cb: (payload: { combo: Combo | null; index: number; total: number }) => void) => () => void
      onHotkeyClickThrough: (cb: (isIgnoring: boolean) => void) => () => void
      onHotkeyStreamer: (cb: () => void) => () => void

      onUpdateAvailable: (cb: (info: any) => void) => () => void
      onUpdateDownloaded: (cb: () => void) => () => void
      startUpdateDownload: () => void
      quitAndInstall: () => void
      /** V3.10: comprobación manual de actualizaciones (sin descarga automática). */
      checkForUpdates?: () => Promise<UpdateCheckResult>
    }
  }
}

export {}
