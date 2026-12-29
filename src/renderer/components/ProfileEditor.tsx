import { useEffect, useMemo, useRef, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { DEFAULT_PROFILE, type RankData } from '../types/rank'
import { BACKGROUND_OPTIONS, PORTRAIT_OPTIONS, RANK_OPTIONS } from '../utils/bannerAssets'
import { validateCustomImage } from '../utils/bannerLookup'
import { ewgfErrorKey, ewgfPlayerCode } from '../utils/ewgf'
import type { DiscordIdentity } from '../electron'
import PlayerBanner from './PlayerBanner'
import Icon from './ui/Icon'
import Button from './ui/Button'

interface Props {
  open: boolean
  onClose: () => void
}

type SectionId = 'character' | 'background' | 'rank' | 'custom'

const SECTIONS: Array<{ id: SectionId; labelKey: string; icon: Parameters<typeof Icon>[0]['name'] }> = [
  { id: 'character', labelKey: 'profile.section_character', icon: 'eye' },
  { id: 'background', labelKey: 'profile.section_background', icon: 'video' },
  { id: 'rank', labelKey: 'profile.section_rank', icon: 'trophy' },
  { id: 'custom', labelKey: 'profile.section_custom', icon: 'upload' },
]

/**
 * Editor del Perfil del jugador (F4.19-B, rediseñado en F4.20-B).
 *
 * Reutiliza las galerías ya resueltas por Vite (`bannerAssets.ts`) y el banner
 * existente como vista previa. Los cambios de personaje/fondo/rango se aplican
 * en un borrador y solo se persisten al pulsar Guardar (`setRankData`, que ya
 * valida y escribe en Rust). Las imágenes propias se guardan al elegirlas en un
 * archivo aparte gestionado por Rust, nunca dentro de `user-prefs.json`.
 */
export default function ProfileEditor({ open, onClose }: Props) {
  const rankData = useOverlayStore((s) => s.rankData)
  const setRankData = useOverlayStore((s) => s.setRankData)
  const customBannerUrl = useOverlayStore((s) => s.customBannerUrl)
  const customPortraitUrl = useOverlayStore((s) => s.customPortraitUrl)
  const setCustomBannerUrlLocal = useOverlayStore((s) => s.setCustomBannerUrlLocal)
  const setCustomPortraitUrl = useOverlayStore((s) => s.setCustomPortraitUrl)
  const t = useOverlayStore((s) => s.t)

  const [section, setSection] = useState<SectionId>('character')
  const [busy, setBusy] = useState(false)
  // F4.21-B: cuenta de Discord (opcional). Solo identidad pública en el renderer.
  const [discord, setDiscord] = useState<DiscordIdentity | null>(null)
  const [discordBusy, setDiscordBusy] = useState(false)
  const [discordNotice, setDiscordNotice] = useState<string | null>(null)
  // Comprueba la clave escrita sin guardarla: ok, aviso (clave aceptada pero el ID o el límite fallan) o error
  const [keyCheck, setKeyCheck] = useState<{ status: 'idle' | 'loading' | 'ok' | 'warn' | 'error'; errorKey?: string }>({ status: 'idle' })
  const [draft, setDraft] = useState<RankData>(() => ({ ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) }))
  const bannerInput = useRef<HTMLInputElement>(null)
  const portraitInput = useRef<HTMLInputElement>(null)

  // Cada apertura parte del perfil real: no se arrastran borradores cancelados.
  useEffect(() => {
    if (open) setDraft({ ...DEFAULT_PROFILE, ...((rankData as Partial<RankData>) ?? {}) })
  }, [open, rankData])

  // La identidad de Discord se relee al abrir (no forma parte del borrador:
  // conectarse/desconectarse es inmediato y no se descarta al cancelar).
  useEffect(() => {
    if (!open) return
    setDiscordNotice(null)
    window.electronAPI
      .getDiscordIdentity()
      .then(setDiscord)
      .catch((error: unknown) => console.error('[discord] no se pudo leer la identidad:', error))
  }, [open])

  const preview = useMemo(() => draft, [draft])
  if (!open) return null

  const patch = (partial: Partial<RankData>) => setDraft((prev) => ({ ...prev, ...partial }))

  const verifyEwgfKey = async () => {
    const key = (draft.ewgfApiKey ?? '').trim()
    const code = ewgfPlayerCode(draft.profileUrl)
    if (!key || !code) return
    setKeyCheck({ status: 'loading' })
    try {
      await window.electronAPI.fetchEwgfBattles(code, key)
      setKeyCheck({ status: 'ok' })
    } catch (error) {
      const errorKey = ewgfErrorKey(error)
      // Con clave aceptada, el fallo es del ID o del límite; con clave rechazada o sin red, es error
      const keyAccepted = errorKey === 'stats.ewgf_error_not_found' || errorKey === 'stats.ewgf_error_id' || errorKey === 'stats.ewgf_error_rate'
      setKeyCheck({ status: keyAccepted ? 'warn' : 'error', errorKey })
    }
  }

  const save = () => {
    setRankData(draft)
    onClose()
  }

  const pickImage = (slot: 'banner' | 'portrait') => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const check = validateCustomImage({ type: file.type, size: file.size })
    if (!check.ok) {
      pushToast(t(check.error === 'type' ? 'profile.invalid_type' : 'profile.invalid_size'), 'error', 5000)
      return
    }
    const reader = new FileReader()
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? '')
      setBusy(true)
      try {
        await window.electronAPI.saveCustomImage(slot, dataUrl)
        if (slot === 'banner') setCustomBannerUrlLocal(dataUrl)
        else setCustomPortraitUrl(dataUrl)
        pushToast(t('profile.image_saved'), 'ok')
      } catch (error) {
        console.error('[profile] no se pudo guardar la imagen:', error)
        pushToast(t('profile.image_error'), 'error', 5000)
      } finally {
        setBusy(false)
      }
    }
    reader.onerror = () => pushToast(t('profile.image_error'), 'error', 5000)
    reader.readAsDataURL(file)
  }

  const restoreImage = async (slot: 'banner' | 'portrait') => {
    setBusy(true)
    try {
      await window.electronAPI.clearCustomImage(slot)
      if (slot === 'banner') setCustomBannerUrlLocal('')
      else setCustomPortraitUrl('')
    } catch (error) {
      console.error('[profile] no se pudo restaurar la imagen:', error)
      pushToast(t('profile.image_error'), 'error', 5000)
    } finally {
      setBusy(false)
    }
  }

  // F4.21-B: conectar/desconectar Discord. Nunca se simula el éxito: si falta el
  // Client ID OAuth, Rust devuelve DISCORD_NOT_CONFIGURED y se informa.
  const connectDiscord = async () => {
    setDiscordBusy(true)
    setDiscordNotice(null)
    try {
      const identity = await window.electronAPI.startDiscordLogin()
      setDiscord(identity)
    } catch (error) {
      const detail = String(error)
      setDiscordNotice(
        detail.includes('DISCORD_NOT_CONFIGURED')
          ? t('profile.discord_not_configured')
          : detail.includes('puerto')
            ? t('profile.discord_port_busy')
            : t('profile.discord_error'),
      )
    } finally {
      setDiscordBusy(false)
    }
  }

  const disconnectDiscord = async () => {
    setDiscordBusy(true)
    setDiscordNotice(null)
    try {
      await window.electronAPI.disconnectDiscord()
      setDiscord(null)
    } catch (error) {
      console.error('[discord] no se pudo desconectar:', error)
      setDiscordNotice(t('profile.discord_error'))
    } finally {
      setDiscordBusy(false)
    }
  }

  const tile = (selected: boolean) =>
    `relative overflow-hidden rounded-t8 border transition-colors duration-120 ${
      selected ? 'border-t8-red ring-1 ring-t8-red shadow-t8-glow' : 'border-t8-border hover:border-t8-border-hi hover:bg-white/5'
    }`

  const inputStyle =
    'rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-mono text-[11px] text-t8-text outline-none transition-colors focus:border-t8-red placeholder:text-t8-text-2/30'

  const sectionButton = (active: boolean) =>
    `flex items-center gap-1 rounded-t8 border px-2.5 py-1 font-hud text-[10px] uppercase tracking-wider transition-colors duration-120 ${
      active
        ? 'border-t8-red/70 bg-t8-red/20 text-t8-red'
        : 'border-t8-border bg-transparent text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
    }`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 no-drag">
      <div role="dialog" aria-modal="true" aria-label={t('profile.title')} className="flex max-h-[94vh] w-full max-w-2xl flex-col rounded-t8-lg border border-t8-border-hi bg-t8-graphite font-hud text-t8-text shadow-t8-panel">
        <div className="flex items-center justify-between border-b border-t8-border px-4 py-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-t8-red">
            <span className="inline-block h-3 w-[3px] rounded-full bg-t8-red" />
            {t('profile.title')}
          </h3>
          <button onClick={onClose} className="cursor-pointer rounded p-0.5 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" aria-label={t('tips.close_window')}>
            <Icon name="close" size={14} />
          </button>
        </div>

        {/* Vista previa en vivo del banner */}
        <div className="px-4 pt-3">
          <p className="mb-1 text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.preview')}</p>
          <PlayerBanner profile={preview} />
        </div>

        {/* F4.20-F: datos manuales del jugador, editables en el borrador.
            Se guardan con el resto del perfil al pulsar Guardar. */}
        <div className="grid grid-cols-2 gap-2 px-4 pt-2">
          {/* F4.21-E: el nombre es editable y es el que muestra el encabezado
              del banner; se guarda con el resto del perfil. */}
          <label className="col-span-2 flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.player_name')}</span>
            <input
              type="text"
              value={draft.playerName}
              onChange={(e) => patch({ playerName: e.target.value })}
              placeholder={t('profile.player_name_placeholder')}
              autoComplete="off"
              className={inputStyle}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.tekken_id')}</span>
            <input
              type="text"
              value={draft.tekkenIdCode}
              onChange={(e) => patch({ tekkenIdCode: e.target.value })}
              placeholder={t('profile.tekken_id_placeholder')}
              spellCheck={false}
              autoComplete="off"
              className={inputStyle}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.steam_user')}</span>
            <input
              type="text"
              value={draft.steamUser ?? ''}
              onChange={(e) => patch({ steamUser: e.target.value })}
              placeholder={t('profile.steam_user_placeholder')}
              spellCheck={false}
              autoComplete="off"
              className={inputStyle}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.steam_id')}</span>
            <input
              type="text"
              inputMode="numeric"
              value={draft.steamId ?? ''}
              onChange={(e) => patch({ steamId: e.target.value.replace(/\D/g, '').slice(0, 17) })}
              placeholder="76561198000000000"
              spellCheck={false}
              autoComplete="off"
              className={inputStyle}
            />
          </label>
          <label className="col-span-2 flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.profile_url')}</span>
            <input
              type="url"
              value={draft.profileUrl ?? ''}
              onChange={(e) => patch({ profileUrl: e.target.value.trim() })}
              placeholder={t('profile.profile_url_placeholder')}
              spellCheck={false}
              autoComplete="off"
              className={inputStyle}
            />
          </label>
          <label className="col-span-2 flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.ewgf_api_key')}</span>
            <input
              type="password"
              value={draft.ewgfApiKey ?? ''}
              onChange={(e) => {
                patch({ ewgfApiKey: e.target.value.trim() })
                setKeyCheck({ status: 'idle' })
              }}
              placeholder={t('profile.ewgf_api_key_placeholder')}
              spellCheck={false}
              autoComplete="off"
              className={inputStyle}
            />
            <span className="text-[9px] text-t8-text-2/50">{t('profile.ewgf_api_key_hint')}</span>
            {draft.ewgfApiKey && ewgfPlayerCode(draft.profileUrl) && (
              <span className="flex items-center gap-2 pt-0.5">
                <Button size="xs" onClick={verifyEwgfKey}>{t('profile.ewgf_key_verify')}</Button>
                {keyCheck.status === 'loading' && <span className="text-[10px] text-t8-text-2/60">{t('stats.loading')}</span>}
                {keyCheck.status === 'ok' && <span className="text-[10px] text-t8-success">{t('profile.ewgf_key_valid')}</span>}
                {keyCheck.status === 'warn' && keyCheck.errorKey && (
                  <span className="text-[10px] text-t8-text-2/80">{t(keyCheck.errorKey)}</span>
                )}
                {keyCheck.status === 'error' && keyCheck.errorKey && (
                  <span className="text-[10px] text-t8-error">{t(keyCheck.errorKey)}</span>
                )}
              </span>
            )}
          </label>
        </div>

        {/* F4.21-B: cuenta de Discord, visualmente separada del nombre del perfil
            de Tekken (no lo sobrescribe). Opcional: la app sigue en modo local. */}
        <div className="mx-4 mt-2 flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-carbon/60 px-2 py-1.5">
          {discord?.avatarUrl ? (
            <img src={discord.avatarUrl} alt="" className="h-7 w-7 flex-shrink-0 rounded-full border border-t8-border-hi object-cover" />
          ) : (
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-t8-border text-t8-text-2">
              <Icon name="chat" size={12} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-[9px] uppercase tracking-widest text-t8-text-2/60">
              <span className={`h-1.5 w-1.5 rounded-full ${discord ? 'bg-t8-success' : 'bg-t8-text-2/30'}`} />
              Discord
            </p>
            <p className="truncate font-mono text-[11px] text-t8-text">
              {discord ? discord.username : t('profile.discord_not_connected')}
            </p>
            {discordNotice && <p className="truncate text-[9px] text-t8-warning">{discordNotice}</p>}
            {discordBusy && !discord && !discordNotice && (
              <p className="truncate text-[9px] text-t8-info">{t('profile.discord_waiting')}</p>
            )}
          </div>
          {discord ? (
            <Button size="xs" variant="danger" disabled={discordBusy} onClick={disconnectDiscord}>
              {t('profile.discord_disconnect')}
            </Button>
          ) : (
            <Button size="xs" disabled={discordBusy} onClick={connectDiscord}>
              {discordBusy ? t('profile.discord_connecting') : t('profile.discord_connect')}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 px-4 py-2">
          {SECTIONS.map((s) => (
            <button key={s.id} onClick={() => setSection(s.id)} className={sectionButton(section === s.id)} aria-pressed={section === s.id}>
              <Icon name={s.icon} size={11} />
              {t(s.labelKey)}
            </button>
          ))}
        </div>

        <div className="min-h-[180px] flex-1 overflow-y-auto px-4 pb-2">
          {section === 'character' && (
            <>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{PORTRAIT_OPTIONS.length} {t('profile.available')}</span>
                <div className="flex gap-1">
                  <Button size="xs" disabled={busy} onClick={() => portraitInput.current?.click()}>
                    {customPortraitUrl ? t('profile.replace_file') : t('profile.pick_file')}
                  </Button>
                  {customPortraitUrl && (
                    <Button size="xs" variant="danger" disabled={busy} onClick={() => restoreImage('portrait')}>
                      {t('profile.restore')}
                    </Button>
                  )}
                </div>
              </div>
              <input ref={portraitInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickImage('portrait')} />
              <div className="grid grid-cols-6 gap-1.5">
                {PORTRAIT_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    title={option.label}
                    onClick={() => patch({ mainChar: option.label })}
                    className={tile(draft.mainChar === option.label)}
                  >
                    <img src={option.url} alt={option.label} draggable={false} className="aspect-[5/6] w-full object-cover object-top" />
                    <span className="block truncate px-0.5 py-0.5 text-[9px] text-t8-text-2">{option.label}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {section === 'background' && (
            <>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-widest text-t8-text-2/60">{BACKGROUND_OPTIONS.length} {t('profile.available')}</span>
                <Button size="xs" onClick={() => patch({ background: '' })}>
                  {t('profile.default')}
                </Button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {BACKGROUND_OPTIONS.map((option) => (
                  <button key={option.id} onClick={() => patch({ background: option.id })} className={tile(draft.background === option.id)}>
                    <img src={option.url} alt={option.id} draggable={false} loading="lazy" className="aspect-[16/9] w-full object-cover" />
                    <span className="block truncate px-0.5 py-0.5 text-[9px] text-t8-text-2">{option.id}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {section === 'rank' && (
            <div className="grid grid-cols-4 gap-1.5">
              {RANK_OPTIONS.map((option) => (
                <button key={option.id} title={option.label} onClick={() => patch({ rank: option.label })} className={tile(draft.rank === option.label)}>
                  <img src={option.url} alt={option.label} draggable={false} loading="lazy" className="aspect-[2/1] w-full object-cover" />
                  <span className="block truncate px-0.5 py-0.5 text-[9px] text-t8-text-2">{option.label}</span>
                </button>
              ))}
            </div>
          )}

          {section === 'custom' && (
            <div className="flex flex-col gap-3">
              <div>
                <p className="mb-1 text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.custom_banner')}</p>
                <div className="flex items-center gap-2">
                  <Button size="xs" disabled={busy} onClick={() => bannerInput.current?.click()}>
                    {customBannerUrl ? t('profile.replace_file') : t('profile.pick_file')}
                  </Button>
                  {customBannerUrl && (
                    <Button size="xs" variant="danger" disabled={busy} onClick={() => restoreImage('banner')}>
                      {t('profile.restore')}
                    </Button>
                  )}
                </div>
                <input ref={bannerInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickImage('banner')} />
                {customBannerUrl && <img src={customBannerUrl} alt="" className="mt-2 max-h-28 w-full rounded-t8 border border-t8-border object-cover" />}
              </div>
              <div>
                <p className="mb-1 text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('profile.custom_portrait')}</p>
                <div className="flex items-center gap-2">
                  <Button size="xs" disabled={busy} onClick={() => portraitInput.current?.click()}>
                    {customPortraitUrl ? t('profile.replace_file') : t('profile.pick_file')}
                  </Button>
                  {customPortraitUrl && (
                    <Button size="xs" variant="danger" disabled={busy} onClick={() => restoreImage('portrait')}>
                      {t('profile.restore')}
                    </Button>
                  )}
                </div>
                {customPortraitUrl && <img src={customPortraitUrl} alt="" className="mt-2 h-24 rounded-t8 border border-t8-border" />}
              </div>
              <p className="text-[9px] text-t8-text-2/50">PNG, JPG o WebP · máx. 2 MiB. {t('profile.custom_hint')}</p>
            </div>
          )}
        </div>

        <div className="flex gap-2 border-t border-t8-border px-4 py-3">
          <Button variant="secondary" size="md" onClick={onClose} className="flex-1">
            {t('profile.cancel')}
          </Button>
          <Button variant="primary" size="md" onClick={save} className="flex-1">
            {t('profile.save')}
          </Button>
        </div>
      </div>
    </div>
  )
}
