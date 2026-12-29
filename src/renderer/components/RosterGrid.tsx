import { useEffect, useState, type RefObject } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { fitRosterGrid } from '../utils/rosterFit'
import Icon from './ui/Icon'
import CharacterPortrait from './CharacterPortrait'

const GAP_PX = 6 // gap-1.5

/** Celda del roster. El cursor 1P marca el personaje en foco; el check, el activo. */
function RosterCell({ name, slug, focused, current, compact, onSelect }: { name: string; slug: string; focused: boolean; current: boolean; compact: boolean; onSelect: () => void }) {
  const t = useOverlayStore((s) => s.t)
  return (
    <button
      onClick={onSelect}
      aria-pressed={focused}
      aria-label={name}
      title={current ? `${name} · ${t('labels.select_char')}` : name}
      className={`relative aspect-square cursor-pointer overflow-hidden rounded-t8 border-2 bg-t8-carbon transition-colors duration-120 no-drag ${focused ? 'border-[#e11d48] ring-1 ring-[#e11d48]/70' : 'border-t8-border/60 hover:border-[#e11d48]/60'}`}
    >
      <CharacterPortrait
        name={name}
        slug={slug}
        localArt={false}
        className="h-full w-full object-cover object-top transition-transform duration-200 hover:scale-[1.04]"
        initialsClass={compact ? 'text-[9px]' : 'text-xs'}
      />
      {focused && (
        <span className="absolute bottom-0.5 left-0.5 rounded-t8 bg-[#e11d48] px-0.5 font-hud text-[8px] font-black text-white">1P</span>
      )}
      {current && (
        <span className="absolute left-0.5 top-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-t8-success text-black">
          <Icon name="check" size={7} />
        </span>
      )}
    </button>
  )
}

/** Buscador en tiempo real + cuadrícula densa de retratos, con botón aleatorio «?».
 *  `fit`: el retrato se dimensiona para que toda la cuadrícula quepa en el alto disponible (sin scroll). */
export default function RosterGrid({ entries, focusName, currentName, query, onQuery, onPick, onRandom, compact, fit, gridRef, searchRef, loading }: {
  entries: [string, string][]
  focusName: string | null
  currentName: string | null
  query: string
  onQuery: (q: string) => void
  onPick: (name: string) => void
  onRandom: () => void
  compact: boolean
  fit?: boolean
  gridRef: RefObject<HTMLDivElement>
  searchRef: RefObject<HTMLInputElement>
  loading: boolean
}) {
  const t = useOverlayStore((s) => s.t)
  const [layout, setLayout] = useState({ cols: 0, size: 0 })
  const count = entries.length + 1 // + botón aleatorio

  useEffect(() => {
    const el = gridRef.current
    if (!fit || !el) return
    const measure = () => setLayout(fitRosterGrid(el.clientWidth, el.clientHeight, count, GAP_PX))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fit, gridRef, count])

  const fitStyle = fit && layout.size > 0
    ? { gridTemplateColumns: `repeat(${layout.cols}, ${layout.size}px)`, gridAutoRows: `${layout.size}px`, justifyContent: 'center', overflow: 'hidden' }
    : undefined

  return (
    <div className={fit ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-2' : 'flex min-w-0 flex-col gap-2'}>
      <label className="flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-carbon/85 px-2.5 py-1.5 focus-within:border-[#e11d48]/60">
        <Icon name="search" size={11} className="flex-shrink-0 text-t8-text-2/60" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t('ui.search_fighter')}
          aria-label={t('ui.search_fighter')}
          className="min-w-0 flex-1 bg-transparent font-hud text-[11px] text-t8-text outline-none placeholder:text-t8-text-2/40"
        />
      </label>
      <div
        ref={gridRef}
        style={fitStyle}
        className={fit ? 'grid min-h-0 flex-1 gap-1.5' : `grid ${compact ? 'grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5' : 'grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1.5'}`}
      >
        <button
          onClick={() => !loading && onRandom()}
          aria-label={t('ui.random_character')}
          title={t('ui.random_character')}
          className="flex aspect-square cursor-pointer items-center justify-center rounded-t8 border-2 border-t8-border/60 bg-t8-carbon font-hud text-lg font-black text-t8-text-2 transition-colors hover:border-[#e11d48]/60 hover:text-t8-text no-drag"
        >
          ?
        </button>
        {entries.map(([name, slug]) => (
          <RosterCell
            key={name}
            name={name}
            slug={slug}
            focused={name === focusName}
            current={name === currentName}
            compact={compact}
            onSelect={() => !loading && onPick(name)}
          />
        ))}
      </div>
    </div>
  )
}
