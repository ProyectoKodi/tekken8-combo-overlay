import type { ReactNode } from 'react'

type Tone = 'default' | 'accent' | 'success' | 'warning' | 'error' | 'info'

const TONES: Record<Tone, string> = {
  default: 'bg-white/5 text-t8-text-2 border-t8-border-hi',
  accent: 'bg-t8-red/15 text-t8-red border-t8-red/40',
  success: 'bg-t8-success/15 text-t8-success border-t8-success/40',
  warning: 'bg-t8-warning/15 text-t8-warning border-t8-warning/40',
  error: 'bg-t8-error/15 text-t8-error border-t8-error/40',
  info: 'bg-t8-info/15 text-t8-info border-t8-info/40',
}

interface Props {
  children: ReactNode
  tone?: Tone
  className?: string
}

/** Etiqueta compacta con color semántico del sistema. */
export default function Badge({ children, tone = 'default', className = '' }: Props) {
  return (
    <span
      className={`inline-flex flex-shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-hud text-[9px] font-semibold leading-none ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}
