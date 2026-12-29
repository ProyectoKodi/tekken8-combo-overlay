import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'xs' | 'sm' | 'md'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-t8-red text-white border-t8-red hover:bg-t8-red-bright hover:border-t8-red-bright shadow-t8-inset',
  secondary: 'bg-t8-graphite text-t8-text-2 border-t8-border-hi hover:text-t8-text hover:border-t8-red/60',
  ghost: 'bg-transparent text-t8-text-2 border-transparent hover:bg-white/5 hover:text-t8-text',
  danger: 'bg-transparent text-t8-error border-t8-error/40 hover:bg-t8-error/10 hover:border-t8-error',
}

const SIZES: Record<Size, string> = {
  xs: 'text-[9px] px-1.5 py-0.5 gap-1',
  sm: 'text-[10px] px-2 py-1 gap-1',
  md: 'text-[11px] px-3 py-1.5 gap-1.5',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  children: ReactNode
}

/** Botón del sistema Tekken 8: una sola forma para todas las variantes. */
export default function Button({ variant = 'secondary', size = 'sm', className = '', children, ...rest }: Props) {
  return (
    <button
      {...rest}
      className={`inline-flex cursor-pointer items-center justify-center rounded-t8 border font-hud font-bold uppercase tracking-wider transition-colors duration-120 disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    >
      {children}
    </button>
  )
}
