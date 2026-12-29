import { useEffect, useMemo, useRef, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { videoSourceFor } from '../utils/videoSource'
import Icon from './ui/Icon'

/**
 * Ventana flotante de vídeo del combo: YouTube embebido con autoplay,
 * siempre visible encima del juego. Barra mínima con cierre (Escape o ✕).
 *
 * YouTube elige la calidad según el TAMAÑO del reproductor: a 560 px arranca
 * en 360p. Para fijar 720p el iframe se renderiza a 1280×720 reales y se
 * escala con CSS al tamaño de la ventana.
 */

// Tamaño interno del reproductor que garantiza 720p en YouTube
const PLAYER_W = 1280
const PLAYER_H = 720

export default function VideoView() {
  const t = useOverlayStore((s) => s.t)
  const [src, setSrc] = useState<string | null>(null)
  // Hasta que se consulta la URL pendiente no se sabe si hay vídeo o no.
  const [loaded, setLoaded] = useState(false)
  const source = useMemo(() => videoSourceFor(src), [src])
  const [scale, setScale] = useState(() =>
    Math.min((window.innerWidth - 0) / PLAYER_W, (window.innerHeight - 32) / PLAYER_H)
  )
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    window.electronAPI.getPendingVideo()
      // StrictMode repite el efecto: la 2.ª lectura de la URL pendiente llega vacía y no debe borrar la 1.ª.
      .then((url) => { if (url) setSrc(url); setLoaded(true) })
      .catch(() => setLoaded(true))
    const un = window.electronAPI.onVideoUrl((url) => { setSrc(url); setLoaded(true) })
    return () => { if (typeof un === 'function') un() }
  }, [])

  // El reproductor grande se escala al tamaño real de la ventana
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width > 0 && height > 0) setScale(Math.min(width / PLAYER_W, height / PLAYER_H))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [src])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.electronAPI.closeVideo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="no-drag flex h-screen w-screen flex-col border border-t8-border bg-black">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-t8-border bg-t8-graphite px-2">
        <span className="flex min-w-0 items-center gap-1.5 font-hud text-[10px] uppercase tracking-widest text-t8-text-2">
          <span className="inline-block h-2.5 w-[3px] flex-shrink-0 rounded-full bg-t8-red" />
          <span className="truncate">{t('video.title')}</span>
        </span>
        <div className="flex flex-shrink-0 items-center gap-1">
          {/* Respaldo: si el embed falla (vídeo con reproducción restringida),
              se abre en el navegador con un clic */}
          {src && (
            <button
              onClick={() => window.electronAPI.openExternal(src)}
              className="flex cursor-pointer items-center gap-1 rounded-t8 border border-t8-info/25 px-1.5 py-0.5 font-hud text-[9px] text-t8-info/80 transition-colors hover:border-t8-info/50 hover:text-t8-info"
              title={t('tips.open_youtube')}
            >
              <Icon name="upload" size={9} /> YouTube
            </button>
          )}
          <button
            onClick={() => window.electronAPI.closeVideo()}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 transition-colors hover:bg-t8-error/20 hover:text-t8-error"
            title={t('tips.close_escape')}
            aria-label={t('tips.close_escape')}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      </div>
      <div ref={containerRef} className="flex flex-1 items-center justify-center overflow-hidden bg-black">
        {!loaded ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-t8-text-2/50">
            <Icon name="video" size={28} />
            <span className="font-hud text-xs uppercase tracking-widest">{t('video.loading')}</span>
          </div>
        ) : !src ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center text-t8-text-2/60">
            <Icon name="video" size={28} />
            <span className="font-hud text-xs uppercase tracking-widest">{t('video.empty')}</span>
            <span className="font-hud text-[10px] text-t8-text-2/40">{t('video.empty_hint')}</span>
          </div>
        ) : source?.kind === 'youtube' ? (
          <iframe
            src={source.embedUrl}
            width={PLAYER_W}
            height={PLAYER_H}
            title={t('tips.video')}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{
              border: 0,
              flexShrink: 0,
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
            }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-t8-text-2/70">
            <Icon name="video" size={28} />
            <span className="font-hud text-xs uppercase tracking-widest text-t8-warning">
              {t(`video.unsupported_${source?.reason ?? 'invalid'}`)}
            </span>
            <button
              onClick={() => window.electronAPI.openExternal(src)}
              className="mt-1 flex cursor-pointer items-center gap-1 rounded-t8 border border-t8-info/40 px-2 py-1 font-hud text-[10px] text-t8-info transition-colors hover:border-t8-info/70"
            >
              <Icon name="upload" size={9} /> {t('tips.open_youtube')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
