import { useEffect, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'

const STATUS_KEYS: Record<string, string> = {
  not_loaded: 'sync.not_loaded',
  loading_cache: 'sync.loading_cache',
  loaded_cache: 'sync.loaded_cache',
  syncing: 'sync.syncing',
  synced: 'sync.synced',
  offline: 'sync.offline',
  error: 'sync.error',
  stale: 'sync.partial',
}

const LOCALES: Record<string, string> = {
  es: 'es-ES',
  en: 'en-US',
  pt: 'pt-BR',
}

/**
 * Indicador compacto del estado de la biblioteca y acción de sincronización.
 * Los datos mostrados proceden del backend; no se inventan progresos ni fechas.
 */
export default function SyncButton() {
  const t = useOverlayStore((s) => s.t)
  const language = useOverlayStore((s) => s.language)
  const status = useOverlayStore((s) => s.syncStatus)
  const info = useOverlayStore((s) => s.syncInfo)
  const syncLibrary = useOverlayStore((s) => s.syncLibrary)
  // Sincronizar todo tarda minutos: el primer clic arma la acción y el segundo la lanza.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 4000)
    return () => window.clearTimeout(timer)
  }, [armed])

  const busy = status === 'syncing'
  const label = t(STATUS_KEYS[status] ?? 'sync.not_loaded')

  const last = info.lastSyncAt
    ? new Date(info.lastSyncAt).toLocaleString(LOCALES[language] ?? 'en-US')
    : t('sync.no_sync')

  const detailParts = [
    `${t('sync.last_sync')}: ${last}`,
    `${t('sync.characters')}: ${info.cachedCharacterCount}`,
  ]
  if (info.combosAvailable > 0) {
    detailParts.push(`${t('sync.combos')}: ${info.combosAvailable}`)
  }
  if (info.pages > 0) {
    detailParts.push(`${t('sync.pages')}: ${info.pages}`)
  }
  if (info.truncated) detailParts.push(t('sync.more_pages'))
  if (info.alreadyRunning) detailParts.push(t('sync.already_running'))
  if (status === 'error' || status === 'offline') {
    detailParts.push(
      info.cachedCharacterCount > 0 ? t('sync.local_data') : t('sync.no_local_data'),
    )
  }
  if (info.failed.length > 0 && !info.alreadyRunning) {
    detailParts.push(`${t('sync.error')}: ${info.failed.join('; ')}`)
  }
  // Progreso real del evento sync-progress: páginas procesadas sobre el límite
  // máximo configurado. No se calcula un porcentaje: el servidor puede terminar
  // antes del límite (230 de 250 en la ejecución verificada).
  const pageText =
    busy && info.currentPage > 0 && info.maxPages > 0
      ? t('sync.page_progress', { page: info.currentPage, max: info.maxPages })
      : ''
  if (pageText) detailParts.push(pageText)

  const detail = detailParts.join(' · ')

  return (
    <button
      type="button"
      onClick={() => {
        if (!armed) { setArmed(true); return }
        setArmed(false)
        void syncLibrary()
      }}
      disabled={busy}
      aria-label={`${label}. ${detail}`}
      className={`no-drag cursor-pointer rounded-t8 border px-2 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors duration-120 disabled:cursor-default disabled:opacity-60 ${
        busy
          ? 'border-t8-info/60 bg-t8-info/20 text-t8-info'
          : status === 'error' || status === 'offline'
            ? 'border-t8-error/50 text-t8-error hover:text-red-200'
            : status === 'stale'
              ? 'border-t8-warning/50 text-t8-warning hover:text-amber-200'
              : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
      }`}
      title={detail}
    >
      {busy ? '…' : '↻'} {armed ? t('sync.confirm') : label}
      {pageText ? <span className="ml-1 opacity-80">{pageText}</span> : null}
    </button>
  )
}
