import { verificationKey } from '../utils/verificationLabel'
import { useMemo, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { CHARACTER_NAMES, initialCharacter } from '../types/combo'
import { bannerPortrait } from '../utils/bannerAssets'
import { formatFrame, formatFrameText } from '../framedata/derived'
import { filterPunishableMoves, punisherCategoryKey, disadvantageMagnitudes, punishOptions, punishableMoves, sourcePunishersForWindow } from '../framedata/punishment'
import { movesForCharacter } from '../framedata/catalog'
import { useFrameCatalog } from '../store/frameCatalogStore'
import { metadataForCharacter, totalMoves } from '../framedata/registry'
import { useFrameDataPack } from '../framedata/useFrameDataPack'
import { readStoredRaw, writeStoredRaw } from '../framedata/localStore'
import {
  PUNISHMENT_EXERCISES_KEY,
  checkPunishmentExercise,
  exerciseProgressKey,
  parsePunishmentExercises,
  removePunishmentExercise,
  serializePunishmentExercises,
  upsertPunishmentExercise,
  type PunishmentExercise,
  type PunishmentExerciseError,
  type PunishmentExerciseStore,
} from '../framedata/punishmentExercises'
import { PROGRESS_KEY, hitRate, parseProgress, progressKey, recordAttempt, totals, type TrainingProgress } from '../framedata/trainingProgress'
import Icon from './ui/Icon'
import CatalogImportPanel from './CatalogImportPanel'
import EmptyState from './ui/EmptyState'
import Badge from './ui/Badge'
import ProgressBar from './ui/ProgressBar'
import ModuleHeader from './ui/ModuleHeader'

function readProgress(): TrainingProgress {
  try {
    return parseProgress(localStorage.getItem(PROGRESS_KEY))
  } catch {
    return parseProgress(null)
  }
}

function writeProgress(progress: TrainingProgress): void {
  writeStoredRaw(PROGRESS_KEY, JSON.stringify(progress))
}

interface ExerciseDraft {
  id: string | null
  rivalMove: string
  rivalName: string
  rivalOnBlock: string
  response: string
  responseName: string
  responseStartup: string
}

const emptyDraft = (): ExerciseDraft => ({
  id: null,
  rivalMove: '',
  rivalName: '',
  rivalOnBlock: '',
  response: '',
  responseName: '',
  responseStartup: '',
})

const draftFromExercise = (exercise: PunishmentExercise): ExerciseDraft => ({
  id: exercise.id,
  rivalMove: exercise.rivalMove,
  rivalName: exercise.rivalName ?? '',
  rivalOnBlock: exercise.rivalOnBlock !== undefined ? String(exercise.rivalOnBlock) : '',
  response: exercise.response,
  responseName: exercise.responseName ?? '',
  responseStartup: exercise.responseStartup !== undefined ? String(exercise.responseStartup) : '',
})

const ERROR_KEYS: Record<PunishmentExerciseError, string> = {
  playerCharacter: 'local.error_character',
  rivalCharacter: 'local.error_character',
  sameCharacter: 'local.error_same_character',
  rivalMove: 'local.error_rival_move',
  response: 'local.error_response',
  rivalOnBlock: 'local.error_on_block',
  responseStartup: 'local.error_startup',
  duplicate: 'local.error_duplicate',
  not_found: 'local.error_not_found',
}

/**
 * F4.25 / F4.39 — Punishment Trainer.
 *
 * Cruza los movimientos verificados del rival con las respuestas verificadas
 * del jugador. Además permite crear ejercicios locales propios (marcados como
 * personales) y practicarlos con registro manual de aciertos/fallos. Si falta
 * `onBlock` o `startup`, se indica de forma explícita y no se inventa el dato.
 */
export default function PunishmentTrainer() {
  const t = useOverlayStore((s) => s.t)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const [playerCharacter, setPlayerCharacter] = useState(() => initialCharacter(selectedCharacter, 0))
  const [rivalCharacter, setRivalCharacter] = useState(CHARACTER_NAMES[1] ?? 'Kazuya')
  const [section, setSection] = useState<'verified' | 'mine'>('mine')
  const [query, setQuery] = useState('')
  const [magnitude, setMagnitude] = useState<number | null>(null)
  const [selectedRivalId, setSelectedRivalId] = useState<string | null>(null)
  const [progress, setProgress] = useState<TrainingProgress>(readProgress)
  const [exerciseStore, setExerciseStore] = useState<PunishmentExerciseStore>(() =>
    parsePunishmentExercises(readStoredRaw(PUNISHMENT_EXERCISES_KEY)),
  )
  const [draft, setDraft] = useState<ExerciseDraft | null>(null)
  const [formErrors, setFormErrors] = useState<string[]>([])
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null)
  const [showCatalog, setShowCatalog] = useState(false)
  const catalog = useFrameCatalog()

  // M3.1 — ambos personajes cargan su pack bajo demanda.
  const rivalPackState = useFrameDataPack(rivalCharacter)
  const playerPackState = useFrameDataPack(playerCharacter)
  const rivalPack = rivalPackState.pack
  const playerPack = playerPackState.pack
  const rivalInfoPack = rivalPack ?? metadataForCharacter(rivalCharacter)
  const verifiedLoading = rivalPackState.status === 'loading' || playerPackState.status === 'loading'
  const verifiedError = rivalPackState.status === 'error' || playerPackState.status === 'error'
  // Verificados del registro + catálogo importado (sin pisar ni duplicar).
  const rivalMoves = useMemo(() => movesForCharacter(rivalCharacter, catalog), [rivalCharacter, catalog, rivalPack])
  const playerMoves = useMemo(() => movesForCharacter(playerCharacter, catalog), [playerCharacter, catalog, playerPack])

  const punishable = useMemo(() => punishableMoves(rivalMoves), [rivalMoves])
  const magnitudes = useMemo(() => disadvantageMagnitudes(rivalMoves), [rivalMoves])
  const filtered = useMemo(
    () => filterPunishableMoves(rivalMoves, { query, magnitude }),
    [rivalMoves, magnitude, query],
  )

  const selectedRival = punishable.find((move) => move.id === selectedRivalId) ?? null
  const options = useMemo(
    () => (selectedRival ? punishOptions(selectedRival, playerMoves) : []),
    [selectedRival, playerMoves],
  )
  const selectedWindow = selectedRival?.onBlock !== undefined && selectedRival.onBlock < 0 ? -selectedRival.onBlock : null
  // Las relaciones de castigo pertenecen a la tabla del personaje que castiga (jugador), no al rival.
  const sourcePunishers = useMemo(
    () => (selectedWindow !== null ? sourcePunishersForWindow(playerPack, selectedWindow) : []),
    [playerPack, selectedWindow],
  )
  const summary = useMemo(() => totals(progress), [progress])

  const pairExercises = useMemo(
    () => exerciseStore.exercises.filter((exercise) =>
      exercise.playerCharacter === playerCharacter && exercise.rivalCharacter === rivalCharacter,
    ),
    [exerciseStore, playerCharacter, rivalCharacter],
  )
  const selectedExercise = pairExercises.find((exercise) => exercise.id === selectedExerciseId) ?? null
  const exerciseCheck = selectedExercise ? checkPunishmentExercise(selectedExercise) : null

  const persistExercises = (next: PunishmentExerciseStore): void => {
    setExerciseStore(next)
    writeStoredRaw(PUNISHMENT_EXERCISES_KEY, serializePunishmentExercises(next))
  }

  const register = (responseId: string, success: boolean) => {
    if (!selectedRival) return
    const key = progressKey(selectedRival.id, responseId)
    const next = recordAttempt(progress, key, success)
    setProgress(next)
    writeProgress(next)
  }

  const registerExercise = (exerciseId: string, success: boolean) => {
    const key = exerciseProgressKey(exerciseId)
    const next = recordAttempt(progress, key, success)
    setProgress(next)
    writeProgress(next)
  }

  const saveDraft = () => {
    if (!draft) return
    const result = upsertPunishmentExercise(exerciseStore, {
      ...(draft.id ? { id: draft.id } : {}),
      playerCharacter,
      rivalCharacter,
      rivalMove: draft.rivalMove,
      rivalName: draft.rivalName,
      rivalOnBlock: draft.rivalOnBlock,
      response: draft.response,
      responseName: draft.responseName,
      responseStartup: draft.responseStartup,
    })
    if (!result.ok) {
      setFormErrors(result.errors.map((error) => t(ERROR_KEYS[error])))
      return
    }
    persistExercises(result.store)
    setSelectedExerciseId(result.exercise.id)
    setDraft(null)
    setFormErrors([])
    pushToast(t('local.saved_exercise'), 'ok')
  }

  const deleteExercise = (id: string) => {
    persistExercises(removePunishmentExercise(exerciseStore, id))
    if (selectedExerciseId === id) setSelectedExerciseId(null)
    if (draft?.id === id) setDraft(null)
    pushToast(t('local.deleted'), 'ok')
  }

  const portrait = (name: string) => bannerPortrait(name)
  const field = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-hud text-[10px] text-t8-text outline-none focus:border-t8-red placeholder:text-t8-text-2/30'

  const select = (value: string, onChange: (v: string) => void, label: string, avatarName: string) => (
    <div className="flex items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-graphite/70 px-1.5 py-1">
      {portrait(avatarName) && <img src={portrait(avatarName)!} alt="" className="h-5 w-5 rounded object-cover object-top" draggable={false} />}
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="max-w-[120px] cursor-pointer bg-transparent font-hud text-[10px] text-t8-text outline-none">
        {CHARACTER_NAMES.map((name) => <option key={name} value={name} className="bg-t8-graphite">{name}</option>)}
      </select>
    </div>
  )

  const missingLabels = (missing: Array<'rivalOnBlock' | 'responseStartup'>) =>
    missing.map((fieldName) => (fieldName === 'rivalOnBlock' ? t('framedata.on_block') : t('punishment.startup'))).join(', ')

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-3 py-2">
      {/* Cabecera del módulo */}
      <ModuleHeader
        title={t('punishment.title')}
        icon="target"
        meta={
          <span>
            {t('punishment.records')}: {totalMoves()} · {t('local.mine')}: {exerciseStore.exercises.length}
          </span>
        }
      />

      {/* Personajes: jugador y rival */}
      <div className="flex flex-wrap items-center gap-1.5">
        {select(playerCharacter, (v) => { setPlayerCharacter(v); setSelectedRivalId(null); setSelectedExerciseId(null); setDraft(null) }, t('punishment.player'), playerCharacter)}
        <span className="font-hud text-[10px] text-t8-text-2/40">vs</span>
        {select(rivalCharacter, (v) => { setRivalCharacter(v); setSelectedRivalId(null); setSelectedExerciseId(null); setDraft(null) }, t('punishment.rival'), rivalCharacter)}
        <span className="ml-auto flex items-center gap-1">
          <button
            onClick={() => { setShowCatalog((v) => !v); setDraft(null) }}
            aria-pressed={showCatalog}
            className="cursor-pointer rounded-t8 border border-t8-border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text"
          >
            {t('catalog.open')}
          </button>
          <button
            onClick={() => { setSection('verified'); setDraft(null); setFormErrors([]) }}
            aria-pressed={section === 'verified'}
            className={`cursor-pointer rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${section === 'verified' ? 'border-t8-red/60 bg-t8-red/20 text-t8-red' : 'border-t8-border text-t8-text-2 hover:text-t8-text'}`}
          >
            {t('local.verified_tab')}
          </button>
          <button
            onClick={() => setSection('mine')}
            aria-pressed={section === 'mine'}
            className={`cursor-pointer rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${section === 'mine' ? 'border-t8-red bg-t8-red/35 text-t8-text' : 'border-t8-border text-t8-text-2 hover:text-t8-text'}`}
          >
            {t('local.mine_tab')} ({pairExercises.length})
          </button>
        </span>
      </div>

      {showCatalog && <CatalogImportPanel onClose={() => setShowCatalog(false)} />}

      {section === 'verified' ? (
        verifiedLoading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-t8 border border-t8-border bg-t8-graphite/50 p-4 font-hud text-[10px] uppercase tracking-wider text-t8-text-2/70">
            {t('framedata.loading')}
          </div>
        ) : (
        <>
          {verifiedError && (
            <div className="flex items-center gap-2 rounded-t8 border border-t8-error/40 bg-t8-error/10 px-2 py-1 font-hud text-[10px] text-t8-error">
              <span>{t('framedata.load_error')}</span>
              <button
                onClick={() => {
                  if (playerPackState.status === 'error') playerPackState.retry()
                  if (rivalPackState.status === 'error') rivalPackState.retry()
                }}
                className="ml-auto cursor-pointer rounded-t8 border border-t8-error/50 px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider hover:bg-t8-error/15"
              >
                {t('framedata.retry')}
              </button>
            </div>
          )}
          {/* Buscador y filtros sobre desventajas reales */}
          <div className="flex items-center gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-1 focus-within:border-t8-red/60">
              <Icon name="search" size={11} className="flex-shrink-0 text-t8-text-2/60" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('punishment.search_rival')}
                aria-label={t('punishment.search_rival')}
                className="min-w-0 flex-1 bg-transparent font-hud text-[11px] text-t8-text outline-none placeholder:text-t8-text-2/40"
              />
              {query && (
                <button onClick={() => setQuery('')} className="cursor-pointer text-t8-text-2/60 hover:text-t8-text" aria-label={t('filters.clear')}>
                  <Icon name="close" size={10} />
                </button>
              )}
            </div>
          </div>

          {magnitudes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {magnitudes.map((value) => (
                <button
                  key={value}
                  onClick={() => setMagnitude(magnitude === value ? null : value)}
                  aria-pressed={magnitude === value}
                  className={`cursor-pointer rounded-t8 border px-1.5 py-0.5 font-mono text-[9px] transition-colors ${
                    magnitude === value
                      ? 'border-t8-red/60 bg-t8-red/20 text-t8-red'
                      : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
                  }`}
                >
                  -{value}
                </button>
              ))}
            </div>
          )}

          {/* Lista de movimientos rivales castigables */}
          <div className="min-h-0 flex-1 overflow-y-auto rounded-t8 border border-t8-border bg-t8-graphite/50">
            {punishable.length === 0 ? (
              <EmptyState
                icon="target"
                title={t('punishment.no_data_title')}
                hint={t('punishment.no_data_hint')}
                action={
                  <button onClick={() => setSection('mine')} className="mt-1 cursor-pointer rounded-t8 border border-t8-red bg-t8-red/35 px-2 py-1 font-hud text-[10px] uppercase tracking-wider text-t8-text hover:bg-t8-red/50">
                    + {t('local.add_exercise')}
                  </button>
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState icon="search" title={t('punishment.no_results')} hint={t('punishment.no_results_hint')} />
            ) : (
              <ul>
                {filtered.map((move) => (
                  <li key={move.id}>
                    <button
                      onClick={() => setSelectedRivalId(move.id === selectedRivalId ? null : move.id)}
                      className={`flex w-full cursor-pointer items-center gap-2 border-b border-t8-border/50 px-2 py-1 text-left font-hud text-[10px] transition-colors hover:bg-t8-red/10 ${
                        selectedRivalId === move.id ? 'bg-t8-red/15 text-t8-text' : 'text-t8-text-2'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-t8-text">{move.command}</span>
                      {move.name && <span className="truncate text-t8-text-2/70">{move.name}</span>}
                      <span className="ml-auto flex flex-shrink-0 items-center gap-1 font-mono">
                        <span className="text-t8-error">{formatFrameText(move.onBlock, move.onBlockText)}</span>
                        <span className="text-t8-text-2/40">·</span>
                        <span>{t('punishment.window')} {move.onBlock !== undefined ? -move.onBlock : '?'}</span>
                        {/* Badge de verificación: estado declarado por el catálogo o la fuente */}
                        {move.sourceId !== 'local' && move.verificationStatus && (
                          <Badge tone="accent" className="text-[7px] uppercase tracking-wider">
                            {t(verificationKey(move.verificationStatus))}
                          </Badge>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Detalle del ejercicio: respuestas reales del personaje del jugador */}
          {selectedRival && (
            <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated px-3 py-2 shadow-t8-inset">
              <div className="mb-1 flex items-center gap-2">
                <span className="font-mono text-[12px] font-bold text-t8-red">{selectedRival.command}</span>
                {selectedRival.name && <span className="truncate font-hud text-[11px] text-t8-text">{selectedRival.name}</span>}
                <Badge tone="error">{formatFrameText(selectedRival.onBlock, selectedRival.onBlockText)}</Badge>
                <button onClick={() => setSelectedRivalId(null)} className="ml-auto cursor-pointer text-t8-text-2 hover:text-t8-text" aria-label={t('tips.close_window')}>
                  <Icon name="close" size={11} />
                </button>
              </div>

              {selectedWindow !== null && (
                <div className="mb-1.5 rounded-t8 border border-t8-border bg-t8-carbon/50 px-2 py-1">
                  <p className="mb-0.5 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                    {t('punishment.source_punishers')} · -{selectedWindow}
                  </p>
                  {sourcePunishers.length === 0 ? (
                    <p className="font-hud text-[9px] text-t8-text-2/60">{t('punishment.no_source_punishers')}</p>
                  ) : (
                    <ul className="flex flex-col gap-0.5 font-mono text-[9px] text-t8-text-2">
                      {sourcePunishers.map(({ relation, move }) => (
                        <li key={relation.id} className="flex items-center gap-1.5">
                          <span className="text-t8-text">{move.command}</span>
                          {move.name && <span className="truncate font-hud text-t8-text-2/70">{move.name}</span>}
                          <span className="ml-auto font-hud text-[8px] uppercase tracking-wider text-t8-text-2/60">
                            {t(punisherCategoryKey(relation.category))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {options.length === 0 ? (
                <p className="py-1 font-hud text-[10px] text-t8-text-2/70">
                  {playerMoves.length === 0 || rivalMoves.length === 0
                    ? t('punishment.missing_sides')
                    : t('punishment.no_responses')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {options.map(({ response, window, startup }) => {
                    const key = progressKey(selectedRival.id, response.id)
                    const entry = progress.entries[key]
                    return (
                      <li key={response.id} className="flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-graphite/70 px-2 py-1">
                        <span className="font-mono text-[10px] text-t8-text">{response.command}</span>
                        {response.name && <span className="truncate font-hud text-[9px] text-t8-text-2/70">{response.name}</span>}
                        <span className="ml-auto flex flex-shrink-0 items-center gap-2 font-mono text-[9px] text-t8-text-2">
                          <span>{t('punishment.startup')} {startup} ≤ {window}</span>
                          <span className="w-14 text-right">{entry ? `${entry.hits}/${entry.attempts} · ${hitRate(entry)}%` : '0/0'}</span>
                        </span>
                        <button onClick={() => register(response.id, false)} className="cursor-pointer rounded-t8 border border-t8-error/40 px-1.5 py-0.5 font-hud text-[9px] uppercase text-t8-error hover:bg-t8-error/15">
                          {t('punishment.miss')}
                        </button>
                        <button onClick={() => register(response.id, true)} className="cursor-pointer rounded-t8 border border-t8-success/40 px-1.5 py-0.5 font-hud text-[9px] uppercase text-t8-success hover:bg-t8-success/15">
                          {t('punishment.hit')}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </>
        )
      ) : (
        <>
          {/* Ejercicios locales del usuario */}
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="min-w-0 flex-1 font-hud text-[9px] leading-snug text-t8-text-2/70">
              <Badge tone="accent">{t('local.personal_tag')}</Badge>{' '}
              {t('local.punishment_note')}
            </p>
            <button
              onClick={() => { setDraft(emptyDraft()); setFormErrors([]) }}
              className="cursor-pointer rounded-t8 border border-t8-red bg-t8-red/35 px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider text-t8-text transition-colors hover:bg-t8-red/50"
            >
              + {t('local.add_exercise')}
            </button>
          </div>

          {draft && (
            <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated p-2 shadow-t8-inset">
              <div className="mb-1 flex items-center gap-2">
                <span className="font-hud text-[10px] font-bold uppercase tracking-wider text-t8-text">
                  {draft.id ? t('local.edit_exercise') : t('local.add_exercise')}
                </span>
                <span className="ml-auto font-mono text-[8px] text-t8-text-2/50">
                  {playerCharacter} vs {rivalCharacter} · {t('local.no_verified_source')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.rival_move')}</span>
                  <input value={draft.rivalMove} onChange={(e) => setDraft({ ...draft, rivalMove: e.target.value })} placeholder="df+1" className={field} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.rival_move_name')}</span>
                  <input value={draft.rivalName} onChange={(e) => setDraft({ ...draft, rivalName: e.target.value })} className={field} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.on_block')}</span>
                  <input value={draft.rivalOnBlock} onChange={(e) => setDraft({ ...draft, rivalOnBlock: e.target.value })} inputMode="numeric" placeholder="-" className={field} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.response')}</span>
                  <input value={draft.response} onChange={(e) => setDraft({ ...draft, response: e.target.value })} placeholder="1,2" className={field} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.response_name')}</span>
                  <input value={draft.responseName} onChange={(e) => setDraft({ ...draft, responseName: e.target.value })} className={field} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('punishment.startup')}</span>
                  <input value={draft.responseStartup} onChange={(e) => setDraft({ ...draft, responseStartup: e.target.value })} inputMode="numeric" className={field} />
                </label>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <button onClick={saveDraft} className="cursor-pointer rounded-t8 border border-t8-red bg-t8-red px-2 py-1 font-hud text-[10px] font-bold uppercase text-white hover:bg-t8-red-bright">
                  {t('local.save')}
                </button>
                <button onClick={() => { setDraft(null); setFormErrors([]) }} className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 font-hud text-[10px] uppercase text-t8-text-2 hover:text-t8-text">
                  {t('matchup.cancel')}
                </button>
                <span className="font-mono text-[8px] text-t8-text-2/50">{t('local.optional_fields')}</span>
              </div>
              {formErrors.length > 0 && <p className="mt-1 font-hud text-[9px] text-t8-error">{formErrors.join(' · ')}</p>}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto rounded-t8 border border-t8-border bg-t8-graphite/50">
            {pairExercises.length === 0 ? (
              <EmptyState
                icon="target"
                title={t('local.no_exercises')}
                hint={t('local.punishment_empty_hint')}
                action={
                  <button onClick={() => { setDraft(emptyDraft()); setFormErrors([]) }} className="mt-1 cursor-pointer rounded-t8 border border-t8-red bg-t8-red/35 px-2 py-1 font-hud text-[10px] uppercase tracking-wider text-t8-text hover:bg-t8-red/50">
                    + {t('local.add_exercise')}
                  </button>
                }
              />
            ) : (
              <ul>
                {pairExercises.map((exercise) => {
                  const check = checkPunishmentExercise(exercise)
                  return (
                    <li key={exercise.id}>
                      <button
                        onClick={() => { setSelectedExerciseId(exercise.id === selectedExerciseId ? null : exercise.id) }}
                        className={`flex w-full cursor-pointer items-center gap-2 border-b border-t8-border/50 px-2 py-1 text-left font-hud text-[10px] transition-colors hover:bg-t8-red/10 ${selectedExerciseId === exercise.id ? 'bg-t8-red/15 text-t8-text' : 'text-t8-text-2'}`}
                      >
                        <span className="font-mono text-[10px] text-t8-text">{exercise.rivalMove}</span>
                        <span className="text-t8-text-2/40">→</span>
                        <span className="font-mono text-[10px] text-t8-text">{exercise.response}</span>
                        {exercise.rivalName && <span className="truncate text-t8-text-2/70">{exercise.rivalName}</span>}
                        <span className="ml-auto flex-shrink-0">
                          {check.missing.length > 0 ? (
                            <Badge tone="warning">{t('local.missing_data')}</Badge>
                          ) : check.feasible ? (
                            <Badge tone="success">{t('local.feasible')}</Badge>
                          ) : (
                            <Badge tone="error">{t('local.not_feasible')}</Badge>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {selectedExercise && exerciseCheck && (
            <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated px-3 py-2 shadow-t8-inset">
              <div className="mb-1 flex items-center gap-2">
                <span className="font-mono text-[12px] font-bold text-t8-red">{selectedExercise.rivalMove}</span>
                {selectedExercise.rivalName && <span className="truncate font-hud text-[11px] text-t8-text">{selectedExercise.rivalName}</span>}
                <span className="font-hud text-[9px] text-t8-text-2/60">→</span>
                <span className="font-mono text-[11px] text-t8-text">{selectedExercise.response}</span>
                {selectedExercise.responseName && <span className="truncate font-hud text-[10px] text-t8-text-2/70">{selectedExercise.responseName}</span>}
                <span className="ml-auto flex items-center gap-1">
                  <button onClick={() => { setDraft(draftFromExercise(selectedExercise)); setFormErrors([]) }} className="cursor-pointer text-t8-text-2 hover:text-t8-text" aria-label={t('local.edit')} title={t('local.edit')}>
                    <Icon name="pencil" size={11} />
                  </button>
                  <button onClick={() => deleteExercise(selectedExercise.id)} className="cursor-pointer text-t8-text-2 hover:text-t8-error" aria-label={t('local.delete')} title={t('local.delete')}>
                    <Icon name="close" size={11} />
                  </button>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-t8-text-2">
                {selectedExercise.rivalOnBlock !== undefined && (
                  <span>{t('framedata.on_block')}: {formatFrame(selectedExercise.rivalOnBlock)}</span>
                )}
                {selectedExercise.responseStartup !== undefined && (
                  <span>{t('punishment.startup')}: {selectedExercise.responseStartup}</span>
                )}
                {exerciseCheck.window !== null && <span>{t('punishment.window')}: {exerciseCheck.window}</span>}
              </div>
              <p className={`mt-1 font-hud text-[10px] ${exerciseCheck.missing.length > 0 ? 'text-t8-warning' : exerciseCheck.feasible ? 'text-t8-success' : 'text-t8-error'}`}>
                {exerciseCheck.missing.length > 0
                  ? `${t('local.missing_fields')}: ${missingLabels(exerciseCheck.missing)}`
                  : exerciseCheck.feasible
                    ? t('local.feasible_hint')
                    : t('local.not_feasible_hint')}
              </p>

              <div className="mt-1.5 flex items-center gap-1.5">
                <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('local.practice')}</span>
                <button
                  onClick={() => registerExercise(selectedExercise.id, false)}
                  className="cursor-pointer rounded-t8 border border-t8-error/40 px-2 py-0.5 font-hud text-[9px] uppercase text-t8-error hover:bg-t8-error/15"
                >
                  {t('punishment.miss')}
                </button>
                <button
                  onClick={() => registerExercise(selectedExercise.id, true)}
                  className="cursor-pointer rounded-t8 border border-t8-success/40 px-2 py-0.5 font-hud text-[9px] uppercase text-t8-success hover:bg-t8-success/15"
                >
                  {t('punishment.hit')}
                </button>
                {(() => {
                  const entry = progress.entries[exerciseProgressKey(selectedExercise.id)]
                  return (
                    <span className="ml-auto font-mono text-[9px] text-t8-text-2">
                      {entry ? `${entry.hits}/${entry.attempts} · ${hitRate(entry)}%` : '0/0'}
                    </span>
                  )
                })()}
              </div>
              <p className="mt-1 font-mono text-[8px] text-t8-text-2/50">
                {t('local.personal_no_verified')}
              </p>
            </div>
          )}
        </>
      )}

      {/* Resumen del progreso del usuario (separado de los datos técnicos) */}
      <div className="flex items-center gap-2">
        <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('punishment.progress')}</span>
        <ProgressBar value={summary.attempts > 0 ? Math.round((summary.hits / summary.attempts) * 100) : 0} className="max-w-[120px] flex-1" />
        <span className="font-mono text-[9px] text-t8-text-2">{summary.attempts > 0 ? `${summary.hits}/${summary.attempts}` : '—'}</span>
        <span className="ml-auto font-mono text-[9px] text-t8-text-2/40">
          {rivalInfoPack
            ? rivalInfoPack.gameVersion
            : catalog.sources.length > 0
              ? catalog.sources[0].gameVersion
              : t('punishment.pending')}
        </span>
      </div>
    </div>
  )
}
