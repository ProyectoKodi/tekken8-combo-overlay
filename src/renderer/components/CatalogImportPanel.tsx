import { useRef, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { useFrameCatalog } from '../store/frameCatalogStore'
import { importCatalogIntoStorage } from '../framedata/catalogStore'
import type { CatalogError } from '../framedata/catalog'
import type { ConflictRecord } from '../framedata/catalog'
import Icon from './ui/Icon'

/**
 * M1-B — Panel de importación del catálogo técnico `t8-catalog-v1`.
 *
 * Escribe únicamente en `t8_frame_catalog_v1` (ver catalogStore.ts) y nunca
 * toca favoritos, movimientos locales, ejercicios, progreso ni Matchups.
 * El resumen muestra válidos, omitidos, rechazados y conflictos.
 */
export interface CatalogImportPanelProps {
  onClose: () => void
}

const ERROR_KEYS: Record<CatalogError, string> = {
  json: 'catalog.error_json',
  version: 'catalog.error_version',
  format: 'catalog.error_format',
}

export default function CatalogImportPanel({ onClose }: CatalogImportPanelProps) {
  const t = useOverlayStore((s) => s.t)
  const catalog = useFrameCatalog()
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([])
  const fileRef = useRef<HTMLInputElement | null>(null)

  const field = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-mono text-[10px] text-t8-text outline-none focus:border-t8-red placeholder:text-t8-text-2/30'

  const runImport = () => {
    setError(null)
    setMessage(null)
    setConflicts([])
    const result = importCatalogIntoStorage(text)
    if (!result.ok) {
      setError(t(ERROR_KEYS[result.error]))
      return
    }
    setMessage(
      t('catalog.result', {
        added: result.added,
        skipped: result.skipped,
        rejected: result.rejected,
        conflicts: result.conflicts.length,
      }),
    )
    setConflicts(result.conflicts)
    setText('')
  }

  const loadFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const raw = await file.text()
      setText(raw)
      setError(null)
      setMessage(null)
    } catch {
      setError(t('catalog.error_json'))
    }
  }

  return (
    <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated p-2 shadow-t8-inset">
      <div className="mb-1 flex items-center gap-2">
        <span className="font-hud text-[10px] font-bold uppercase tracking-wider text-t8-text">
          {t('catalog.title')}
        </span>
        <button
          onClick={onClose}
          className="ml-auto cursor-pointer font-hud text-[9px] uppercase tracking-wider text-t8-text-2 hover:text-t8-text"
          aria-label={t('catalog.close')}
        >
          <Icon name="close" size={11} />
        </button>
      </div>
      <p className="mb-1 font-hud text-[9px] leading-snug text-t8-text-2/70">{t('catalog.hint')}</p>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={t('catalog.placeholder')}
        aria-label={t('catalog.title')}
        className={`${field} resize-none`}
      />

      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = '' }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 font-hud text-[10px] uppercase text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text"
        >
          {t('catalog.file')}
        </button>
        <button
          onClick={runImport}
          disabled={!text.trim()}
          className="cursor-pointer rounded-t8 border border-t8-red/60 bg-t8-red/15 px-2 py-1 font-hud text-[10px] uppercase text-t8-red hover:bg-t8-red/25 disabled:cursor-default disabled:opacity-40"
        >
          {t('catalog.import')}
        </button>
        <button
          onClick={onClose}
          className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 font-hud text-[10px] uppercase text-t8-text-2 hover:text-t8-text"
        >
          {t('catalog.close')}
        </button>
      </div>

      {error && <p className="mt-1 font-hud text-[9px] text-t8-error">{error}</p>}
      {message && <p className="mt-1 font-hud text-[9px] text-t8-success">{message}</p>}

      {conflicts.length > 0 && (
        <ul className="mt-1 max-h-20 overflow-y-auto rounded-t8 border border-t8-border bg-t8-carbon/60 px-2 py-1 font-mono text-[8px] text-t8-warning">
          {conflicts.map((conflict, index) => (
            <li key={`${conflict.field}-${conflict.sourceA}-${conflict.sourceB}-${index}`}>
              {conflict.field}: {conflict.sourceA} vs {conflict.sourceB} · {conflict.resolution}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-hud text-[9px] text-t8-text-2/70">
        <span className="uppercase tracking-widest text-t8-text-2/60">{t('catalog.sources')}:</span>
        {catalog.sources.length === 0 ? (
          <span>{t('catalog.empty')}</span>
        ) : (
          <span className="font-mono">
            {catalog.sources.map((source) => `${source.name} (${source.license})`).join(' · ')} · {catalog.moves.length}
          </span>
        )}
      </div>
      <p className="mt-0.5 font-mono text-[8px] text-t8-text-2/50">{t('catalog.personal_safe')}</p>
    </div>
  )
}
