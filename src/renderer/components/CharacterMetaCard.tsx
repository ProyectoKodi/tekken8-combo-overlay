import type { CharacterMeta, ComboProgress } from '../types/characterMeta'
import { useOverlayStore } from '../store/overlayStore'
import { localizeFighterValue } from '../utils/fighterValues'
import Icon from './ui/Icon'

function MetaField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="w-max rounded-t8 bg-[#e11d48] px-1.5 py-0.5 font-hud text-[10px] font-bold uppercase tracking-wider text-white">{label}</span>
      <span className="font-hud text-sm text-t8-text">{value}</span>
    </div>
  )
}

/** Bloque de metadatos bajo el nombre del personaje activo en 1P. */
export default function CharacterMetaCard({ name, meta, progress, statusLabel, dot, loading, onOpen }: {
  name: string
  meta: Partial<CharacterMeta>
  progress?: ComboProgress
  statusLabel: string
  dot: { color: string; title: string } | null
  loading: boolean
  onOpen: () => void
}) {
  const t = useOverlayStore((s) => s.t)
  const lang = useOverlayStore((s) => s.language)
  const pct = progress && progress.total > 0 ? Math.round((progress.learned / progress.total) * 100) : 0
  const hasProgress = progress !== undefined && progress.total > 0
  // Nacionalidad y estilo vienen de tekken.com en inglés; se traducen según el idioma de la app
  const nationality = meta.nationality && localizeFighterValue(meta.nationality, lang)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 truncate font-hud text-5xl font-black italic uppercase tracking-wide text-t8-text drop-shadow-lg">{name}</h2>
        {dot && <span className={`mt-3 h-2 w-2 flex-shrink-0 rounded-full ring-1 ring-black/60 ${dot.color}`} title={dot.title} />}
      </div>
      <span className="font-hud text-[10px] font-bold uppercase italic tracking-[0.14em] text-t8-text-2/70">{statusLabel}</span>

      {(meta.fightingStyle || nationality) && (
        <div className="flex flex-col gap-2">
          {meta.fightingStyle && <MetaField label={t('spotlight.style')} value={localizeFighterValue(meta.fightingStyle, lang)} />}
          {nationality && <MetaField label={t('spotlight.nationality')} value={nationality} />}
        </div>
      )}

      {hasProgress && (
        <div className="flex flex-col gap-1">
          <span className="w-max rounded-t8 bg-[#e11d48] px-1.5 py-0.5 font-hud text-[10px] font-bold uppercase tracking-wider text-white">{t('spotlight.progress')}</span>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full border border-t8-border/30 bg-white/10">
              <div className={`h-full rounded-full transition-all duration-500 ${pct === 100 ? 'bg-t8-success' : 'bg-[#e11d48]'}`} style={{ width: `${Math.max(pct, 4)}%` }} />
            </div>
            <span className={`font-mono text-[11px] ${pct === 100 ? 'text-t8-success' : 'text-t8-text'}`}>{pct}% · {progress.learned}/{progress.total}</span>
          </div>
        </div>
      )}

      <button
        onClick={() => !loading && onOpen()}
        className="flex h-9 w-max cursor-pointer items-center justify-center gap-2 rounded-t8 border border-[#e11d48] bg-[#e11d48] px-4 font-hud text-[12px] font-bold tracking-wide text-white transition-[filter] hover:brightness-110 no-drag"
      >
        <Icon name="play" size={12} /> {t('spotlight.open')}
      </button>
    </div>
  )
}
