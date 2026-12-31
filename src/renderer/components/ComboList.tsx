import { useRef, useCallback, useMemo } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useOverlayStore } from '../store/overlayStore'
import { isSeparator, ROUTINE_ID } from '../types/combo'
import ComboCard from './ComboCard'
import EmptyState from './ui/EmptyState'
import Icon from './ui/Icon'

// --- Animación de carga ---
function LoadingAnimation() {
  const t = useOverlayStore((s) => s.t)
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-4 animate-fadeIn">
      {/* Anillo giratorio sobrio con acento Tekken */}
      <div className="relative h-14 w-14">
        <div className="absolute inset-0 rounded-full border-2 border-white/5" />
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-t8-red border-t-transparent" />
        <div className="absolute inset-0 m-auto h-2.5 w-2.5 rounded-full bg-t8-red" />
      </div>

      <div className="flex animate-pulse flex-col items-center gap-1">
        <span className="font-hud text-sm font-bold uppercase tracking-widest text-t8-red">
          {t('labels.loading')}
        </span>
        <span className="font-mono text-[10px] text-t8-text-2/50">Tekken 8 Data Sync</span>
      </div>
    </div>
  )
}

export default function ComboList() {
  // Selectores finos: la lista solo se re-renderiza si cambia algo de esto,
  // no con cada parpadeo del store (toasts, opacidad, etc.)
  const loading = useOverlayStore((s) => s.loading)
  const error = useOverlayStore((s) => s.error)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const refreshCombos = useOverlayStore((s) => s.refreshCombos)
  const t = useOverlayStore((s) => s.t)
  const clearFilters = useOverlayStore((s) => s.clearFilters)
  const clearCharacter = useOverlayStore((s) => s.clearCharacter)
  const parentRef = useRef<HTMLDivElement>(null)
  // La filtración solo se recalcula cuando cambian sus entradas reales
  const combos = useOverlayStore((s) => s.combos)
  const filters = useOverlayStore((s) => s.filters)
  const favoriteIds = useOverlayStore((s) => s.favoriteIds)
  const learnedIds = useOverlayStore((s) => s.learnedIds)
  const reviewState = useOverlayStore((s) => s.reviewState)
  const showOnlyRecent = useOverlayStore((s) => s.showOnlyRecent)
  const recentCombos = useOverlayStore((s) => s.recentCombos)
  const compactList = useOverlayStore((s) => s.compactList)
  const syncStatus = useOverlayStore((s) => s.syncStatus)
  const cachedCharacters = useOverlayStore((s) => s.syncInfo.cachedCharacterCount)
  const filterFn = useOverlayStore((s) => s.filteredCombos)
  const items = useMemo(
    () => filterFn(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterFn, combos, filters, favoriteIds, learnedIds, reviewState, showOnlyRecent, recentCombos],
  )

  const estimateSize = useCallback(
    (index: number) => (isSeparator(items[index]) ? 28 : compactList ? 46 : 205),
    [items, compactList]
  )

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize,
    overscan: 5,
  })

  if (loading) {
    return <LoadingAnimation />
  }

  if (error) {
    return (
      <EmptyState
        icon="help"
        title={t('labels.load_error')}
        hint={error}
        className="flex-1"
        action={
          <button
            onClick={refreshCombos}
            className="no-drag mt-2 cursor-pointer rounded-t8 border border-t8-red/50 bg-t8-red/15 px-3 py-1 font-hud text-[10px] font-semibold uppercase tracking-wider text-t8-red transition-colors hover:bg-t8-red/25"
          >
            {t('labels.retry')}
          </button>
        }
      />
    )
  }

  if (!selectedCharacter) {
    return (
      <EmptyState
        icon="trophy"
        title={t('labels.no_combos')}
        hint={t('labels.no_combos_hint')}
        className="flex-1"
      />
    )
  }

  if (items.length === 0) {
    // Estado vacío con salida: cada caso sugiere la acción siguiente
    const filtersActive = filters.searchQuery.trim() || filters.showOnlyFavorites || filters.showOnlyLearned || filters.showOnlyDue || filters.minDamage > 0 || filters.difficulty || filters.activeTags.length > 0
    if (selectedCharacter === ROUTINE_ID) {
      return (
        <EmptyState
          icon="star"
          title={t('labels.routine_empty')}
          className="flex-1"
          action={
            <button onClick={clearCharacter} className="no-drag mt-1.5 cursor-pointer rounded-t8 border border-t8-red/50 bg-t8-red/15 px-3 py-1 font-hud text-[10px] font-semibold uppercase tracking-wider text-t8-red transition-colors hover:bg-t8-red/25">
              {t('actions.go_chars')}
            </button>
          }
        />
      )
    }
    if (cachedCharacters === 0 && ['not_loaded', 'syncing', 'error', 'offline'].includes(syncStatus)) {
      // Sin caché local no hay combos que filtrar: indicar la acción correcta
      // (Sync manual) en lugar de sugerir que se quiten filtros.
      return (
        <EmptyState
          icon="download"
          title={syncStatus === 'syncing' ? t('sync.syncing') : t('sync.not_loaded')}
          hint={syncStatus !== 'syncing' ? t('sync.first_sync_hint') : undefined}
          className="flex-1"
        />
      )
    }
    if (filtersActive) {
      return (
        <EmptyState
          icon="search"
          title={t('labels.no_results_filtered')}
          className="flex-1"
          action={
            <button onClick={clearFilters} className="no-drag mt-1.5 cursor-pointer rounded-t8 border border-t8-red/50 bg-t8-red/15 px-3 py-1 font-hud text-[10px] font-semibold uppercase tracking-wider text-t8-red transition-colors hover:bg-t8-red/25">
              {t('actions.clear_filters')}
            </button>
          }
        />
      )
    }
    return (
      <EmptyState
        icon="trophy"
        title={t('labels.no_combos')}
        hint={t('labels.no_combos_hint')}
        className="flex-1"
      />
    )
  }

  return (
    <div ref={parentRef} key={selectedCharacter ?? 'none'} className="combo-scroll flex-1 min-h-0 fade-in">
      <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }} className="pt-1">
        {virtualizer.getVirtualItems().map((vItem) => {
          const listItem = items[vItem.index]
          return (
            <div
              key={vItem.key}
              // data-index + measureElement: el virtualizador mide la altura
              // REAL de cada tarjeta (los combos largos ocupan 2+ líneas) y
              // recalcula el layout con un ResizeObserver. Sin esto, las
              // tarjetas altas se solapan con la siguiente.
              data-index={vItem.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute', top: 0, left: 0, width: '100%',
                transform: `translateY(${vItem.start}px)`,
              }}
            >
              {isSeparator(listItem) ? (
                <div className="mx-3 my-1.5 flex items-center gap-2">
                  <div className="h-px flex-1 bg-t8-border/70" />
                  <span className="flex items-center gap-1 font-hud text-[9px] uppercase tracking-[0.16em] text-t8-text-2/60">
                    <Icon name="chevron-down" size={9} />
                    {'label' in listItem && listItem.label ? listItem.label : t('labels.all_combos')}
                  </span>
                  <div className="h-px flex-1 bg-t8-border/70" />
                </div>
              ) : (
                <ComboCard combo={listItem} index={vItem.index} style={{ marginBottom: 0 }} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
