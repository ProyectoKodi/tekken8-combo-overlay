import { useEffect, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { normalizeGamepadPrefs, readGamepadPrefs, writeGamepadPrefs, type GamepadPrefs } from '../utils/gamepadPrefs'
import { DEFAULT_PAD_MAP, PAD_SOURCES, PAD_WIZARD_STEPS, advancePadWizard, risingPadSource, type GamepadState, type PadMap, type PadSource, type PadWizard } from '../utils/gamepadPad'
import { readAutoSyncEnabled, writeAutoSyncEnabled } from '../utils/autoSync'
import { readHighContrast, applyHighContrast } from '../utils/highContrast'
import { buildBackup, parseBackup, applyBackup } from '../utils/settingsBackup'
import { buildComboProgress, parseComboProgress } from '../utils/comboProgressBackup'
import { requestNotifyPermission } from '../utils/systemNotify'
import { pushToast } from '../store/toastStore'
import {
  HUD_PANELS,
  HUD_PRESET_IDS,
  HUD_SIZES,
  applyPreset,
  movePanel,
  orderedPanels,
  resetHudConfig,
  setDensity,
  setPanelSize,
  setShowTitles,
  togglePanel,
} from '../hud/hudLayout'
import Modal from './ui/Modal'
import Button from './ui/Button'
import Icon from './ui/Icon'

/**
 * F4.28 — Configuración del HUD modular.
 *
 * Usa las primitivas `ui/` y persiste con las acciones del store (clave propia
 * versionada). Los perfiles son puntos de partida editables; «Restaurar» vuelve
 * a la disposición predeterminada.
 */
export default function HudSettings() {
  const [gamepadPrefs, setGamepadPrefs] = useState<GamepadPrefs>(readGamepadPrefs)
  const [autoSync, setAutoSync] = useState(readAutoSyncEnabled)
  const [highContrast, setHighContrast] = useState(readHighContrast)
  // Asistente de mapeo: pide cada botón de Tekken y toma el primero que se pulse en el mando.
  const [wizard, setWizard] = useState<PadWizard | null>(null)
  useEffect(() => {
    if (!wizard) return
    let prev: GamepadState | null = null
    const unlisten = window.electronAPI.onGamepadState?.((state) => {
      const source = risingPadSource(prev, state)
      prev = state
      if (source) setWizard((w) => (w ? advancePadWizard(w, source) : w))
    })
    return () => { if (typeof unlisten === 'function') unlisten() }
    // Solo se engancha al iniciar o cancelar el asistente, no en cada paso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizard === null])
  useEffect(() => {
    if (wizard?.done) {
      updateGamepad({ padMap: wizard.draft })
      setWizard(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizard])
  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(buildBackup(localStorage), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tekken8-ajustes-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const importSettings = async (file: File) => {
    try {
      applyBackup(localStorage, parseBackup(await file.text()))
      window.location.reload()
    } catch {
      pushToast(t('hud.settings_invalid'), 'error', 5000)
    }
  }
  // Favoritos y aprendidos: solo IDs. Importar suma los que faltan y no quita ninguno.
  const exportProgress = () => {
    const { favoriteIds, learnedIds } = useOverlayStore.getState()
    const blob = new Blob([JSON.stringify(buildComboProgress(favoriteIds, learnedIds), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tekken8-progreso-combos-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const importProgress = async (file: File) => {
    try {
      const data = parseComboProgress(await file.text())
      let added = 0
      for (const id of new Set(data.favorites)) {
        if (!useOverlayStore.getState().favoriteIds.has(id)) { await useOverlayStore.getState().toggleFavorite(id); added++ }
      }
      for (const id of new Set(data.learned)) {
        if (!useOverlayStore.getState().learnedIds.has(id)) { await useOverlayStore.getState().toggleLearned(id); added++ }
      }
      pushToast(useOverlayStore.getState().t('hud.progress_imported', { n: added }), 'ok')
    } catch {
      pushToast(useOverlayStore.getState().t('hud.settings_invalid'), 'error', 5000)
    }
  }
  const updateGamepad = (patch: Partial<GamepadPrefs>) => {
    const next = normalizeGamepadPrefs({ ...gamepadPrefs, ...patch })
    setGamepadPrefs(next)
    writeGamepadPrefs(next)
  }
  const open = useOverlayStore((s) => s.showHudSettings)
  const setOpen = useOverlayStore((s) => s.setShowHudSettings)
  const config = useOverlayStore((s) => s.hudConfig)
  const setConfig = useOverlayStore((s) => s.setHudConfig)
  const activeView = useOverlayStore((s) => s.activeView)
  const t = useOverlayStore((s) => s.t)

  const ordered = orderedPanels(config)
  const stackable = ordered.filter((id) => HUD_PANELS[id].stackable && config.panels[id].visible)

  return (
    <Modal
      open={open}
      title={t('hud.title')}
      onClose={() => setOpen(false)}
      maxWidth="max-w-xl"
      footer={
        <div className="flex items-center gap-2">
          <Button size="xs" onClick={() => setConfig(resetHudConfig())}>
            <Icon name="back" size={10} /> {t('hud.restore')}
          </Button>
          <Button size="xs" variant="primary" className="ml-auto" onClick={() => setOpen(false)}>
            {t('hud.close')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {/* Perfiles predefinidos */}
        <div>
          <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('hud.presets')}</p>
          <div className="flex flex-wrap gap-1">
            {HUD_PRESET_IDS.map((preset) => (
              <button
                key={preset}
                onClick={() => setConfig(applyPreset(config, preset))}
                aria-pressed={config.preset === preset}
                className={`cursor-pointer rounded-t8 border px-2 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${
                  config.preset === preset
                    ? 'border-t8-red/70 bg-t8-red/20 text-t8-red'
                    : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
                }`}
              >
                {t(`hud.preset_${preset}`)}
              </button>
            ))}
            {config.preset === 'custom' && <span className="self-center font-hud text-[9px] uppercase text-t8-warning/80">{t('hud.preset_custom')}</span>}
          </div>
        </div>

        {/* Representación de la disposición */}
        <div className="rounded-t8 border border-t8-border bg-t8-carbon/60 p-2">
          <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('hud.preview')}</p>
          <div className="flex flex-col gap-1">
            {stackable.length === 0 ? (
              <span className="text-[10px] text-t8-text-2/50">—</span>
            ) : (
              <div className="flex gap-1">
                {stackable.map((id) => (
                  <div key={id} className={`flex flex-1 items-center justify-center rounded border border-t8-red/40 bg-t8-red/10 px-1 py-1 font-hud text-[9px] uppercase text-t8-red ${id === 'profile' ? 'flex-[2]' : 'flex-1'}`}>
                    {t(HUD_PANELS[id].labelKey)}
                  </div>
                ))}
              </div>
            )}
            <div className="flex h-10 items-center justify-center rounded border border-t8-border-hi bg-t8-graphite font-hud text-[9px] uppercase tracking-widest text-t8-text-2">
              {t('hud.preview_center')}: {activeView}
            </div>
          </div>
        </div>

        {/* Paneles */}
        <div>
          <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('hud.panels')}</p>
          <ul className="flex flex-col gap-1">
            {ordered.map((id) => {
              const panel = config.panels[id]
              const meta = HUD_PANELS[id]
              return (
                <li key={id} className={`flex items-center gap-2 rounded-t8 border px-2 py-1 ${panel.visible ? 'border-t8-border bg-t8-graphite/70' : 'border-t8-border/50 bg-transparent opacity-60'}`}>
                  <input
                    type="checkbox"
                    checked={panel.visible}
                    onChange={() => setConfig(togglePanel(config, id))}
                    aria-label={t(meta.labelKey)}
                    className="h-3 w-3 cursor-pointer accent-[#D52B24]"
                  />
                  <span className="min-w-0 flex-1 truncate font-hud text-[10px] text-t8-text">{t(meta.labelKey)}</span>
                  <span className="font-mono text-[8px] uppercase text-t8-text-2/50">{meta.kind}</span>
                  <select
                    value={panel.size}
                    onChange={(e) => setConfig(setPanelSize(config, id, e.target.value as (typeof HUD_SIZES)[number]))}
                    aria-label={`${t('hud.size')} ${t(meta.labelKey)}`}
                    className="cursor-pointer rounded-t8 border border-t8-border bg-t8-carbon px-1 py-0.5 font-hud text-[9px] text-t8-text-2 outline-none hover:text-t8-text"
                  >
                    {HUD_SIZES.map((size) => <option key={size} value={size} className="bg-t8-graphite">{t(`hud.size_${size}`)}</option>)}
                  </select>
                  {meta.stackable && (
                    <span className="flex gap-0.5">
                      <button onClick={() => setConfig(movePanel(config, id, -1))} disabled={ordered.filter((p) => HUD_PANELS[p].stackable)[0] === id} className="cursor-pointer rounded border border-t8-border p-0.5 text-t8-text-2 hover:text-t8-text disabled:cursor-default disabled:opacity-30" aria-label={`${t('hud.up')} ${t(meta.labelKey)}`}>
                        <Icon name="chevron-down" size={9} className="rotate-180" />
                      </button>
                      <button onClick={() => setConfig(movePanel(config, id, 1))} disabled={ordered.filter((p) => HUD_PANELS[p].stackable).at(-1) === id} className="cursor-pointer rounded border border-t8-border p-0.5 text-t8-text-2 hover:text-t8-text disabled:cursor-default disabled:opacity-30" aria-label={`${t('hud.down')} ${t(meta.labelKey)}`}>
                        <Icon name="chevron-down" size={9} />
                      </button>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {/* Densidad y títulos */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('hud.density')}</span>
            {(['compact', 'comfortable'] as const).map((density) => (
              <button
                key={density}
                onClick={() => setConfig(setDensity(config, density))}
                aria-pressed={config.density === density}
                className={`cursor-pointer rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase transition-colors ${config.density === density ? 'border-t8-red/60 bg-t8-red/20 text-t8-red' : 'border-t8-border text-t8-text-2 hover:text-t8-text'}`}
              >
                {t(`hud.density_${density}`)}
              </button>
            ))}
          </div>
          <label className="ml-auto flex cursor-pointer items-center gap-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
            <input type="checkbox" checked={config.showTitles} onChange={(e) => setConfig(setShowTitles(config, e.target.checked))} className="h-3 w-3 cursor-pointer accent-[#D52B24]" />
            {t('hud.show_titles')}
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-4 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
          <span>{t('hud.gamepad_title')}</span>
          <label className="flex cursor-pointer items-center gap-1">
            {t('hud.gamepad_opacity')}
            <input type="range" min={0.2} max={1} step={0.05} value={gamepadPrefs.opacity} onChange={(e) => updateGamepad({ opacity: parseFloat(e.target.value) })} className="h-1 w-24 cursor-pointer accent-[#D52B24]" />
          </label>
          <label className="flex cursor-pointer items-center gap-1">
            {t('hud.gamepad_scale')}
            <input type="range" min={0.6} max={1} step={0.05} value={gamepadPrefs.scale} onChange={(e) => updateGamepad({ scale: parseFloat(e.target.value) })} className="h-1 w-24 cursor-pointer accent-[#D52B24]" />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
          <span>{t('hud.gamepad_map')}</span>
          {(Object.keys(DEFAULT_PAD_MAP) as (keyof PadMap)[]).map((name) => (
            <label key={name} className="flex cursor-pointer items-center gap-1">
              {name}
              <select
                value={gamepadPrefs.padMap[name]}
                onChange={(e) => updateGamepad({ padMap: { ...gamepadPrefs.padMap, [name]: e.target.value as PadSource } })}
                className="cursor-pointer rounded border border-t8-border bg-t8-graphite px-1 py-0.5 text-t8-text"
              >
                {PAD_SOURCES.map((source) => <option key={source} value={source}>{source}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
          {wizard ? (
            <>
              <span>{t('hud.wizard_prompt', { name: PAD_WIZARD_STEPS[wizard.step] })}</span>
              <Button size="xs" onClick={() => setWizard(null)}>{t('hud.wizard_cancel')}</Button>
            </>
          ) : (
            <Button size="xs" onClick={() => setWizard({ step: 0, draft: { ...gamepadPrefs.padMap }, done: false })}>{t('hud.wizard_start')}</Button>
          )}
        </div>
        <label title={t('hud.auto_sync_tip')} className="mt-2 flex cursor-pointer items-center gap-2 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
          <input type="checkbox" checked={autoSync} onChange={(e) => { writeAutoSyncEnabled(e.target.checked); setAutoSync(e.target.checked) }} className="cursor-pointer accent-[#D52B24]" />
          {t('hud.auto_sync')}
        </label>
        <label className="mt-2 flex cursor-pointer items-center gap-2 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
          <input type="checkbox" checked={highContrast} onChange={(e) => { applyHighContrast(e.target.checked); setHighContrast(e.target.checked) }} className="cursor-pointer accent-[#D52B24]" />
          {t('hud.high_contrast')}
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="xs" onClick={exportSettings}>{t('hud.export_settings')}</Button>
          <label className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 font-hud text-[10px] text-t8-text-2 hover:text-t8-text">
            {t('hud.import_settings')}
            <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSettings(f) }} />
          </label>
          <Button size="xs" onClick={exportProgress}>{t('hud.export_progress')}</Button>
          <label className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 font-hud text-[10px] text-t8-text-2 hover:text-t8-text">
            {t('hud.import_progress')}
            <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importProgress(f) }} />
          </label>
          <Button size="xs" onClick={async () => { const ok = await requestNotifyPermission(); pushToast(t(ok ? 'hud.notify_on' : 'hud.notify_off'), ok ? 'ok' : 'warn') }}>{t('hud.notify_enable')}</Button>
        </div>
      </div>
    </Modal>
  )
}
