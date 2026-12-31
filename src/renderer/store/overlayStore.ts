import { create } from 'zustand'
import { getTranslation, Language } from '../locales'
import type { Combo } from '../types/combo'
import { CHARACTER_SLUGS, ROUTINE_ID } from '../types/combo'
import { pushToast } from './toastStore'
import { bannerPortrait } from '../utils/bannerAssets'
import { HUD_KEY, defaultHudConfig, parseHudConfig, type HudConfig } from '../hud/hudLayout'
import { pendingNewsEntries, pendingNewsNames, pendingNewsTotal } from '../../shared/pendingNews'
import { WINDOW_SIZES_KEY, parseWindowSizes, type WindowSize } from '../utils/windowSize'
import { appendRankSnapshot, readRankHistory, writeRankHistory } from '../utils/rankHistory'
import { REVIEW_KEY, dueIds, markReviewed, parseReviewState, removeReview, reviewSortKey, scheduleLearned, type ReviewState } from '../utils/reviewSchedule'
import { notifyIfBackground } from '../utils/systemNotify'

export type ThemeColor = 'dorado' | 'azul' | 'rojo' | 'verde'
/** Temas antiguos que se mapean a los nuevos al cargar preferencias. */
const LEGACY_THEME: Record<string, ThemeColor> = { rosa: 'dorado' }
export const normalizeTheme = (v: unknown): ThemeColor => LEGACY_THEME[v as string] ?? ((v as ThemeColor) in LEGACY_THEME || ['dorado', 'azul', 'rojo', 'verde'].includes(v as string) ? (v as ThemeColor) : 'rojo')

export interface FilterState {
  activeTags: string[]
  sort: 'default' | 'damage' | 'hits' | 'review'
  searchQuery: string
  showOnlyFavorites: boolean
  showOnlyLearned: boolean
  showOnlyDue?: boolean
  minDamage: number
  difficulty: '' | 'facil' | 'media' | 'dificil'
}

/** Estados de biblioteca que corresponden a los del backend Rust. */
export type SyncStatus =
  | 'not_loaded'
  | 'loading_cache'
  | 'loaded_cache'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'stale'

/** Datos reales informados por el backend o derivados de la caché local. */
export interface SyncInfo {
  state: string
  total: number
  nuevos: number
  pages: number
  characters: number
  truncated: boolean
  failed: string[]
  alreadyRunning: boolean
  lastSyncAt: number | null
  cachedCharacterCount: number
  combosAvailable: number
  /** Progreso real informado por el evento sync-progress (páginas procesadas). */
  currentPage: number
  maxPages: number
  currentUrl: string | null
}

const emptySyncInfo: SyncInfo = {
  state: 'not_loaded',
  total: 0,
  nuevos: 0,
  pages: 0,
  characters: 0,
  truncated: false,
  failed: [],
  alreadyRunning: false,
  lastSyncAt: null,
  cachedCharacterCount: 0,
  combosAvailable: 0,
  currentPage: 0,
  maxPages: 0,
  currentUrl: null,
}

/** Un único guard de sincronización para toda la app (incluye StrictMode). */
let syncInFlight = false

const SYNC_CACHE_TTL_MS = 24 * 60 * 60 * 1000

function mapSyncState(state: string, hasLocalData: boolean): SyncStatus {
  if (state === 'synced') return 'synced'
  if (state === 'stale' || state === 'syncing') return state
  if (state === 'error') return 'error'
  return hasLocalData ? 'loaded_cache' : 'not_loaded'
}

interface OverlayStore {
  selectedCharacter: string | null
  /** Último personaje abierto; sobrevive a "Volver" para que el selector siga en él. */
  lastViewedCharacter: string | null
  setCharacter: (name: string) => void
  // Modo del selector de personajes (Completo/Compacto): vive aquí para el botón de la barra superior
  selectorMode: 'fullscreen' | 'compact'
  setSelectorMode: (mode: 'fullscreen' | 'compact') => void
  clearCharacter: () => void
  loadRoutine: () => Promise<void>
  combos: Combo[]
  loading: boolean
  error: string | null
  fromCache: boolean
  fetchedAt: number | null
  loadCombos: (character: string) => Promise<void>
  refreshCombos: () => Promise<void>
  comboRefreshPage: number
  comboRefreshMax: number
  isEditingLayout: boolean
  toggleEditingLayout: () => void
  filters: FilterState
  setFilter: (patch: Partial<FilterState>) => void
  toggleTag: (tag: string) => void
  clearFilters: () => void
  filteredCombos: () => Combo[]
  favoriteIds: Set<string>
  loadFavorites: () => Promise<void>
  isFavorite: (id: string) => boolean
  toggleFavorite: (id: string) => Promise<void>
  learnedIds: Set<string>
  /** Repaso espaciado de combos aprendidos (persistido en REVIEW_KEY). */
  reviewState: ReviewState
  /** Marca como repasado hoy el combo: sube su nivel y fija el siguiente repaso. */
  markReviewed: (id: string) => void
  isLearned: (id: string) => boolean
  toggleLearned: (id: string) => Promise<void>
  opacity: number
  setOpacity: (v: number) => void
  recentCombos: Combo[]
  showOnlyRecent: boolean
  setShowOnlyRecent: (val: boolean) => void
  addRecentCombo: (combo: Combo) => void
  isFocusMode: boolean
  toggleFocusMode: () => void
  themeColor: ThemeColor
  setThemeColor: (color: ThemeColor) => void
  dynamicCharacters: Record<string, string> | null
  loadDynamicCharacters: () => Promise<void>
  language: Language
  setLanguage: (lang: Language) => void
  t: (path: string, params?: Record<string, string | number>) => string
  isClickThrough: boolean
  toggleClickThrough: () => void
  setClickThrough: (val: boolean) => void
  /** Carga las preferencias (tema, idioma, recientes, ficha de rango) desde el main. */
  initPrefs: () => Promise<void>
  /** Estado visual de la biblioteca de combos (F4.6.9). */
  syncStatus: SyncStatus
  syncInfo: SyncInfo
  /** Sincroniza una sola vez; los clics repetidos no lanzan descargas. */
  syncLibrary: () => Promise<void>
  /** Actualiza el progreso real recibido desde el evento sync-progress. */
  setSyncProgress: (done: number, total: number, current: string | null) => void
  /** Refresca fecha/cantidades desde la caché local sin tocar la red. */
  refreshSyncStatus: () => Promise<void>
  /** Escala global de la UI: 0.9 | 1 | 1.25 */
  uiScale: number
  setUiScale: (scale: number) => void
  /** URL del fondo propio del banner (o vacío si no se eligió). */
  customBannerUrl: string
  setCustomBannerUrl: (url: string) => void
  /** F4.19-B: fija la imagen propia solo en memoria (la persiste Rust aparte). */
  setCustomBannerUrlLocal: (url: string) => void
  /** F4.19-B: retrato propio del jugador (o vacío si no se eligió). */
  customPortraitUrl: string
  setCustomPortraitUrl: (url: string) => void
  /** Botones de acción de las tarjetas siempre visibles (vs. hover). */
  alwaysShowActions: boolean
  setAlwaysShowActions: (v: boolean) => void
  /** Abrir en la última vista al arrancar. */
  restoreLastView: boolean
  setRestoreLastView: (v: boolean) => void
  /** Fondo negro puro (OLED) para juego nocturno. */
  oled: boolean
  setOled: (v: boolean) => void
  /** Lista en modo compacto (una línea por combo). */
  compactList: boolean
  setCompactList: (v: boolean) => void
  /** Sonido sutil al marcar un combo como aprendido. */
  soundFeedback: boolean
  setSoundFeedback: (v: boolean) => void
  /** Buscador global (Ctrl+F) abierto. */
  showGlobalSearch: boolean
  setShowGlobalSearch: (v: boolean) => void
  /** F4.24-F4.29: herramienta activa en lugar del navegador de combos. */
  activeView: 'combos' | 'framedata' | 'punishment' | 'matchup' | 'voice'
  setActiveView: (v: 'combos' | 'framedata' | 'punishment' | 'matchup' | 'voice') => void
  /** F4.28: disposición modular del HUD (clave propia versionada). */
  hudConfig: HudConfig
  setHudConfig: (config: HudConfig) => void
  showHudSettings: boolean
  setShowHudSettings: (v: boolean) => void
  isCompactMode: boolean
  setCompactMode: (compact: boolean) => void
  /** Tamaños guardados (completo y compacto), en píxeles lógicos. */
  windowSizes: { full: WindowSize; compact: WindowSize }
  saveWindowSize: () => Promise<WindowSize>
  isTournamentMode: boolean
  toggleTournamentMode: () => void
  isStreamerMode: boolean
  toggleStreamerMode: () => void
  tekkenId: string
  setTekkenId: (id: string) => void
  rankData: any | null
  setRankData: (data: any) => void
  incrementWin: () => void
  incrementLoss: () => void
  resetSession: () => void
}

const defaultFilters: FilterState = { activeTags: [], sort: 'default', searchQuery: '', showOnlyFavorites: false, showOnlyLearned: false, showOnlyDue: false, minDamage: 0, difficulty: '' }
/** El tema es una paleta completa (acento + fondo) definida en globals.css. */
const applyTheme = (color: ThemeColor) => { document.documentElement.dataset.theme = color }
/** Escala global de la UI: se aplica con el zoom nativo de Chromium vía IPC. */
/** Rango visible definido por la UI (0.9 = 90%, 1.25 = 125%). */
// shortcut: escala fija al 100 % (selector retirado; el zoom guardado al 125 % se ignora), reactivar si vuelve el selector
const normalizeUiScale = (_scale: number): number => 1

/**
 * Aplica el zoom real al documento. `style.zoom` es el
 * mecanismo de Chromium/WebView2 ya disponible: no crea una segunda escala CSS
 * ni modifica tamaños individuales de componentes.
 * La persistencia de `uiScale` es responsabilidad de `setUiScale` mediante `persistPreference`.
 */
const applyUiScale = (scale: number): void => {
  const value = normalizeUiScale(scale)
  window.electronAPI
    .applyUiScale(value)
    .then(() => {
      document.documentElement.style.zoom = String(value)
    })
    .catch((error: unknown) => console.error('[prefs] no se pudo aplicar la escala UI:', error))
}

/**
 * Persistencia optimista con reversión segura (F4.6.7).
 *
 * Guarda el valor anterior, aplica el nuevo de forma provisional y, si Rust
 * rechaza la escritura, solo revierte cuando el estado sigue siendo exactamente
 * el valor optimista. Así un cambio más reciente no se sobrescribe por un fallo
 * tardío de una operación anterior. El error se registra, nunca se silencia.
 */
function persistPreference<T>(
  key: string,
  value: T,
  read: () => T,
  write: (value: T) => void,
): void {
  const previous = read()
  write(value)
  window.electronAPI.setUserPref(key, value).catch((error: unknown) => {
    if (Object.is(read(), value)) write(previous)
    console.error(`[prefs] no se pudo persistir "${key}":`, error)
  })
}

/** Claves legacy de localStorage que migraron al proceso main (user-prefs). */
const LEGACY_KEYS = ['t8_theme', 't8_lang', 't8_tekken_id', 't8_recent_combos', 't8_rank_data'] as const

function readLegacyPrefs(): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  try {
    const theme = localStorage.getItem('t8_theme'); if (theme) patch.theme = theme
    const lang = localStorage.getItem('t8_lang'); if (lang) patch.language = lang
    const tekkenId = localStorage.getItem('t8_tekken_id'); if (tekkenId) patch.tekkenId = tekkenId
    const recent = localStorage.getItem('t8_recent_combos'); if (recent) patch.recentCombos = JSON.parse(recent)
    const rank = localStorage.getItem('t8_rank_data'); if (rank) patch.rankData = JSON.parse(rank)
  } catch { /* valores corruptos se ignoran */ }
  return patch
}

/** Identificador especial de la vista "Mi rutina" (favoritos de todos). */
export const useOverlayStore = create<OverlayStore>((set, get) => {
  return {
    selectorMode: 'fullscreen', setSelectorMode: (mode) => set({ selectorMode: mode }),
    selectedCharacter: null, lastViewedCharacter: null, setCharacter: (name) => {
      // La navegación ya ocurrió: no hay estado local que revertir con seguridad.
      window.electronAPI.setUserPref('lastCharacter', name).catch((error: unknown) => {
        console.error('[prefs] no se pudo persistir "lastCharacter":', error)
      })
      if (name === ROUTINE_ID) { set({ selectedCharacter: ROUTINE_ID, lastViewedCharacter: name, combos: [], error: null, filters: defaultFilters, showOnlyRecent: false }); get().loadRoutine(); return }
      set({ selectedCharacter: name, lastViewedCharacter: name, combos: [], error: null, filters: defaultFilters, showOnlyRecent: false }); get().loadCombos(name)
    }, clearCharacter: () => set({ selectedCharacter: null, combos: [], error: null, showOnlyRecent: false }),
    combos: [], loading: false, error: null, fromCache: false, fetchedAt: null,
    loadCombos: async (character) => {
      // Protección contra respuestas asíncronas obsoletas:
      // Si el personaje seleccionado cambió desde que empezó esta carga, la ignoramos.
      if (get().selectedCharacter !== character) return;
      set({ loading: true, error: null })
      try {
        const result = await window.electronAPI.fetchCombos(character);
        const learned = await window.electronAPI.getLearnedCombos();
        set({ combos: result.combos, learnedIds: new Set(learned), fromCache: result.fromCache, fetchedAt: result.fetchedAt ?? Date.now(), loading: false })
        if (result.nuevos && result.nuevos > 0) {
          pushToast(
            getTranslation(get().language, 'toasts.new_combos', { n: result.nuevos, char: character }),
            'info',
            8000,
            [bannerPortrait(character)].filter(Boolean) as string[],
            () => { get().setCharacter(character) },
          )
        }
      }
      catch (err) {
        console.error('[loadCombos] error:', err);
        set({ error: (err as Error).message, loading: false })
      }
    },
    refreshCombos: async () => {
      const char = get().selectedCharacter
      if (!char) return
      if (char === ROUTINE_ID) { await get().loadRoutine(); return }
      const slug = CHARACTER_SLUGS[char] ?? get().dynamicCharacters?.[char]
      if (!slug) { pushToast(`No se encontró la página de combos de ${char}.`, 'error'); return }
      // Si falla la descarga, la caché anterior se conserva y la lista sigue visible.
      let total: number
      const unsubProgress = window.electronAPI.onComboRefreshProgress((p) => {
        if (p.character === char) set({ comboRefreshPage: p.page, comboRefreshMax: p.maxPages })
      })
      try {
        total = await window.electronAPI.refreshCharacterCombos(char, slug)
      } catch (err) {
        pushToast(String((err as Error)?.message ?? err), 'error', 8000)
        return
      } finally {
        unsubProgress()
        set({ comboRefreshPage: 0, comboRefreshMax: 0 })
      }
      const before = get().combos.length
      await get().loadCombos(char)
      // Aproximación: diferencia de cantidad frente a la lista previa (no compara identidades).
      const added = Math.max(0, get().combos.length - before)
      pushToast(getTranslation(get().language, 'toasts.combos_reloaded', { char, n: total }), 'ok', 5000)
      if (added > 0) pushToast(getTranslation(get().language, 'toasts.combos_reloaded_new', { n: added }), 'info', 5000)
    },

    /** "Mi rutina": favoritos de todos los personajes cacheados, con separadores. */
    loadRoutine: async () => {
      set({ loading: true, error: null })
      try {
        const combos = await window.electronAPI.getRoutineCombos()
        set({ combos, loading: false, fromCache: true, fetchedAt: Date.now() })
      } catch (err) {
        set({ error: (err as Error).message, loading: false })
      }
    },

    isEditingLayout: false,
    toggleEditingLayout: () => set((s) => ({ isEditingLayout: !s.isEditingLayout })),

    tekkenId: '',
    setTekkenId: (id) => { persistPreference('tekkenId', id, () => get().tekkenId, (v) => set({ tekkenId: v })) },
    rankData: null,
    setRankData: (data) => {
      persistPreference('rankData', data, () => get().rankData, (v) => set({ rankData: v }))
      if (data) writeRankHistory(appendRankSnapshot(readRankHistory(), data, new Date().toISOString().slice(0, 10)))
    },
    incrementWin: () => {
        const previous = get().rankData;
        if (!previous) return;
        const newData = { ...previous, wins: (previous.wins || 0) + 1 };
        persistPreference('rankData', newData, () => get().rankData, (v) => set({ rankData: v }));
    },
    incrementLoss: () => {
        const previous = get().rankData;
        if (!previous) return;
        const newData = { ...previous, losses: (previous.losses || 0) + 1 };
        persistPreference('rankData', newData, () => get().rankData, (v) => set({ rankData: v }));
    },
    resetSession: () => {
        const previous = get().rankData;
        if (!previous) return;
        const newData = { ...previous, wins: 0, losses: 0 };
        persistPreference('rankData', newData, () => get().rankData, (v) => set({ rankData: v }));
    },

    filters: defaultFilters, setFilter: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })), toggleTag: (tag) => set((s) => { const active = s.filters.activeTags; const next = active.includes(tag) ? active.filter((t) => t !== tag) : [...active, tag]; return { filters: { ...s.filters, activeTags: next } } }), clearFilters: () => set({ filters: defaultFilters }),
    filteredCombos: () => {
      const { combos, filters, favoriteIds, learnedIds, showOnlyRecent, recentCombos } = get()
      let result: Combo[] = showOnlyRecent ? [...recentCombos] : [...combos]
      if (filters.searchQuery.trim()) { const q = filters.searchQuery.toLowerCase(); result = result.filter(c => c.notation.toLowerCase().includes(q) || c.tags.some(t => t.toLowerCase().includes(q)) || c.creator?.toLowerCase().includes(q) || c.customNote?.toLowerCase().includes(q)) }
      if (filters.showOnlyFavorites) result = result.filter(c => favoriteIds.has(c.id))
      if (filters.showOnlyLearned) result = result.filter(c => learnedIds.has(c.id))
      if (filters.showOnlyDue) { const due = new Set(dueIds(get().reviewState, Date.now())); result = result.filter(c => due.has(c.id)) }
      if (filters.minDamage > 0) result = result.filter(c => (c.damage ?? 0) >= filters.minDamage)
      if (filters.difficulty) result = result.filter(c => c.difficulty === filters.difficulty)
      if (filters.activeTags.length > 0) result = result.filter(c => filters.activeTags.every(t => c.tags.includes(t)))
      if (filters.sort === 'damage') result.sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0))
      else if (filters.sort === 'hits') result.sort((a, b) => (b.hits ?? 0) - (a.hits ?? 0))
      else if (filters.sort === 'review') { const rs = get().reviewState; result.sort((a, b) => reviewSortKey(rs, a.id) - reviewSortKey(rs, b.id)) }
      return result
    },
    favoriteIds: new Set(),
    reviewState: parseReviewState(typeof localStorage === 'undefined' ? null : localStorage.getItem(REVIEW_KEY)),
    markReviewed: (id) => { const next = markReviewed(get().reviewState, id, Date.now()); try { localStorage.setItem(REVIEW_KEY, JSON.stringify(next)) } catch { /* sin persistencia */ } set({ reviewState: next }) },
    loadFavorites: async () => { const favs = await window.electronAPI.getFavorites(); set({ favoriteIds: new Set(favs) }) },
    isFavorite: (id) => get().favoriteIds.has(id),
    toggleFavorite: async (id) => { const added = await window.electronAPI.toggleFavorite(id); set(state => { const next = new Set(state.favoriteIds); if (added) next.add(id); else next.delete(id); return { favoriteIds: next } }) },
    learnedIds: new Set(),
    isLearned: (id) => get().learnedIds.has(id),
    toggleLearned: async (id) => { const learned = await window.electronAPI.toggleLearned(id); set(state => { const next = new Set(state.learnedIds); if (learned) next.add(id); else next.delete(id); const review = learned ? scheduleLearned(state.reviewState, id, Date.now()) : removeReview(state.reviewState, id); try { localStorage.setItem(REVIEW_KEY, JSON.stringify(review)) } catch { /* sin persistencia */ } return { learnedIds: next, reviewState: review } }) },
    opacity: 1, setOpacity: (v) => { set({ opacity: v }); window.electronAPI.setOpacity(v) },
    recentCombos: [], showOnlyRecent: false, setShowOnlyRecent: (val) => set({ showOnlyRecent: val }), addRecentCombo: (combo) => { const previous = get().recentCombos; const filtered = previous.filter(c => c.id !== combo.id); const newRecent = [combo, ...filtered].slice(0, 10); persistPreference('recentCombos', newRecent, () => get().recentCombos, (v) => set({ recentCombos: v })) },
    isFocusMode: false, toggleFocusMode: () => set((s) => ({ isFocusMode: !s.isFocusMode })), themeColor: 'rojo', setThemeColor: (color) => { persistPreference('theme', color, () => get().themeColor, (v) => { applyTheme(v); set({ themeColor: v }) }) }, dynamicCharacters: null, loadDynamicCharacters: async () => { try { const chars = await window.electronAPI.getDynamicCharacters(); if (chars && Object.keys(chars).length > 0) set({ dynamicCharacters: chars }) } catch (e) {} }, language: 'es' as Language, setLanguage: (lang) => { persistPreference('language', lang, () => get().language, (v) => set({ language: v, t: (path, params) => getTranslation(v, path, params) })) }, t: (path, params) => getTranslation(get().language, path, params),

    isClickThrough: false,
    toggleClickThrough: () => { window.electronAPI.toggleClickThrough() },
    setClickThrough: (val: boolean) => set({ isClickThrough: val }),

    // Modo completo/compacto: cada uno aplica su tamaño guardado (ver `saveWindowSize`)
    isCompactMode: false,
    setCompactMode: (compact: boolean) => {
      set({ isCompactMode: compact })
      const size = get().windowSizes[compact ? 'compact' : 'full']
      window.electronAPI.setMainWindowSize(size.width, size.height)
    },
    windowSizes: parseWindowSizes(localStorage.getItem(WINDOW_SIZES_KEY)),
    // Guarda el tamaño actual de la ventana como tamaño del modo activo
    saveWindowSize: async () => {
      const [width, height] = await window.electronAPI.getMainWindowSize()
      const slot = get().isCompactMode ? 'compact' : 'full'
      const next = parseWindowSizes(JSON.stringify({ ...get().windowSizes, [slot]: { width: Math.round(width), height: Math.round(height) } }))
      try { localStorage.setItem(WINDOW_SIZES_KEY, JSON.stringify(next)) } catch (error) { console.error('[windowSize] no se pudo guardar el tamaño:', error) }
      set({ windowSizes: next })
      return next[slot]
    },
    isTournamentMode: false, toggleTournamentMode: () => set((s) => ({ isTournamentMode: !s.isTournamentMode })),
    isStreamerMode: false, toggleStreamerMode: () => set((s) => ({ isStreamerMode: !s.isStreamerMode })),
  uiScale: 1,
  customBannerUrl: '',
  setCustomBannerUrl: (url) => { persistPreference('customBannerUrl', url, () => get().customBannerUrl, (v) => set({ customBannerUrl: v })) },
  // F4.19-B: las imágenes propias se guardan en un archivo aparte (Rust), así que
  // aquí solo se actualiza el estado: nunca se escriben data URLs en user-prefs.
  setCustomBannerUrlLocal: (url) => set({ customBannerUrl: url }),
  customPortraitUrl: '',
  setCustomPortraitUrl: (url) => set({ customPortraitUrl: url }),
  alwaysShowActions: false,
  setAlwaysShowActions: (v) => { persistPreference('alwaysShowActions', v, () => get().alwaysShowActions, (value) => set({ alwaysShowActions: value })) },
  restoreLastView: true,
  comboRefreshPage: 0,
  comboRefreshMax: 0,
  setRestoreLastView: (v) => { persistPreference('restoreLastView', v, () => get().restoreLastView, (value) => set({ restoreLastView: value })) },
  oled: false,
  setOled: (v) => { persistPreference('oled', v, () => get().oled, (value) => { set({ oled: value }); document.documentElement.classList.toggle('oled', value) }) },
  compactList: false,
  setCompactList: (v) => { persistPreference('compactList', v, () => get().compactList, (value) => set({ compactList: value })) },
  soundFeedback: false,
  setSoundFeedback: (v) => { persistPreference('soundFeedback', v, () => get().soundFeedback, (value) => set({ soundFeedback: value })) },
  showGlobalSearch: false,
  setShowGlobalSearch: (v) => set({ showGlobalSearch: v }),
  // F4.24/F4.25: estado de vista puro; no se persiste ni toca el perfil.
  activeView: 'combos',
  setActiveView: (v) => set({ activeView: v }),
  // F4.28: el HUD se carga al crear el store y se guarda en su propia clave.
  hudConfig: (() => { try { return parseHudConfig(localStorage.getItem(HUD_KEY)) } catch { return defaultHudConfig() } })(),
  setHudConfig: (config) => {
    set({ hudConfig: config })
    try {
      localStorage.setItem(HUD_KEY, JSON.stringify(config))
    } catch (error) {
      console.error('[hud] no se pudo guardar la disposición:', error)
    }
  },
  showHudSettings: false,
  setShowHudSettings: (v) => set({ showHudSettings: v }),
  setUiScale: (scale) => { const value = normalizeUiScale(scale); applyUiScale(value); persistPreference('uiScale', value, () => get().uiScale, (v) => set({ uiScale: v })) },

  // --- Estado de sincronización de la biblioteca (F4.6.9) ---
  syncStatus: 'not_loaded',
  syncInfo: emptySyncInfo,

  setSyncProgress: (done, total, current) => {
    // Un evento de progreso nunca cambia el estado terminal: solo informa.
    if (get().syncStatus !== 'syncing') return
    set((state) => ({
      syncInfo: {
        ...state.syncInfo,
        // Monotónico: los eventos atrasados no hacen retroceder el progreso.
        currentPage: Math.max(state.syncInfo.currentPage, done),
        pages: Math.max(state.syncInfo.pages, done),
        maxPages: total > 0 ? total : state.syncInfo.maxPages,
        currentUrl: current ?? state.syncInfo.currentUrl,
      },
    }))
  },

  refreshSyncStatus: async () => {
    try {
      const freshness = await window.electronAPI.getCacheFreshness()
      const values = Object.values(freshness)
      const last = values.length > 0 ? Math.max(...values) : null
      const stale = last !== null && Date.now() - last > SYNC_CACHE_TTL_MS
      set((state) => ({
        syncInfo: {
          ...state.syncInfo,
          lastSyncAt: last,
          cachedCharacterCount: values.length,
          combosAvailable: state.combos.length,
        },
        // No sobrescriban el resultado de una sincronización real ni un error.
        syncStatus: ['syncing', 'synced', 'stale', 'error', 'offline'].includes(state.syncStatus)
          ? state.syncStatus
          : values.length === 0
            ? 'not_loaded'
            : stale
              ? 'stale'
              : 'loaded_cache',
      }))
    } catch (error) {
      console.error('[sync] no se pudo leer el estado de la caché:', error)
    }
  },

  syncLibrary: async () => {
    if (syncInFlight) return
    syncInFlight = true
    set((state) => ({
      syncStatus: 'syncing',
      syncInfo: {
        ...state.syncInfo,
        state: 'syncing',
        alreadyRunning: false,
        failed: [],
        truncated: false,
        total: 0,
        nuevos: 0,
        pages: 0,
        characters: 0,
        currentPage: 0,
        maxPages: 0,
        currentUrl: null,
      },
    }))

    try {
      const result = await window.electronAPI.syncAllCharacters()
      if (result.alreadyRunning) {
        set((state) => ({
          syncStatus: 'syncing',
          syncInfo: { ...state.syncInfo, state: 'syncing', alreadyRunning: true },
        }))
        return
      }

      const state = mapSyncState(result.state ?? '', get().syncInfo.cachedCharacterCount > 0)
      const finalStatus = result.truncated ? 'stale' : state
      set({
        syncStatus: finalStatus,
        syncInfo: {
          state: result.state ?? '',
          total: result.total ?? 0,
          nuevos: result.nuevos ?? 0,
          pages: result.pages ?? 0,
          characters: result.characters ?? 0,
          truncated: result.truncated ?? false,
          failed: result.failed ?? [],
          alreadyRunning: false,
          lastSyncAt: get().syncInfo.lastSyncAt,
          cachedCharacterCount: get().syncInfo.cachedCharacterCount,
          combosAvailable: get().combos.length,
          currentPage: result.pages ?? 0,
          maxPages: 0,
          currentUrl: null,
        },
      })

      if (finalStatus === 'synced' && result.nuevos > 0) {
        notifyIfBackground(get().t('notify.sync_title'), get().t('notify.sync_body', { n: result.nuevos }))
        const character = get().selectedCharacter
        if (character) await get().loadCombos(character)
      }
      await get().refreshSyncStatus()
    } catch (error) {
      const detail = String(error)
      const offline =
        detail.includes('NETWORK_TIMEOUT') ||
        detail.includes('CONNECT_FAILED') ||
        detail.includes('NETWORK_ERROR')
      console.error('[sync] error de sincronización:', error)
      set((current) => ({
        syncStatus: offline ? 'offline' : 'error',
        syncInfo: {
          ...current.syncInfo,
          state: offline ? 'offline' : 'error',
          failed: [detail],
          alreadyRunning: false,
        },
      }))
    } finally {
      syncInFlight = false
    }
  },

  /**
   * Carga las preferencias desde el proceso main. Si todavía hay valores en
   * las claves legacy de localStorage, los migra primero y limpia esas claves.
   */
  initPrefs: async () => {
    try {
      const legacy = readLegacyPrefs()
      let prefs: Record<string, any>
      if (Object.keys(legacy).length > 0) {
        prefs = await window.electronAPI.migrateLegacyPrefs(legacy)
        for (const key of LEGACY_KEYS) localStorage.removeItem(key)
      } else {
        prefs = await window.electronAPI.getUserPrefs()
      }
      const theme = normalizeTheme(prefs.theme)
      applyTheme(theme)
      set({
        themeColor: theme,
        language: (prefs.language as Language) || 'es',
        tekkenId: prefs.tekkenId || '',
        recentCombos: Array.isArray(prefs.recentCombos) ? prefs.recentCombos : [],
        rankData: prefs.rankData ?? null,
        uiScale: Math.min(typeof prefs.uiScale === 'number' ? prefs.uiScale : 1, 1.25),
        customBannerUrl: prefs.customBannerUrl || '',
        alwaysShowActions: !!prefs.alwaysShowActions,
        restoreLastView: prefs.restoreLastView !== false,
        oled: !!prefs.oled,
        compactList: !!prefs.compactList,
        soundFeedback: !!prefs.soundFeedback,
      })
      document.documentElement.classList.toggle('oled', !!prefs.oled)
      applyUiScale(normalizeUiScale(typeof prefs.uiScale === 'number' ? prefs.uiScale : 1))
      // F4.19-B: imágenes propias guardadas por Rust en archivos aparte.
      try {
        const [banner, portrait] = await Promise.all([
          window.electronAPI.getCustomImage('banner'),
          window.electronAPI.getCustomImage('portrait'),
        ])
        set({ customBannerUrl: banner || '', customPortraitUrl: portrait || '' })
      } catch (error) {
        console.error('[initPrefs] no se pudieron cargar las imágenes propias:', error)
      }
      // Siempre arranca en el selector de personajes (no se restaura el último personaje)
      // y en tamaño completo, con el tamaño guardado por el usuario.
      get().setCompactMode(false)
      // Aviso agregado de combos nuevos detectados en el Sync y aún sin revisar.
      // M1-A: el backend entrega `pendingNews` y lo marca consumido en la misma
      // llamada; los conteos a 0 no vuelven a avisar en el siguiente arranque.
      try {
        const news = await window.electronAPI.getPendingNews()
        const entries = pendingNewsEntries(news)
        if (entries.length > 0) {
          const count = pendingNewsTotal(entries)
          const names = pendingNewsNames(entries)
          // Retratos de los primeros personajes con noticias
          const portraits = entries
            .slice(0, 3)
            .map((entry) => bannerPortrait(entry.character))
            .filter(Boolean) as string[]
          pushToast(
            getTranslation(get().language, 'toasts.pending_news', { count, names }),
            'info',
            12000,
            portraits,
            // Clic → abre el primer personaje con noticias; si su caché expiró,
            // el propio fetch re-sincroniza y muestra los nuevos con badge
            () => { const first = entries[0]?.character; if (first) get().setCharacter(first) },
          )
        }
      } catch { /* sin aviso si falla */ }
    } catch (e) {
      console.error('[initPrefs] no se pudieron cargar las preferencias:', e)
    }
  },
  }
})
