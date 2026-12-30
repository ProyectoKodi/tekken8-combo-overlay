import { useEffect, useMemo, useRef, useState } from 'react'
import type { RankData } from '../types/rank'
import { bannerBackground, bannerPortrait, bannerRankArt } from '../utils/bannerAssets'
import { fighterImage } from '../utils/fighterData'
import { generateProfileCard } from '../utils/profileCard'
import { playerDisplayName } from '../utils/bannerLookup'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import Icon from './ui/Icon'

interface Props {
  profile: RankData
  onEdit?: () => void
  /** F4.28: altura configurable del panel (px). */
  height?: number
  /** F4.28: oculta los rótulos secundarios cuando el HUD lo pide. */
  showCaption?: boolean
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

/** Desvanece el borde inferior del retrato para que no corte en seco. */
const PORTRAIT_MASK = 'linear-gradient(to top, transparent 0%, #000 14%, #000 100%)'

export default function PlayerBanner({ profile, onEdit, height = 64, showCaption = true }: Props) {
  const t = useOverlayStore((s) => s.t)
  const customBannerUrl = useOverlayStore((s) => s.customBannerUrl)
  const customPortraitUrl = useOverlayStore((s) => s.customPortraitUrl)
  const [bgFailed, setBgFailed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const seed = profile.mainChar || profile.playerName || 'tekken'
  const customBg = useMemo(() => bannerBackground(profile.background, seed, customBannerUrl), [profile.background, seed, customBannerUrl])
  const autoBg = useMemo(() => bannerBackground(undefined, seed), [seed])
  // Si el fondo propio falla (archivo borrado/corrupto) se cae al automático:
  // nunca se queda en negro.
  const background = bgFailed || !customBg ? autoBg : customBg
  useEffect(() => { setBgFailed(false) }, [customBg, profile.background])
  const portrait = useMemo(() => customPortraitUrl || fighterImage(profile.mainChar) || bannerPortrait(profile.mainChar), [customPortraitUrl, profile.mainChar])
  const rankArt = useMemo(() => bannerRankArt(profile.rank), [profile.rank])

  // Exportar/importar perfil en archivo JSON (sin diálogo nativo: descarga y selector del navegador).
  // La clave de ewgf nunca sale en el archivo: es un secreto personal.
  const importInputRef = useRef<HTMLInputElement>(null)
  const handleCard = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      const blob = await generateProfileCard(profile, portrait)
      if (!blob) throw new Error('canvas')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `tekken8-perfil-${Date.now()}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
      pushToast(t('toasts.exported'), 'ok')
    } catch {
      pushToast(t('toasts.export_error'), 'error')
    }
  }
  const setRankData = useOverlayStore((s) => s.setRankData)
  const handleExport = (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      const data: Record<string, unknown> = { ...profile }
      delete data.ewgfApiKey
      const blob = new Blob([JSON.stringify({ app: 'tekken8-combo-overlay', version: 1, profile: data }, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `tekken8-perfil-${Date.now()}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
      pushToast(t('toasts.exported'), 'ok')
    } catch {
      pushToast(t('toasts.export_error'), 'error')
    }
  }
  const handleImport = (e: React.MouseEvent) => {
    e.stopPropagation()
    importInputRef.current?.click()
  }
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text())
      const data = parsed?.profile
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('formato no válido')
      // Se conserva la clave ewgf local: el archivo no la contiene
      setRankData({ ...data, ewgfApiKey: profile.ewgfApiKey })
      pushToast(t('toasts.imported'), 'ok')
    } catch {
      pushToast(t('toasts.import_error'), 'error')
    }
  }

  return (
    <div className="relative w-full overflow-hidden rounded-t8-lg border border-t8-border bg-t8-graphite/70 no-drag" style={{ height }}>
      {background && (
        <img src={background} alt="" onError={() => setBgFailed(true)} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      )}

      {/* Luz cálida detrás del retrato y degradados suaves: el fondo respira */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[150px] bg-[radial-gradient(circle_at_30%_80%,rgba(251,191,36,0.16),transparent_68%)]" />
      {/* Degradados suaves: el fondo se ve, el texto queda legible en la franja izquierda */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/25 to-black/30" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

      <div className="relative flex h-full">
        {/* Retrato del personaje principal, fundido con el fondo. */}
        <div className="relative w-[104px] shrink-0">
          {portrait ? (
            <img
              src={portrait}
              alt={profile.mainChar}
              draggable={false}
              className="absolute bottom-0 left-1/2 h-full w-[104px] -translate-x-1/2 object-contain object-bottom drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]"
              style={{ maskImage: PORTRAIT_MASK, WebkitMaskImage: PORTRAIT_MASK }}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-3xl font-black text-white/20">
              {initials(profile.mainChar || profile.playerName || '?')}
            </div>
          )}
        </div>

        {/* Datos del jugador */}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-1.5 pr-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="min-w-0 truncate font-hud text-[18px] font-semibold leading-tight tracking-wide text-t8-text drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              {playerDisplayName(profile.playerName, t('labels.player_default'))}
            </h2>
            {onEdit && (
              <div className="relative flex flex-shrink-0 items-center gap-1">
                {/* F4.22/F4.23: acción principal del banner, dentro de él.
                    Fondo rojo sólido: contraste garantizado sobre cualquier fondo. */}
                <button
                  onClick={onEdit}
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-t8 border border-t8-red/50 bg-t8-red text-white shadow-t8-inset transition-colors duration-150 hover:bg-t8-red-bright active:translate-y-px active:bg-t8-red/80"
                  title={t('tips.edit_profile')}
                  aria-label={t('tips.edit_profile')}
                >
                  <Icon name="pencil" size={11} />
                </button>
                {/* Exportar/importar van en un menú secundario para no competir con la acción principal */}
                <button
                  onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v) }}
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-t8 border border-t8-border-hi bg-t8-graphite/60 font-hud text-[12px] leading-none text-t8-text shadow-t8-inset transition-colors duration-150 hover:bg-t8-border-hi"
                  aria-label={t('tips.export_profile')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  ⋯
                </button>
                <input ref={importInputRef} type="file" accept="application/json,.json" className="hidden" onChange={onImportFile} />
                {menuOpen && (
                  <div role="menu" className="absolute right-0 top-full z-10 mt-1 flex flex-col overflow-hidden rounded-t8 border border-t8-border-hi bg-t8-graphite shadow-t8-card">
                    <button role="menuitem" onClick={(e) => { setMenuOpen(false); void handleExport(e) }} className="cursor-pointer whitespace-nowrap px-3 py-1.5 text-left font-hud text-[10px] uppercase tracking-wider text-t8-text hover:bg-white/5">
                      {t('tips.export_profile')}
                    </button>
                    <button role="menuitem" onClick={(e) => { setMenuOpen(false); void handleCard(e) }} className="cursor-pointer whitespace-nowrap px-3 py-1.5 text-left font-hud text-[10px] uppercase tracking-wider text-t8-text-2 hover:bg-white/5 hover:text-t8-text">
                      {t('tips.export_card')}
                    </button>
                    <button role="menuitem" onClick={(e) => { setMenuOpen(false); void handleImport(e) }} className="cursor-pointer whitespace-nowrap px-3 py-1.5 text-left font-hud text-[10px] uppercase tracking-wider text-t8-text hover:bg-white/5">
                      {t('tips.import_profile')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Solo se muestran los campos configurados: nada de huecos vacíos. */}
          {profile.tekkenIdCode && (
            <button
              onClick={() => navigator.clipboard.writeText(profile.tekkenIdCode).catch((err) => console.warn('[overlay] operación omitida:', err))}
              className="block max-w-full truncate text-left font-mono text-[12px] text-t8-text-2 hover:text-t8-text"
              title={t('tips.copy_id')}
            >
              ID Tekken: {profile.tekkenIdCode}
            </button>
          )}

          {(profile.steamId || profile.steamUser) && (
            <div className="flex min-w-0 items-center gap-1.5 font-hud text-[11px] text-t8-text">
              {profile.steamId && /^7656119\d{10}$/.test(profile.steamId) && (
                <button
                  onClick={() => window.electronAPI.openExternal(`https://steamcommunity.com/profiles/${profile.steamId}`)}
                  className="min-w-0 truncate font-mono text-t8-text-2 underline-offset-2 hover:text-t8-text hover:underline"
                  title={t('ui.steam_profile')}
                >
                  Steam ID: {profile.steamId}
                </button>
              )}
              {profile.steamId && !/^7656119\d{10}$/.test(profile.steamId) && (
                <span className="min-w-0 truncate font-mono text-t8-text-2" title={t('profile.steam_id')}>
                  Steam ID: {profile.steamId}
                </span>
              )}
              {profile.steamId && profile.steamUser && <span className="text-t8-text-2">·</span>}
              {profile.steamUser && <span className="truncate font-semibold">{profile.steamUser}</span>}
            </div>
          )}

          {profile.profileUrl && /^https:\/\//i.test(profile.profileUrl) && (
            <button
              onClick={() => window.electronAPI.openExternal(profile.profileUrl ?? '')}
              className="w-fit font-hud text-[10px] uppercase tracking-wider text-t8-text-2 underline-offset-2 hover:text-t8-text hover:underline"
            >
              {t('stats.open_profile')}
            </button>
          )}

          {profile.message && (
            <p className="truncate text-[10px] italic text-t8-text-2/70">“{profile.message}”</p>
          )}
        </div>

        {/* Rango */}
        <div className="flex w-[132px] shrink-0 flex-col items-center justify-center gap-0.5 pr-2">
          {rankArt ? (
            <img
              src={rankArt}
              alt={profile.rank}
              draggable={false}
              className="max-h-[78%] w-[120px] object-contain drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)]"
            />
          ) : (
            <span className="text-center font-hud text-sm font-black uppercase leading-tight text-t8-favorite">{profile.rank || t('ui.no_rank')}</span>
          )}
          <span className="font-hud text-[10px] uppercase tracking-[0.15em] text-t8-text drop-shadow-[0_1px_3px_rgba(0,0,0,1)]">{showCaption ? t('profile.rank_current') : ''}</span>
        </div>
      </div>
    </div>
  )
}
