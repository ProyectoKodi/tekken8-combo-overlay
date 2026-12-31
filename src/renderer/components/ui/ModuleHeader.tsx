import type { ReactNode } from 'react'
import Icon, { type IconName } from './Icon'

interface Props {
  title: string
  icon?: IconName
  /** Metadatos o acciones alineados a la derecha (sin datos inventados). */
  meta?: ReactNode
  accent?: 'red' | 'orange'
  className?: string
}

/**
 * Cabecera de módulo unificada (F8.3): franja carbón, filo de acento Tekken,
 * título y metadatos/acciones a la derecha. Pensada para contenedores con
 * `px-3 py-2`: los márgenes negativos hacen que la franja ocupe todo el ancho.
 */
export default function ModuleHeader({ title, icon, meta, accent = 'red', className = '' }: Props) {
  const accentClass = accent === 'orange' ? 'bg-t8-orange' : 'bg-t8-red'
  return (
    <header
      className={`-mx-3 -mt-2 mb-0.5 flex min-h-[34px] flex-shrink-0 items-center gap-2 border-b border-t8-border/70 bg-t8-carbon/45 px-3 py-1.5 ${className}`}
    >
      <span className={`inline-block h-3.5 w-[3px] flex-shrink-0 rounded-full ${accentClass}`} aria-hidden="true" />
      {icon && <Icon name={icon} size={12} className="flex-shrink-0 text-t8-text-2/70" />}
      <h1 className="truncate font-hud text-xs font-bold uppercase tracking-[0.16em] text-t8-text">{title}</h1>
      {meta && (
        <div className="ml-auto flex min-w-0 flex-shrink-0 items-center gap-1.5 font-mono text-[9px] text-t8-text-2/70">
          {meta}
        </div>
      )}
    </header>
  )
}
