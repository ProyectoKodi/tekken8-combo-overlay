import type { ReactNode } from 'react'
import { useOverlayStore } from '../../store/overlayStore'
import Icon from './Icon'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Ancho máximo del panel; por defecto `max-w-md`. */
  maxWidth?: string
  /** Si es false no se renderiza nada (permite montarlo siempre). */
  open?: boolean
}

/**
 * Modal compartido: overlay oscuro, panel grafito con cabecera de acento.
 * No cierra al hacer clic fuera (los modales previos de la app solo cerraban
 * con su botón), y conserva el foco dentro del panel.
 */
export default function Modal({ title, onClose, children, footer, maxWidth = 'max-w-md', open = true }: Props) {
  const t = useOverlayStore((s) => s.t)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 no-drag">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[90vh] w-full flex-col rounded-t8-lg border border-t8-border-hi bg-t8-graphite text-t8-text shadow-t8-panel ${maxWidth}`}
      >
        <header className="flex items-center justify-between border-b border-t8-border px-4 py-2">
          <h3 className="font-hud text-xs font-bold uppercase tracking-widest text-t8-red">{title}</h3>
          <button
            onClick={onClose}
            className="cursor-pointer rounded p-0.5 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text"
            aria-label={t('tips.close_window')}
          >
            <Icon name="close" size={14} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <footer className="border-t border-t8-border px-4 py-3">{footer}</footer>}
      </div>
    </div>
  )
}
