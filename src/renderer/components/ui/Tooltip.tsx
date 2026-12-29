import type { ReactNode } from 'react'

interface Props {
  label: string
  children: ReactNode
  /** Posición del globo respecto al elemento. */
  side?: 'top' | 'bottom' | 'left' | 'right'
}

/**
 * Tooltip ligero sin portal: el globo se posiciona con `absolute` sobre el
 * contenedor y aparece en hover/focus tras un breve retardo (solo al mostrar;
 * al salir desaparece al instante). Para textos cortos de ayuda.
 *
 * `pointer-events-none` garantiza que nunca bloquea el clic del icono.
 * En la cabecera superior se usa `side="bottom"` para que no lo recorte el
 * borde de la ventana. En la barra lateral de iconos se usa `side="right"`.
 */
export default function Tooltip({ label, children, side = 'top' }: Props) {
  const position =
    side === 'right'
      ? 'left-full top-1/2 ml-2 -translate-y-1/2'
      : side === 'left'
        ? 'right-full top-1/2 mr-2 -translate-y-1/2'
        : side === 'top'
          ? 'bottom-full left-1/2 mb-1 -translate-x-1/2'
          : 'top-full left-1/2 mt-1 -translate-x-1/2'

  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-[60] whitespace-nowrap rounded border border-t8-border-hi bg-t8-carbon px-1.5 py-0.5 font-hud text-[10px] text-t8-text opacity-0 shadow-t8-panel transition-opacity duration-120 group-hover/tip:opacity-100 group-hover/tip:delay-300 group-focus-within/tip:opacity-100 group-focus-within/tip:delay-300 ${position}`}
      >
        {label}
      </span>
    </span>
  )
}
