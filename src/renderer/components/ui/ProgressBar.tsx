interface Props {
  value: number
  max?: number
  className?: string
  /** `accent` (rojo) por defecto; al 100 % siempre pasa a verde de éxito. */
  tone?: 'accent' | 'info'
}

/** Barra de progreso con riel grafito y relleno de acento. */
export default function ProgressBar({ value, max = 100, className = '', tone = 'accent' }: Props) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const fill = pct >= 100 ? 'bg-t8-success' : tone === 'accent' ? 'bg-t8-red' : 'bg-t8-info'
  return (
    <div
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={`h-1 overflow-hidden rounded-full bg-white/10 ${className}`}
    >
      <div className={`h-full rounded-full transition-all duration-180 ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  )
}
