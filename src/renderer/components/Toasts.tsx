import { useOverlayStore } from '../store/overlayStore'
import { useToastStore, type ToastType } from '../store/toastStore'
import Icon, { type IconName } from './ui/Icon'

const ICONS: Record<ToastType, IconName> = { ok: 'check', warn: 'help', error: 'close', info: 'chat' }

const TONE: Record<ToastType, { border: string; icon: string }> = {
  ok: { border: 'border-t8-success/40 bg-t8-graphite/95', icon: 'text-t8-success' },
  warn: { border: 'border-t8-warning/40 bg-t8-graphite/95', icon: 'text-t8-warning' },
  error: { border: 'border-t8-error/40 bg-t8-graphite/95', icon: 'text-t8-error' },
  info: { border: 'border-t8-info/30 bg-t8-graphite/95', icon: 'text-t8-info' },
}

/**
 * Notificaciones unificadas (esquina inferior derecha). Reemplaza los
 * textos efímeros dispersos ("¡Copiado!", estado de sync, errores…).
 * Un clic descarta el toast manualmente.
 */
export default function Toasts() {
  const t = useOverlayStore((s) => s.t)
  const toasts = useToastStore((s) => s.toasts)
  const remove = useToastStore((s) => s.remove)

  return (
    <div className="pointer-events-none fixed bottom-3 right-3 z-[100] flex flex-col items-end gap-2">
      {toasts.map((toast) => {
        const featured = !!toast.images?.length
        const tone = TONE[toast.type]
        return (
          <button
            key={toast.id}
            onClick={() => { remove(toast.id); toast.action?.() }}
            className={`toast pointer-events-auto flex cursor-pointer items-center rounded-t8 border text-left font-hud shadow-t8-panel transition-all hover:brightness-110 ${
              featured ? 'max-w-[360px] gap-3 py-2 pl-2 pr-4' : 'max-w-[280px] gap-2 px-3 py-2 text-[11px]'
            } ${tone.border}`}
            title={toast.action ? t('ui.view_new_combos') : t('ui.dismiss')}
          >
            {featured ? (
              <>
                <div className="flex -space-x-3">
                  {toast.images!.map((img) => (
                    <img
                      key={img}
                      src={img}
                      alt=""
                      draggable={false}
                      className="h-14 w-14 rounded-t8 border-2 border-t8-border-hi object-cover object-top shadow-lg"
                    />
                  ))}
                </div>
                <span className="text-[11px] font-bold leading-snug text-t8-text">{toast.message}</span>
              </>
            ) : (
              <>
                <Icon name={ICONS[toast.type]} size={12} className={`flex-shrink-0 ${tone.icon}`} />
                <span className="leading-snug text-t8-text/90">{toast.message}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
