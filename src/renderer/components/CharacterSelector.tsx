import { useState, useEffect, useRef, type ReactNode } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { cacheAgeLabel } from '../utils/cacheAge'
import { CHARACTER_SLUGS, ROUTINE_ID, normalizeCharName } from '../types/combo'
import type { CharacterMeta, ComboProgress } from '../types/characterMeta'
import { generateProgressCard } from '../utils/shareCard'
import Modal from './ui/Modal'
import { pushToast } from '../store/toastStore'
import Icon from './ui/Icon'
import ModuleHeader from './ui/ModuleHeader'
import CharacterPortrait from './CharacterPortrait'
import { fighterMeta, logoImage } from '../utils/fighterData'
import CharacterMetaCard from './CharacterMetaCard'
import RosterGrid from './RosterGrid'

// Frescura del caché: verde <24 h, ámbar <72 h, rojo si más viejo
function freshnessDot(fetchedAt: number | undefined, t: (path: string) => string): { color: string; title: string } | null {
  if (!fetchedAt) return null
  const ageH = (Date.now() - fetchedAt) / 3600000
  const age = cacheAgeLabel(Date.now() - fetchedAt)
  if (ageH < 24) return { color: 'bg-t8-success', title: `${t('labels.cache_fresh')} · ${age}` }
  return { color: ageH < 72 ? 'bg-t8-warning' : 'bg-t8-error/70', title: `${t('labels.cache_stale')} · ${age}` }
}

// ── Modo completo: escenario 1P con retrato, ficha y roster a la derecha ──
function Spotlight({ name, slug, meta, progress, dot, isCurrent, loading, onConfirm, roster }: { name: string; slug: string; meta: Partial<CharacterMeta>; progress?: ComboProgress; dot: { color: string; title: string } | null; isCurrent: boolean; loading: boolean; onConfirm: () => void; roster: ReactNode }) {
  const t = useOverlayStore((s) => s.t)
  const logo = logoImage(name)
  return (
    <section
      className="no-drag relative grid min-h-[220px] flex-1 grid-cols-1 grid-rows-[minmax(0,40%)_minmax(0,1fr)] overflow-hidden rounded-t8-lg border border-t8-border-hi shadow-t8-card md:grid-cols-[minmax(0,43%)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
      style={{ background: 'radial-gradient(circle at 25% 15%, rgba(225,29,72,0.28), transparent 60%), #0f1117' }}
    >
      <div className="relative min-h-0 min-w-0 overflow-hidden">
        <CharacterPortrait name={name} slug={slug} className="absolute inset-0 h-full w-full object-cover object-top" initialsClass="text-7xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#0f1117]" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[#0f1117] to-transparent" />
        <div className="absolute bottom-4 left-4 md:w-[55%]">
          <CharacterMetaCard
            meta={meta}
            progress={progress}
            statusLabel={isCurrent ? t('spotlight.active') : t('spotlight.preview')}
            loading={loading}
            onOpen={onConfirm}
          />
        </div>
        <div className="pointer-events-none absolute bottom-4 right-4 flex max-w-[42%] items-center gap-2">
          {logo ? (
            <img src={logo} alt={name} className="max-h-24 max-w-full object-contain object-right drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]" />
          ) : (
            <h2 className="truncate text-right font-hud text-3xl font-black italic uppercase leading-none tracking-wide text-[#e11d48] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">{name}</h2>
          )}
          {dot && <span className={`h-2 w-2 flex-shrink-0 rounded-full ring-1 ring-black/60 ${dot.color}`} title={dot.title} />}
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-col p-3">{roster}</div>
    </section>
  )
}

// ── Modo compacto: una sola barra con el protagonista; sin panel grande ──
function CompactBar({ name, slug, progress, isCurrent, loading, onConfirm }: { name: string; slug: string; progress?: ComboProgress; isCurrent: boolean; loading: boolean; onConfirm: () => void }) {
  const t = useOverlayStore((s) => s.t)
  const pct = progress && progress.total > 0 ? Math.round((progress.learned / progress.total) * 100) : 0
  return (
    <section className="no-drag flex items-center gap-2.5 rounded-t8-lg border border-t8-border-hi bg-t8-panel p-1.5 shadow-t8-card">
      <CharacterPortrait name={name} slug={slug} className="h-11 w-11 flex-shrink-0 rounded-t8 object-cover object-top" initialsClass="text-xs" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-hud text-sm font-black uppercase italic tracking-wide text-t8-text">{name}</span>
        <span className="font-hud text-[9px] uppercase tracking-[0.14em] text-t8-text-2/70">
          {isCurrent ? t('ui.active') : t('ui.preview')}
          {progress && progress.total > 0 && <span className={`ml-2 font-mono ${pct === 100 ? 'text-t8-success' : ''}`}>{progress.learned}/{progress.total}</span>}
        </span>
      </div>
      <button
        onClick={() => !loading && onConfirm()}
        className="flex h-7 flex-shrink-0 cursor-pointer items-center justify-center gap-1 rounded-t8 border border-[#e11d48] bg-[#e11d48]/15 px-2.5 font-hud text-[10px] font-bold uppercase tracking-wider text-[#e11d48] transition-colors hover:bg-[#e11d48]/25 no-drag"
        title={t('spotlight.open')}
      >
        <Icon name="play" size={10} /> {t('ui.open_combos')}
      </button>
    </section>
  )
}

// ── Estado vacío del protagonista (sin personaje en foco) ──
function EmptyHeroState({ compact }: { compact: boolean }) {
  const t = useOverlayStore((s) => s.t)
  return (
    <section className={`no-drag flex flex-col items-center justify-center rounded-t8-lg border border-dashed border-t8-border bg-t8-panel/60 text-center ${compact ? 'py-3' : 'min-h-[360px]'}`}>
      <Icon name="trophy" size={compact ? 20 : 32} className="mb-2 text-t8-text-2/30" />
      <h2 className="font-hud text-base font-bold text-t8-text">{t('ui.select_character')}</h2>
      <p className="px-4 font-hud text-[11px] text-t8-text-2/60">{t('ui.select_character_hint')}</p>
    </section>
  )
}

export default function CharacterSelector() {
  const setCharacter = useOverlayStore((s) => s.setCharacter)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const lastViewedCharacter = useOverlayStore((s) => s.lastViewedCharacter)
  const loading = useOverlayStore((s) => s.loading)
  const dynamicCharacters = useOverlayStore((s) => s.dynamicCharacters)
  const loadDynamicCharacters = useOverlayStore((s) => s.loadDynamicCharacters)
  const t = useOverlayStore((s) => s.t)
  const language = useOverlayStore((s) => s.language)
  const selectorMode = useOverlayStore((s) => s.selectorMode)
  const isCompactMode = useOverlayStore((s) => s.isCompactMode)
  const [progress, setProgress] = useState<Record<string, ComboProgress> | null>(null)
  const [freshness, setFreshness] = useState<Record<string, number> | null>(null)
  const [sharing, setSharing] = useState(false)
  // Vista previa de la tarjeta antes de descargarla o copiarla
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null)
  useEffect(() => () => { if (card) URL.revokeObjectURL(card.url) }, [card])
  // Solo la vista previa es estado local; el protagonista sale de ella o de la selección global.
  const [previewCharacter, setPreviewCharacter] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const gridRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  /** Genera la tarjeta PNG de progreso y la muestra para revisarla antes de guardarla. */
  const handleShare = async () => {
    setSharing(true)
    try {
      const blob = await generateProgressCard(language, progress)
      if (!blob) throw new Error('sin tarjeta')
      setCard({ blob, url: URL.createObjectURL(blob) })
    } catch {
      pushToast(t('share.failed'), 'warn')
    } finally {
      setSharing(false)
    }
  }

  /** Descarga la tarjeta y la copia al portapapeles (mejor esfuerzo). */
  const saveCard = async () => {
    if (!card) return
    try {
      const a = document.createElement('a')
      a.href = card.url
      a.download = `progreso-tekken-${new Date().toISOString().slice(0, 10)}.png`
      a.click()
      let copied = false
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': card.blob })])
        copied = true
      } catch { /* sin permiso: queda la descarga */ }
      pushToast(t(copied ? 'share.saved_copy' : 'share.saved_download'), 'ok')
      setCard(null)
    } catch {
      pushToast(t('share.failed'), 'warn')
    }
  }

  useEffect(() => { loadDynamicCharacters() }, [loadDynamicCharacters])

  // Si la selección cambia desde fuera (búsqueda, cabecera), la vista previa deja de aplicar
  useEffect(() => { setPreviewCharacter(null) }, [selectedCharacter])

  // Progreso y frescura del caché (mismo puente desktop.ts que el resto de la app)
  useEffect(() => {
    const pull = () => {
      window.electronAPI.getMasteryProgress().then(setProgress).catch((err) => console.warn('[overlay] operación omitida:', err))
      window.electronAPI.getCacheFreshness().then(setFreshness).catch((err) => console.warn('[overlay] operación omitida:', err))
    }
    pull()
    // Re-consultar al volver a la ventana: si hubo un Sync mientras tanto,
    // el grid no muestra progreso/frescura viejos
    window.addEventListener('focus', pull)
    return () => window.removeEventListener('focus', pull)
  }, [])

  // El roster base vive en el renderer; Rust solo aporta los personajes
  // descubiertos persistidos. Se fusionan para no perder los 43 del roster.
  const rawList = { ...CHARACTER_SLUGS, ...(dynamicCharacters ?? {}) }
  // Dedupe por nombre normalizado: "Roger Jr." (roster) y "Roger Jr"
  // (descubierto) son el mismo personaje; gana el nombre del roster
  const uniqueList: Record<string, string> = {}
  const seenKeys = new Set<string>()
  Object.entries(rawList).forEach(([name, slug]) => {
    const cleanName = name.replace(/combos?/gi, '').trim()
    const key = normalizeCharName(cleanName)
    if (seenKeys.has(key)) return
    seenKeys.add(key)
    uniqueList[cleanName] = slug
  })

  const needle = query.trim().toLowerCase()
  const characterEntries = Object.entries(uniqueList).filter(([name]) => !needle || name.toLowerCase().includes(needle))
  // Protagonista único: vista previa, si no la selección global, si no el último personaje visto (tras "Volver")
  const candidate = previewCharacter ?? selectedCharacter ?? lastViewedCharacter
  const focusName = candidate && uniqueList[candidate] !== undefined ? candidate : null
  const focusSlug = focusName ? uniqueList[focusName] : ''
  const focusProgress = focusName ? progress?.[focusName] : undefined
  const focusDot = focusName ? freshnessDot(freshness?.[focusName], t) : null
  // La regla (ventana 670×930) también activa el diseño compacto del selector para que quepa todo
  const compact = selectorMode === 'compact' || isCompactMode
  const onConfirm = () => focusName && setCharacter(focusName)

  // Teclado 1P: flechas/WASD mueven el cursor; Enter abre; / o Esc van al buscador.
  // Los atajos se ignoran mientras se escribe en un campo, salvo Enter y Esc.
  useEffect(() => {
    const names = characterEntries.map(([name]) => name)
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      if (e.key === 'Escape') {
        setQuery('')
        searchRef.current?.focus()
        return
      }
      if (e.key === 'Enter' && target.tagName !== 'BUTTON') {
        if (focusName && !loading) {
          e.preventDefault()
          setCharacter(focusName)
        }
        return
      }
      if (typing) return
      if (e.key === '/') {
        e.preventDefault()
        searchRef.current?.focus()
        return
      }
      const step: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0],
        ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1],
      }
      const delta = step[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!delta || names.length === 0 || !gridRef.current) return
      e.preventDefault()
      // Columnas reales de la cuadrícula; la celda «?» ocupa la posición 0
      const cols = Math.max(1, getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').filter(Boolean).length)
      const current = focusName ? names.indexOf(focusName) + 1 : 0
      const next = Math.min(names.length, Math.max(1, current + delta[0] + delta[1] * cols))
      setPreviewCharacter(names[next - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [characterEntries, focusName, loading, setCharacter])

  const pickRandom = () => {
    const names = characterEntries.map(([name]) => name)
    if (names.length === 0) return
    setPreviewCharacter(names[Math.floor(Math.random() * names.length)])
  }

  // En modo completo con personaje en foco, la cuadrícula se ajusta al alto disponible (sin scroll)
  const fitRoster = !compact && !!focusName
  const roster = (
    <RosterGrid
      entries={characterEntries}
      focusName={focusName}
      currentName={selectedCharacter}
      query={query}
      onQuery={setQuery}
      onPick={setPreviewCharacter}
      onRandom={pickRandom}
      compact={compact}
      fit={fitRoster}
      gridRef={gridRef}
      searchRef={searchRef}
      loading={loading}
    />
  )

  return (
    <div className="custom-scroll flex min-h-0 w-full flex-1 flex-col overflow-y-auto px-3 py-2">
      <ModuleHeader
        title={t('nav.combos')}
        icon="trophy"
        meta={
          dynamicCharacters ? (
            <span className="flex items-center gap-1 font-hud text-[9px] font-semibold text-t8-success/80">
              <Icon name="check" size={10} /> {t('ui.updated')}
            </span>
          ) : undefined
        }
      />

      {/* Jerarquía: instrucción + acciones principales de la pantalla */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <p className="min-w-0 flex-1 font-hud text-[11px] font-semibold uppercase tracking-[0.14em] text-t8-text-2">
          {t('labels.select_char')}
        </p>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <button onClick={() => !loading && setCharacter(ROUTINE_ID)} className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-t8 border border-t8-favorite/30 bg-t8-favorite/10 px-2.5 font-hud text-[10px] font-bold uppercase tracking-wider text-t8-favorite transition-colors hover:border-t8-favorite/60 hover:bg-t8-favorite/20 no-drag" title={t('labels.routine_hint')}>
            <Icon name="star" size={12} /> {t('labels.routine')}
          </button>
          <button onClick={handleShare} disabled={sharing} className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-t8 border border-t8-orange/40 bg-t8-orange/10 px-2.5 font-hud text-[10px] font-bold uppercase tracking-wider text-t8-orange transition-colors hover:border-t8-orange/60 hover:bg-t8-orange/20 disabled:opacity-50 no-drag" title={t('share.hint')}>
            <Icon name="share" size={12} /> {sharing ? t('share.generating') : t('share.button')}
          </button>
        </div>
      </div>

      {compact ? (
        // Compacto: barra del protagonista arriba y retratos pequeños debajo
        <div className="flex flex-col gap-2">
          {focusName ? (
            <CompactBar name={focusName} slug={focusSlug} progress={focusProgress} isCurrent={focusName === selectedCharacter} loading={loading} onConfirm={onConfirm} />
          ) : (
            <EmptyHeroState compact />
          )}
          {roster}
        </div>
      ) : focusName ? (
        // Completo: escenario 1P con retrato, ficha, progreso y roster a la derecha
        <Spotlight
          name={focusName}
          slug={focusSlug}
          meta={fighterMeta(focusName)}
          progress={focusProgress}
          dot={focusDot}
          isCurrent={focusName === selectedCharacter}
          loading={loading}
          onConfirm={onConfirm}
          roster={roster}
        />
      ) : (
        // Sin personaje en foco el roster sigue disponible para elegir
        <div className="flex flex-col gap-2">
          <EmptyHeroState compact={false} />
          {roster}
        </div>
      )}
      {card && (
        <Modal
          title={t('share.preview_title')}
          onClose={() => setCard(null)}
          maxWidth="max-w-xl"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setCard(null)} className="cursor-pointer rounded-t8 border border-t8-border px-3 py-1.5 font-hud text-[10px] font-bold uppercase tracking-wider text-t8-text-2 hover:text-t8-text">{t('share.cancel')}</button>
              <button onClick={saveCard} className="cursor-pointer rounded-t8 border border-t8-red/50 bg-t8-red px-3 py-1.5 font-hud text-[10px] font-bold uppercase tracking-wider text-white hover:bg-t8-red-bright">{t('share.save')}</button>
            </div>
          }
        >
          <img src={card.url} alt={t('share.preview_title')} className="mx-auto max-h-[60vh] w-auto rounded-t8 object-contain" />
        </Modal>
      )}
    </div>
  )
}
