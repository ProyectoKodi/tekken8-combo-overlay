import { useOverlayStore } from '../store/overlayStore'
import { visibleNavEntries } from '../navigation'
import Icon from './ui/Icon'
import Tooltip from './ui/Tooltip'

/**
 * F4.30 — Barra lateral de navegación.
 * F8.1 — Rediseño: solo iconos, ancho fijo de 64 px (`w-16`) y tooltips a la derecha.
 *
 * No crea un sistema paralelo: cambia `activeView` (el mismo estado de F4.24+) y
 * respeta la visibilidad configurada en el HUD modular de F4.28.
 */
export default function SideNav({
  onStatus,
  statusOpen,
  onNavigate,
}: {
  onStatus: () => void
  statusOpen: boolean
  onNavigate: () => void
}) {
  const activeView = useOverlayStore((s) => s.activeView)
  const setActiveView = useOverlayStore((s) => s.setActiveView)
  const hudConfig = useOverlayStore((s) => s.hudConfig)
  const t = useOverlayStore((s) => s.t)

  const visible = visibleNavEntries(hudConfig)

  return (
    <nav
      aria-label={t('nav.title')}
      className="no-drag flex w-[76px] flex-shrink-0 flex-col gap-1 border-r border-t8-border bg-t8-graphite/70 px-1.5 py-2"
    >
      {visible.map((entry) => {
        const active = !statusOpen && activeView === entry.view
        const label = t(entry.labelKey)
        const button = (
          <button
            onClick={() => { onNavigate(); setActiveView(entry.view) }}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
            className={`group relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-t8 py-2 transition-colors duration-150 active:translate-y-px ${
              active ? 'bg-t8-red/10 text-t8-text' : 'text-t8-text-2 hover:bg-t8-graphite/20 hover:text-t8-text'
            }`}
          >
            {/* Indicador rojo de sección activa */}
            <span
              aria-hidden="true"
              className={`absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full transition-colors ${active ? 'bg-t8-red' : 'bg-transparent group-hover:bg-t8-border-hi'}`}
            />
            <Icon name={entry.icon} size={20} className={`flex-shrink-0 ${active ? 'text-t8-red' : ''}`} />
            <span className="w-full truncate text-center font-hud text-[9px] font-semibold uppercase tracking-wide">
              {t(entry.shortLabelKey)}
            </span>
          </button>
        )
        return <Tooltip key={entry.view} label={label} side="right">{button}</Tooltip>
      })}

      {visible.length === 0 && (
        <span className="sr-only">{t('nav.empty')}</span>
      )}

      {/* Estado de la cuenta ewgf.gg: registro y perfil. Abre un panel, no cambia de sección. */}
      <div className="mt-auto border-t border-t8-border pt-2">
        <button
          onClick={onStatus}
          aria-label={t('nav.status')}
          aria-current={statusOpen ? 'page' : undefined}
          className={`group relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-t8 py-2 transition-colors duration-150 active:translate-y-px ${
            statusOpen ? 'bg-t8-red/10 text-t8-text' : 'text-t8-text-2 hover:bg-t8-graphite/20 hover:text-t8-text'
          }`}
        >
          <Icon name="user" size={20} className="flex-shrink-0" />
          <span className="w-full truncate text-center font-hud text-[9px] font-semibold uppercase tracking-wide">
            {t('nav.status')}
          </span>
        </button>
      </div>
    </nav>
  )
}
