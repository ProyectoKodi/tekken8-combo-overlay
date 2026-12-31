/**
 * V3.10 — Comprobación manual de actualizaciones.
 *
 * Muestra la versión instalada y permite consultar GitHub Releases para
 * saber si existe una versión más reciente. No descarga ni instala nada:
 * solo muestra un enlace a la página de releases para descarga manual.
 *
 * Usa `window.electronAPI.checkForUpdates?.()` con guarda de existencia
 * para funcionar tanto en Tauri (disponible) como en Electron legacy
 * (no disponible; muestra aviso) sin lanzar errores.
 */
import { useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import type { UpdateCheckResult } from '../electron'

type CheckState = 'idle' | 'checking' | 'done'

export default function UpdateChecker() {
  const t = useOverlayStore((s) => s.t)
  const [state, setState] = useState<CheckState>('idle')
  const [result, setResult] = useState<UpdateCheckResult | null>(null)

  async function handleCheck() {
    const api = window.electronAPI
    if (!api?.checkForUpdates) {
      setResult({
        status: 'error',
        current: '—',
        message: 'No disponible en esta plataforma',
      })
      setState('done')
      return
    }

    setState('checking')
    setResult(null)
    try {
      const res = await api.checkForUpdates()
      setResult(res)
    } catch {
      setResult({
        status: 'error',
        current: '—',
        message: t('settings.update_error'),
      })
    } finally {
      setState('done')
    }
  }

  function handleDownload() {
    if (result?.url) {
      window.electronAPI?.openExternal?.(result.url)
    }
  }

  const isChecking = state === 'checking'

  return (
    <div className="mt-2 pt-2 border-t border-white/10">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-white/70">
          {t('settings.update_check')}
          {result?.current && result.current !== '—' && (
            <span className="ml-1 text-white/40">v{result.current}</span>
          )}
        </span>
        <button
          onClick={handleCheck}
          disabled={isChecking}
          className="rounded px-2 py-0.5 text-[10px] font-medium transition-colors bg-white/10 hover:bg-white/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isChecking ? t('settings.update_checking') : t('settings.update_check')}
        </button>
      </div>

      {state === 'done' && result && (
        <div className="mt-1.5 text-[10px] leading-snug">
          {result.status === 'up_to_date' && (
            <span className="text-green-400">
              ✓ {t('settings.update_up_to_date')}
              {result.latest && (
                <span className="text-white/40 ml-1">v{result.latest}</span>
              )}
            </span>
          )}

          {result.status === 'update_available' && result.latest && (
            <span className="text-overlay-accent">
              ↑{' '}
              {t('settings.update_available', { version: result.latest })}
              {result.url && (
                <>
                  {' '}
                  <button
                    onClick={handleDownload}
                    className="underline text-t8-red-bright cursor-pointer hover:opacity-80"
                  >
                    {t('settings.update_download', { version: result.latest })}
                  </button>
                </>
              )}
            </span>
          )}

          {result.status === 'error' && (
            <span className="text-red-400/80">
              ✗ {result.message ?? t('settings.update_error')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
