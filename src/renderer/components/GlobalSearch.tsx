import { useEffect, useRef, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import type { Combo } from '../types/combo'
import Icon from './ui/Icon'

interface GlobalResult { character: string; combo: Combo }

/**
 * Búsqueda global (Ctrl+F): busca notación, autor, etiqueta o nota en el
 * caché de TODOS los personajes sincronizados, sin salir de la vista actual.
 */
export default function GlobalSearch({ onClose }: { onClose: () => void }) {
  const t = useOverlayStore((s) => s.t)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GlobalResult[] | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    clearTimeout(debounceRef.current)
    if (query.trim().length < 2) { setResults(null); return }
    debounceRef.current = setTimeout(() => {
      window.electronAPI
        .getGlobalCombos(query)
        .then((r) => setResults(Array.isArray(r) ? r : []))
        .catch(() => setResults([]))
    }, 200)
    return () => clearTimeout(debounceRef.current)
  }, [query])

  const open = (r: GlobalResult) => {
    const store = useOverlayStore.getState()
    store.setCharacter(r.character)
    // Al abrir el personaje, dejar aplicado el filtro para ver solo las
    // coincidencias de esa búsqueda
    store.setFilter({ searchQuery: query })
    onClose()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    if (e.key === 'Enter' && results && results.length > 0) open(results[0])
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/75 px-4 pt-16 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t('search.title')} className="w-full max-w-md overflow-hidden rounded-t8-lg border border-t8-border-hi bg-t8-graphite shadow-t8-panel" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-t8-border px-3 py-2">
          <Icon name="search" size={13} className="text-t8-text-2/60" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('search.placeholder')}
            className="flex-1 bg-transparent font-hud text-sm text-t8-text outline-none placeholder:text-t8-text-2/40"
          />
          <button onClick={onClose} className="no-drag cursor-pointer rounded p-0.5 text-t8-text-2/60 transition-colors hover:bg-white/10 hover:text-t8-text" aria-label={t('tips.close_window')}>
            <Icon name="close" size={12} />
          </button>
        </div>

        <div className="custom-scroll max-h-[50vh] overflow-y-auto">
          {results === null && (
            <p className="px-4 py-6 text-center font-hud text-[11px] text-t8-text-2/60">{t('search.hint')}</p>
          )}
          {results !== null && results.length === 0 && (
            <p className="px-4 py-6 text-center font-hud text-[11px] text-t8-text-2">{t('search.empty')}</p>
          )}
          {results?.map((r) => (
            <button
              key={r.combo.id}
              onMouseDown={() => open(r)}
              className="w-full cursor-pointer border-b border-t8-border/60 px-3 py-2 text-left transition-colors last:border-0 hover:bg-t8-red/15"
            >
              <div className="mb-0.5 flex items-center gap-2">
                <span className="font-hud text-[10px] font-bold uppercase text-t8-red">{r.character}</span>
                {r.combo.damage > 0 && <span className="font-mono text-[9px] text-t8-text-2/70">{r.combo.damage} DMG</span>}
                {r.combo.creator && <span className="truncate text-[9px] text-t8-text-2/50">{r.combo.creator}</span>}
              </div>
              <p className="truncate font-mono text-[11px] text-t8-text/80">{r.combo.notation}</p>
            </button>
          ))}
        </div>

        <div className="flex justify-between border-t border-t8-border px-3 py-1.5 font-mono text-[9px] text-t8-text-2/50">
          <span>Ctrl+F</span>
          <span>Enter · Esc</span>
        </div>
      </div>
    </div>
  )
}
