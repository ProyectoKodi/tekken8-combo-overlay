import type { ReactNode } from 'react'
import Icon, { type IconName } from './Icon'

interface Props {
  title: string
  hint?: string
  icon?: IconName
  action?: ReactNode
  className?: string
}

/** Estado vacío uniforme: icono lineal en disco grafito, título y pista, sin emojis. */
export default function EmptyState({ title, hint, icon = 'search', action, className = '' }: Props) {
  return (
    <div className={`flex flex-col items-center justify-center gap-1.5 px-4 py-7 text-center ${className}`}>
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-t8-border bg-t8-graphite/60">
        <Icon name={icon} size={17} className="text-t8-text-2/70" />
      </span>
      <p className="font-hud text-xs font-semibold uppercase tracking-wider text-t8-text/85">{title}</p>
      {hint && <p className="max-w-[260px] text-[10px] leading-snug text-t8-text-2/80">{hint}</p>}
      {action}
    </div>
  )
}
