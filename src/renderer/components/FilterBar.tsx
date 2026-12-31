import { useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import type { SortKey } from '../types/combo'
import { ALL_TAGS } from '../types/combo'
import { dueIds } from '../utils/reviewSchedule'

export default function FilterBar() {
  // Selectores finos: solo re-render si cambia un filtro, una lista o un set
  const filters = useOverlayStore((s) => s.filters)
  const toggleTag = useOverlayStore((s) => s.toggleTag)
  const setFilter = useOverlayStore((s) => s.setFilter)
  const clearFilters = useOverlayStore((s) => s.clearFilters)
  const favoriteIds = useOverlayStore((s) => s.favoriteIds)
  const learnedIds = useOverlayStore((s) => s.learnedIds)
  const t = useOverlayStore((s) => s.t)
  const [lastPulsedTag, setLastPulsedTag] = useState<string | null>(null)
  const [tagsOpen, setTagsOpen] = useState(false)
  const hasFavorites = favoriteIds.size > 0
  const hasLearned = learnedIds.size > 0
  const showOnlyFavorites = filters.showOnlyFavorites ?? false
  const showOnlyLearned = filters.showOnlyLearned ?? false
  const reviewState = useOverlayStore((s) => s.reviewState)
  const dueCount = dueIds(reviewState, Date.now()).length
  const showOnlyDue = filters.showOnlyDue ?? false

  const handleTagClick = (tag: string) => {
    toggleTag(tag); setLastPulsedTag(tag); setTimeout(() => setLastPulsedTag(null), 200)
  }
  const toggle100Dmg = () => setFilter({ minDamage: filters.minDamage === 100 ? 0 : 100 })

  return (
    <div className="space-y-1.5 border-b border-t8-border px-3 py-1.5">
      <div className="no-drag flex items-center gap-1.5 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        <button onClick={() => setFilter({ showOnlyFavorites: !showOnlyFavorites })} disabled={!hasFavorites} aria-pressed={showOnlyFavorites}
          className={`flex-shrink-0 rounded-t8 border px-2 py-0.5 font-hud text-[10px] font-semibold transition-colors ${showOnlyFavorites ? 'border-t8-favorite bg-t8-favorite text-black' : 'border-t8-favorite/30 bg-t8-favorite/10 text-t8-favorite/90 hover:border-t8-favorite/60 hover:text-t8-favorite'} ${!hasFavorites ? 'cursor-not-allowed opacity-35' : 'cursor-pointer'}`}>
          {t('filters.favorites')}{hasFavorites ? ` (${favoriteIds.size})` : ''}
        </button>

        {/* BOTÓN APRENDIDOS */}
        {hasLearned && (
          <button onClick={() => setFilter({ showOnlyDue: !showOnlyDue })} disabled={dueCount === 0} aria-pressed={showOnlyDue}
            className={`flex-shrink-0 rounded-t8 border px-2 py-0.5 font-hud text-[10px] font-semibold transition-colors ${showOnlyDue ? 'border-t8-warning bg-t8-warning text-black' : 'border-t8-warning/30 bg-t8-warning/10 text-t8-warning/90'} ${dueCount === 0 ? 'cursor-not-allowed opacity-35' : 'cursor-pointer'}`}>
            {t('review.due_filter', { n: dueCount })}
          </button>
        )}
        <button onClick={() => setFilter({ showOnlyLearned: !showOnlyLearned })} disabled={!hasLearned} aria-pressed={showOnlyLearned}
          className={`flex-shrink-0 rounded-t8 border px-2 py-0.5 font-hud text-[10px] font-semibold transition-colors ${showOnlyLearned ? 'border-t8-success bg-t8-success text-black' : 'border-t8-success/30 bg-t8-success/10 text-t8-success/90 hover:border-t8-success/60 hover:text-t8-success'} ${!hasLearned ? 'cursor-not-allowed opacity-35' : 'cursor-pointer'}`}>
          ✔ {t('filters.learned')}{hasLearned ? ` (${learnedIds.size})` : ''}
        </button>

        <div className="h-3 w-px flex-shrink-0 bg-t8-border" />
        <button onClick={() => setTagsOpen((open) => !open)} aria-expanded={tagsOpen}
          className="flex-shrink-0 cursor-pointer rounded-t8 border border-t8-border bg-t8-graphite/40 px-2 py-0.5 font-hud text-[10px] font-semibold text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text">
          {t('filters.tags_button')}{filters.activeTags.length > 0 ? ` (${filters.activeTags.length})` : ''} {tagsOpen ? '▴' : '▾'}
        </button>
        {(filters.activeTags.length > 0 || showOnlyFavorites || showOnlyLearned) && (
          <button onClick={clearFilters} className="flex-shrink-0 cursor-pointer rounded-t8 border border-t8-border px-1.5 py-0.5 font-hud text-[10px] text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text">{t('filters.clear')}</button>
        )}
      </div>
      {tagsOpen && (
        <div className="no-drag flex flex-wrap items-center gap-1.5">
          {ALL_TAGS.map((tag) => {
            const isActive = filters.activeTags.includes(tag)
            const isPulsing = lastPulsedTag === tag
            return (
              <button key={tag} onClick={() => handleTagClick(tag)} aria-pressed={isActive}
                className={`flex-shrink-0 cursor-pointer rounded-t8 border px-2 py-0.5 font-hud text-[10px] font-semibold transition-colors ${
                  isActive
                    ? 'border-t8-red/60 bg-t8-red/20 text-t8-red'
                    : 'border-t8-border bg-t8-graphite/40 text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
                } ${isPulsing ? 'animate-tag-pulse' : ''}`}>
                {t(`filters.tags.${tag}`) || tag}
              </button>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 font-hud text-[10px] text-t8-text-2">
          {t('filters.min_dmg')}
          <input type="range" min={0} max={150} step={5} value={filters.minDamage ?? 0} onChange={(e) => setFilter({ minDamage: +e.target.value })} aria-label={t('filters.min_dmg')} className="no-drag w-20 accent-overlay-accent" />
          <span className="w-6 text-right font-mono text-t8-text">{filters.minDamage ?? 0}</span>
        </label>

        <button onClick={toggle100Dmg} aria-pressed={filters.minDamage === 100} className={`no-drag cursor-pointer rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${filters.minDamage === 100 ? 'border-t8-orange/60 bg-t8-orange/15 text-t8-orange' : 'border-t8-border bg-t8-graphite/40 text-t8-text-2 hover:border-t8-orange/40 hover:text-t8-orange'}`}>{t('filters.dmg_100')}</button>

        <select value={filters.difficulty ?? ''} onChange={(e) => setFilter({ difficulty: e.target.value as any })} aria-label={t('filters.all_difficulty')} className="no-drag cursor-pointer rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-0.5 font-hud text-[10px] text-t8-text-2 outline-none transition-colors hover:border-t8-border-hi hover:text-t8-text focus:border-t8-red">
          <option value="" className="bg-t8-graphite">{t('filters.all_difficulty')}</option>
          <option value="facil" className="bg-t8-graphite">{t('filters.easy')}</option>
          <option value="media" className="bg-t8-graphite">{t('filters.medium')}</option>
          <option value="dificil" className="bg-t8-graphite">{t('filters.hard')}</option>
        </select>

        <select value={filters.sort} onChange={(e) => setFilter({ sort: e.target.value as SortKey })} aria-label={t('filters.sort')} className="no-drag ml-auto cursor-pointer rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-0.5 font-hud text-[10px] text-t8-text-2 outline-none transition-colors hover:border-t8-border-hi hover:text-t8-text focus:border-t8-red">
          <option value="default" className="bg-t8-graphite">{t('filters.sort_default')}</option>
          <option value="damage" className="bg-t8-graphite">{t('filters.sort_damage')}</option>
          <option value="hits" className="bg-t8-graphite">{t('filters.sort_hits')}</option>
          <option value="review" className="bg-t8-graphite">{t('filters.sort_review')}</option>
        </select>
      </div>
    </div>
  )
}