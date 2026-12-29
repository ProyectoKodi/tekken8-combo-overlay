import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  className?: string
  /** Superficie elevada (paneles destacados) frente a la base. */
  elevated?: boolean
}

/** Superficie base del sistema: grafito con borde metálico fino. */
export default function Panel({ children, className = '', elevated = false }: Props) {
  return (
    <div
      className={`rounded-t8 border ${
        elevated ? 'border-t8-border-hi bg-t8-elevated shadow-t8-inset' : 'border-t8-border bg-t8-graphite'
      } ${className}`}
    >
      {children}
    </div>
  )
}
