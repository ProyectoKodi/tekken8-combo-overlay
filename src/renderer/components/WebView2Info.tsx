/**
 * V3.11 — Información sobre WebView2 Runtime.
 *
 * Sección compacta que explica qué es WebView2, por qué la aplicación lo
 * necesita, cómo verificar si está instalado y cómo obtenerlo si falta.
 *
 * No detecta la versión instalada (requeriría acceso al registro; fuera del
 * alcance de V3.11). Proporciona únicamente información estática y un enlace
 * verificado a la página oficial de Microsoft.
 */
import { useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'

const WEBVIEW2_URL = 'https://developer.microsoft.com/microsoft-edge/webview2/'

export default function WebView2Info() {
  const t = useOverlayStore((s) => s.t)
  const [expanded, setExpanded] = useState(false)

  function handleLink() {
    window.electronAPI?.openExternal?.(WEBVIEW2_URL)
  }

  return (
    <div className="mt-2 pt-2 border-t border-white/10">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center justify-between w-full gap-2 cursor-pointer group"
      >
        <span className="text-[10px] font-semibold text-sky-400/80 group-hover:text-sky-400 transition-colors">
          🔧 {t('settings.webview2_title')}
        </span>
        <span className="text-[10px] text-white/30 group-hover:text-white/50 transition-colors">
          {expanded ? '▲' : '▼'}
        </span>
      </button>

      {expanded && (
        <div className="mt-1.5 space-y-1">
          <p className="text-[9.5px] text-white/60 leading-relaxed">
            {t('settings.webview2_what')}
          </p>
          <p className="text-[9.5px] text-white/60 leading-relaxed">
            {t('settings.webview2_why')}
          </p>
          <p className="text-[9.5px] text-white/50 leading-relaxed">
            {t('settings.webview2_check')}
          </p>
          <p className="text-[9.5px] text-white/50 leading-relaxed">
            {t('settings.webview2_missing')}{' '}
            <button
              onClick={handleLink}
              className="text-sky-400/80 hover:text-sky-400 underline cursor-pointer transition-colors"
            >
              {t('settings.webview2_link')}
            </button>
          </p>
        </div>
      )}
    </div>
  )
}
