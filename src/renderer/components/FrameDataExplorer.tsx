import { verificationKey } from '../utils/verificationLabel'
import { useMemo, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { CHARACTER_NAMES, initialCharacter } from '../types/combo'
import { bannerPortrait } from '../utils/bannerAssets'
import { filterMoves, formatDamage, formatFrameText, formatRecovery, formatStartup, hitLevelsOf, propertiesOf, punishmentFrames, toggleFavorite } from '../framedata/derived'
import { movesForCharacter, sourceForMove } from '../framedata/catalog'
import { useFrameCatalog } from '../store/frameCatalogStore'
import CatalogImportPanel from './CatalogImportPanel'
import { GAME_VERSION_LABEL, metadataForCharacter, totalMoves } from '../framedata/registry'
import { useFrameDataPack } from '../framedata/useFrameDataPack'
import type { HitLevel } from '../framedata/types'
import { readStoredRaw, writeStoredRaw } from '../framedata/localStore'
import {
  HIT_LEVELS as LOCAL_HIT_LEVELS,
  LOCAL_MOVES_KEY,
  LOCAL_SOURCE_ID,
  importLocalMoves,
  isLocalMoveRecord,
  localMovesForCharacter,
  localRecordsForCharacter,
  parseLocalMoves,
  removeLocalMove,
  serializeLocalMoves,
  upsertLocalMove,
  type LocalMove,
  type LocalMoveError,
  type LocalMoveInput,
  type LocalMoveStore,
} from '../framedata/localMoves'
import Icon from './ui/Icon'
import EmptyState from './ui/EmptyState'
import Badge from './ui/Badge'
import Button from './ui/Button'
import ModuleHeader from './ui/ModuleHeader'

/** Favoritos técnicos en almacenamiento del renderer (no mezclan con los combos). */
const FAVORITES_KEY = 't8_frame_favorites'

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function writeFavorites(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids))
  } catch (error) {
    console.error('[framedata] no se pudieron guardar los favoritos:', error)
  }
}

interface MoveDraft {
  id: string | null
  character: string
  name: string
  command: string
  startup: string
  onBlock: string
  onHit: string
  recovery: string
  damage: string
  hitLevel: HitLevel | ''
  properties: string
}

const emptyDraft = (character: string): MoveDraft => ({
  id: null,
  character,
  name: '',
  command: '',
  startup: '',
  onBlock: '',
  onHit: '',
  recovery: '',
  damage: '',
  hitLevel: '',
  properties: '',
})

const draftFromMove = (move: LocalMove): MoveDraft => ({
  id: move.id,
  character: move.character,
  name: move.name ?? '',
  command: move.command,
  startup: move.startup !== undefined ? String(move.startup) : '',
  onBlock: move.onBlock !== undefined ? String(move.onBlock) : '',
  onHit: move.onHit !== undefined ? String(move.onHit) : '',
  recovery: move.recovery !== undefined ? String(move.recovery) : '',
  damage: move.damage !== undefined ? String(move.damage) : '',
  hitLevel: move.hitLevel ?? '',
  properties: move.properties.join(', '),
})

const ERROR_KEYS: Record<LocalMoveError, string> = {
  character: 'local.error_character',
  command: 'local.error_command',
  startup: 'local.error_startup',
  onBlock: 'local.error_on_block',
  onHit: 'local.error_on_hit',
  recovery: 'local.error_recovery',
  damage: 'local.error_damage',
  hitLevel: 'local.error_hit_level',
  duplicate: 'local.error_duplicate',
  not_found: 'local.error_not_found',
}

/**
 * F4.24 / F4.39 — Frame Data Explorer: biblioteca técnica de movimientos.
 *
 * Muestra los datos verificados (hoy no hay paquetes con fuente) y, en una
 * sección claramente separada, los registros locales que el usuario crea o
 * importa. Los campos que el usuario deja vacíos quedan ausentes: nunca se
 * rellenan con 0 ni se presentan como datos verificados.
 */
export default function FrameDataExplorer() {
  const t = useOverlayStore((s) => s.t)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const [character, setCharacter] = useState(() => initialCharacter(selectedCharacter, 0))
  const [query, setQuery] = useState('')
  const [hitLevel, setHitLevel] = useState<HitLevel | ''>('')
  const [property, setProperty] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [favorites, setFavorites] = useState<string[]>(readFavorites)
  const [selectedMoveId, setSelectedMoveId] = useState<string | null>(null)
  const [localStore, setLocalStore] = useState<LocalMoveStore>(() => parseLocalMoves(readStoredRaw(LOCAL_MOVES_KEY)))
  const [draft, setDraft] = useState<MoveDraft | null>(null)
  const [formErrors, setFormErrors] = useState<string[]>([])
  const [showImport, setShowImport] = useState(false)
  const [showCatalog, setShowCatalog] = useState(false)
  const [importText, setImportText] = useState('')
  const [importMessage, setImportMessage] = useState<string | null>(null)
  const catalog = useFrameCatalog()

  // M3.1 — el pack del personaje se carga bajo demanda (caché en memoria).
  const packState = useFrameDataPack(character)
  const pack = packState.pack
  const packMeta = metadataForCharacter(character)
  const infoPack = pack ?? packMeta
  // Verificados del registro + catálogo importado (sin pisar ni duplicar).
  const verifiedMoves = useMemo(() => movesForCharacter(character, catalog), [character, catalog, pack])
  const localMoves = useMemo(() => localMovesForCharacter(localStore, character), [localStore, character])
  const moves = useMemo(
    () => [...verifiedMoves, ...localRecordsForCharacter(localStore, character)],
    [verifiedMoves, localStore, character],
  )
  const favoriteIds = useMemo(() => new Set(favorites), [favorites])

  const filtered = useMemo(
    () => filterMoves(moves, { query, hitLevel, property, onlyFavorites, favoriteIds }),
    [moves, query, hitLevel, property, onlyFavorites, favoriteIds],
  )
  const levels = useMemo(() => hitLevelsOf(moves), [moves])
  const properties = useMemo(() => propertiesOf(moves), [moves])
  const selectedMove = moves.find((move) => move.id === selectedMoveId) ?? null
  const selectedLocal = selectedMove && isLocalMoveRecord(selectedMove)
    ? localMovesForCharacter(localStore, selectedMove.character).find((m) => m.id === selectedMove.id) ?? null
    : null

  const persist = (next: LocalMoveStore): boolean => {
    setLocalStore(next)
    return writeStoredRaw(LOCAL_MOVES_KEY, serializeLocalMoves(next))
  }

  const onToggleFavorite = (id: string) => {
    const next = toggleFavorite(favorites, id)
    setFavorites(next)
    writeFavorites(next)
  }

  const openCreate = () => {
    setDraft(emptyDraft(character))
    setFormErrors([])
    setShowImport(false)
  }

  const openEdit = (move: LocalMove) => {
    setDraft(draftFromMove(move))
    setFormErrors([])
    setShowImport(false)
  }

  const saveDraft = () => {
    if (!draft) return
    const input: LocalMoveInput = {
      ...(draft.id ? { id: draft.id } : {}),
      character: draft.character,
      command: draft.command,
      name: draft.name,
      startup: draft.startup,
      onBlock: draft.onBlock,
      onHit: draft.onHit,
      recovery: draft.recovery,
      damage: draft.damage,
      hitLevel: draft.hitLevel,
      properties: draft.properties,
    }
    const result = upsertLocalMove(localStore, input)
    if (!result.ok) {
      setFormErrors(result.errors.map((error) => t(ERROR_KEYS[error])))
      return
    }
    persist(result.store)
    setSelectedMoveId(result.move.id)
    setDraft(null)
    setFormErrors([])
    pushToast(t('local.saved_move'), 'ok')
  }

  const deleteLocal = (id: string) => {
    const next = removeLocalMove(localStore, id)
    persist(next)
    if (selectedMoveId === id) setSelectedMoveId(null)
    if (draft?.id === id) setDraft(null)
    pushToast(t('local.deleted'), 'ok')
  }

  const runImport = () => {
    const result = importLocalMoves(localStore, importText)
    if (!result.ok) {
      setImportMessage(
        result.error === 'version'
          ? t('local.import_bad_version')
          : result.error === 'json'
            ? t('local.import_bad_json')
            : t('local.import_bad_format'),
      )
      return
    }
    persist(result.store)
    setImportMessage(t('local.import_result', { added: result.added, skipped: result.skipped, invalid: result.invalid }))
    setImportText('')
  }

  const field = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-hud text-[10px] text-t8-text outline-none focus:border-t8-red placeholder:text-t8-text-2/30'

  const fieldRow = (label: string, value: string | number | null | undefined, mono = false) => {
    if (value === null || value === undefined || value === '') return null
    return (
      <div className="flex items-baseline justify-between gap-2 border-b border-t8-border/50 py-1">
        <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{label}</span>
        <span className={`text-[11px] text-t8-text ${mono ? 'font-mono' : 'font-hud'}`}>{value}</span>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-3 py-2">
      {/* Cabecera del módulo */}
      <ModuleHeader
        title={t('framedata.title')}
        icon="note"
        meta={
          <span>
            {GAME_VERSION_LABEL} · {t('framedata.records')}: {totalMoves()}
            {localStore.moves.length > 0 ? ` · ${t('local.mine')}: ${localStore.moves.length}` : ''}
          </span>
        }
      />

      {/* Selector de personaje + búsqueda */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-graphite/60 px-1.5 py-1 transition-colors hover:border-t8-border-hi">
          {bannerPortrait(character) && (
            <img src={bannerPortrait(character)!} alt="" className="h-5 w-5 rounded object-cover object-top" draggable={false} />
          )}
          <select
            value={character}
            onChange={(e) => { setCharacter(e.target.value); setSelectedMoveId(null); setDraft(null); setFormErrors([]) }}
            aria-label={t('framedata.character')}
            className="cursor-pointer bg-transparent font-hud text-[10px] text-t8-text outline-none"
          >
            {CHARACTER_NAMES.map((name) => (
              <option key={name} value={name} className="bg-t8-graphite">{name}</option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-1 transition-colors hover:border-t8-border-hi focus-within:border-t8-red/60">
          <Icon name="search" size={11} className="flex-shrink-0 text-t8-text-2/60" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('framedata.search_placeholder')}
            aria-label={t('framedata.search_placeholder')}
            className="min-w-0 flex-1 bg-transparent font-hud text-[11px] text-t8-text outline-none placeholder:text-t8-text-2/40"
          />
          {query && (
            <button onClick={() => setQuery('')} className="cursor-pointer text-t8-text-2/60 hover:text-t8-text" aria-label={t('filters.clear')}>
              <Icon name="close" size={10} />
            </button>
          )}
        </div>
      </div>

      {/* Filtros: solo se muestran los que existen en los datos reales */}
      <div className="flex flex-wrap items-center gap-1">
        {levels.map((level) => (
          <button
            key={level}
            onClick={() => setHitLevel(hitLevel === level ? '' : level)}
            aria-pressed={hitLevel === level}
            className={`cursor-pointer rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${
              hitLevel === level
                ? 'border-t8-red/60 bg-t8-red/20 text-t8-red'
                : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
            }`}
          >
            {t(`framedata.level_${level}`)}
          </button>
        ))}
        {properties.length > 0 && (
          <select
            value={property}
            onChange={(e) => setProperty(e.target.value)}
            aria-label={t('framedata.property')}
            className="cursor-pointer rounded-t8 border border-t8-border bg-t8-graphite px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider text-t8-text-2 outline-none hover:border-t8-border-hi hover:text-t8-text"
          >
            <option value="">{t('framedata.all_properties')}</option>
            {properties.map((p) => <option key={p} value={p} className="bg-t8-graphite">{p}</option>)}
          </select>
        )}
        <button
          onClick={() => setOnlyFavorites((v) => !v)}
          aria-pressed={onlyFavorites}
          className={`flex cursor-pointer items-center gap-1 rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${
            onlyFavorites
              ? 'border-t8-favorite/60 bg-t8-favorite/15 text-t8-favorite'
              : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
          }`}
        >
          <Icon name={onlyFavorites ? 'star-filled' : 'star'} size={9} />
          {t('framedata.favorites')}{favorites.length > 0 ? ` (${favorites.length})` : ''}
        </button>
        <span className="ml-auto flex items-center gap-1">
          <Button size="xs" variant="primary" onClick={openCreate}>
            + {t('local.add_move')}
          </Button>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => { setShowImport((v) => !v); setDraft(null); setImportMessage(null) }}
            aria-pressed={showImport}
          >
            {t('local.import')}
          </Button>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => { setShowCatalog((v) => !v); setDraft(null); setShowImport(false) }}
            aria-pressed={showCatalog}
          >
            {t('catalog.open')}
          </Button>
        </span>
      </div>

      {showCatalog && <CatalogImportPanel onClose={() => setShowCatalog(false)} />}

      {packState.status === 'error' && (
        <div className="flex items-center gap-2 rounded-t8 border border-t8-error/40 bg-t8-error/10 px-2 py-1 font-hud text-[10px] text-t8-error">
          <span>{t('framedata.load_error')}</span>
          <button
            onClick={packState.retry}
            className="ml-auto cursor-pointer rounded-t8 border border-t8-error/50 px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider hover:bg-t8-error/15"
          >
            {t('framedata.retry')}
          </button>
        </div>
      )}

      {/* Formulario local de alta/edición */}
      {draft && (
        <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated p-2 shadow-t8-inset">
          <div className="mb-1 flex items-center gap-2">
            <span className="font-hud text-[10px] font-bold uppercase tracking-wider text-t8-text">
              {draft.id ? t('local.edit_move') : t('local.add_move')}
            </span>
            <Badge tone="accent">{t('local.personal_tag')}</Badge>
            <span className="ml-auto font-mono text-[8px] text-t8-text-2/50">{t('local.no_verified_source')}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.character')}</span>
              <select value={draft.character} onChange={(e) => setDraft({ ...draft, character: e.target.value })} className={field}>
                {CHARACTER_NAMES.map((name) => <option key={name} value={name} className="bg-t8-graphite">{name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.command')}</span>
              <input value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} placeholder="df+2" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.name')}</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.startup')}</span>
              <input value={draft.startup} onChange={(e) => setDraft({ ...draft, startup: e.target.value })} inputMode="numeric" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.on_block')}</span>
              <input value={draft.onBlock} onChange={(e) => setDraft({ ...draft, onBlock: e.target.value })} inputMode="numeric" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.on_hit')}</span>
              <input value={draft.onHit} onChange={(e) => setDraft({ ...draft, onHit: e.target.value })} inputMode="numeric" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.recovery')}</span>
              <input value={draft.recovery} onChange={(e) => setDraft({ ...draft, recovery: e.target.value })} inputMode="numeric" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.damage')}</span>
              <input value={draft.damage} onChange={(e) => setDraft({ ...draft, damage: e.target.value })} inputMode="numeric" className={field} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('framedata.hit_level')}</span>
              <select value={draft.hitLevel} onChange={(e) => setDraft({ ...draft, hitLevel: e.target.value as HitLevel | '' })} className={field}>
                <option value="">—</option>
                {LOCAL_HIT_LEVELS.map((level) => (
                  <option key={level} value={level} className="bg-t8-graphite">{t(`framedata.level_${level}`)}</option>
                ))}
              </select>
            </label>
            <label className="col-span-2 flex flex-col gap-0.5">
              <span className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">{t('local.properties')}</span>
              <input value={draft.properties} onChange={(e) => setDraft({ ...draft, properties: e.target.value })} placeholder={t('local.properties_hint')} className={field} />
            </label>
            <div className="flex items-end gap-1">
              <Button size="sm" variant="primary" onClick={saveDraft} className="flex-1">
                {t('local.save')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => { setDraft(null); setFormErrors([]) }}>
                {t('matchup.cancel')}
              </Button>
            </div>
          </div>
          {formErrors.length > 0 && (
            <p className="mt-1 font-hud text-[9px] text-t8-error">{formErrors.join(' · ')}</p>
          )}
        </div>
      )}

      {/* Importación local desde JSON */}
      {showImport && (
        <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated p-2 shadow-t8-inset">
          <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
            {t('local.import_title')} · {t('local.personal_tag')}
          </p>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={3}
            placeholder={t('local.import_placeholder')}
            className={`${field} resize-none font-mono`}
          />
          <div className="mt-1 flex items-center gap-1.5">
            <Button size="sm" variant="primary" onClick={runImport} disabled={!importText.trim()}>
              {t('local.import')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => { setShowImport(false); setImportMessage(null) }}>
              {t('matchup.cancel')}
            </Button>
            {importMessage && <span className="min-w-0 flex-1 font-hud text-[9px] text-t8-text-2">{importMessage}</span>}
          </div>
        </div>
      )}

      {/* Lista de movimientos o estado vacío honesto */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-t8 border border-t8-border bg-t8-graphite/50">
        {packState.status === 'loading' ? (
          <div className="flex h-full min-h-[80px] items-center justify-center p-4 font-hud text-[10px] uppercase tracking-wider text-t8-text-2/70">
            {t('framedata.loading')}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="note"
            title={verifiedMoves.length > 0 || localMoves.length > 0 ? t('framedata.no_results') : t('framedata.no_data_title')}
            hint={verifiedMoves.length > 0 || localMoves.length > 0 ? t('framedata.no_results_hint') : t('framedata.no_data_hint')}
            action={
              verifiedMoves.length === 0 && localMoves.length === 0 ? (
                <Button size="sm" variant="primary" onClick={openCreate} className="mt-1">
                  + {t('local.add_move')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-t8-border/70 bg-t8-carbon/95">
              <tr className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                <th className="px-2 py-1 font-semibold">{t('framedata.move')}</th>
                <th className="px-2 py-1 font-semibold">{t('framedata.startup')}</th>
                <th className="px-2 py-1 font-semibold">{t('framedata.on_block')}</th>
                <th className="px-2 py-1 font-semibold">{t('framedata.on_hit')}</th>
                <th className="px-2 py-1 font-semibold">{t('framedata.damage')}</th>
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((move) => (
                <tr
                  key={move.id}
                  onClick={() => setSelectedMoveId(move.id)}
                  className={`cursor-pointer border-t border-t8-border/50 font-hud text-[10px] text-t8-text-2 transition-colors hover:bg-t8-red/10 hover:text-t8-text ${selectedMoveId === move.id ? 'bg-t8-red/15' : ''}`}
                >
                  <td className="px-2 py-1">
                    <span className="font-mono text-[10px] text-t8-text">{move.command}</span>
                    {move.name && <span className="ml-1.5 text-t8-text-2/70">{move.name}</span>}
                    {move.hitLevel && <span className="ml-1.5 rounded border border-t8-border px-1 py-px font-hud text-[7px] uppercase tracking-wider text-t8-text-2">{t(`framedata.level_${move.hitLevel}`)}</span>}
                    {isLocalMoveRecord(move) && <span className="ml-1.5 rounded border border-t8-red/50 px-1 py-px font-hud text-[7px] uppercase tracking-wider text-t8-red">{t('local.badge')}</span>}
                    {/* Badge de verificación: estado declarado por el catálogo o por la fuente */}
                    {move.sourceId !== LOCAL_SOURCE_ID && move.verificationStatus && (
                      <Badge tone="default" className="ml-1.5 text-[7px] uppercase tracking-wider">
                        {t(verificationKey(move.verificationStatus))}
                      </Badge>
                    )}
                  </td>
                  <td className="px-2 py-1 font-mono">{formatStartup(move)}</td>
                  <td className={`px-2 py-1 font-mono ${move.onBlock !== undefined && move.onBlock < 0 ? 'text-t8-error' : move.onBlock !== undefined && move.onBlock > 0 ? 'text-t8-success' : ''}`}>
                    {formatFrameText(move.onBlock, move.onBlockText)}
                  </td>
                  <td className={`px-2 py-1 font-mono ${move.onHit !== undefined && move.onHit < 0 ? 'text-t8-error' : move.onHit !== undefined && move.onHit > 0 ? 'text-t8-success' : ''}`}>{formatFrameText(move.onHit, move.onHitText)}</td>
                  <td className="px-2 py-1 font-mono">{formatDamage(move)}</td>
                  <td className="px-2 py-1 text-right">
                    <button
                      onClick={(e) => { e.stopPropagation(); onToggleFavorite(move.id) }}
                      aria-label={t('framedata.favorite')}
                      className={`cursor-pointer ${favoriteIds.has(move.id) ? 'text-t8-favorite' : 'text-t8-text-2/40 hover:text-t8-text'}`}
                    >
                      <Icon name={favoriteIds.has(move.id) ? 'star-filled' : 'star'} size={11} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Ficha detallada */}
      {selectedMove && (
        <div className="rounded-t8 border border-t8-border-hi bg-t8-elevated px-3 py-2 shadow-t8-inset">
          <div className="mb-1 flex items-center gap-2">
            <span className="font-mono text-[12px] font-bold text-t8-red">{selectedMove.command}</span>
            {selectedMove.name && <span className="truncate font-hud text-[11px] text-t8-text">{selectedMove.name}</span>}
            {isLocalMoveRecord(selectedMove) && <Badge tone="accent">{t('local.badge')}</Badge>}
            {selectedLocal && (
              <>
                <button onClick={() => openEdit(selectedLocal)} className="ml-auto cursor-pointer text-t8-text-2 hover:text-t8-text" aria-label={t('local.edit')} title={t('local.edit')}>
                  <Icon name="pencil" size={11} />
                </button>
                <button onClick={() => deleteLocal(selectedLocal.id)} className="cursor-pointer text-t8-text-2 hover:text-t8-error" aria-label={t('local.delete')} title={t('local.delete')}>
                  <Icon name="close" size={11} />
                </button>
              </>
            )}
            <button onClick={() => setSelectedMoveId(null)} className={`${selectedLocal ? '' : 'ml-auto'} cursor-pointer text-t8-text-2 hover:text-t8-text`} aria-label={t('tips.close_window')}>
              <Icon name="close" size={11} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-4">
            {fieldRow(t('framedata.startup'), formatStartup(selectedMove), true)}
            {fieldRow(t('framedata.recovery'), formatRecovery(selectedMove), true)}
            {fieldRow(t('framedata.on_block'), formatFrameText(selectedMove.onBlock, selectedMove.onBlockText), true)}
            {fieldRow(t('framedata.on_hit'), formatFrameText(selectedMove.onHit, selectedMove.onHitText), true)}
            {fieldRow(t('framedata.damage'), formatDamage(selectedMove), true)}
            {fieldRow(t('framedata.hit_level'), selectedMove.hitLevel ? t(`framedata.level_${selectedMove.hitLevel}`) : selectedMove.hitLevelText ?? null)}
            {fieldRow(t('framedata.punish_window'), punishmentFrames(selectedMove.onBlock), true)}
          </div>
          {selectedMove.properties.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {selectedMove.properties.map((p) => <Badge key={p} tone="accent">{p}</Badge>)}
            </div>
          )}
          <p className="mt-1.5 font-mono text-[9px] text-t8-text-2/50">
            {t('framedata.source')}: {selectedMove.sourceId === LOCAL_SOURCE_ID ? t('local.no_verified_source') : sourceForMove(selectedMove, catalog)?.name ?? t('framedata.unknown_source')}
            {selectedMove.originalNotation ? ` · ${selectedMove.originalNotation}` : ''}
          </p>
        </div>
      )}

      {/* Versión y procedencia de los datos */}
      <p className="flex items-center gap-1 border-t border-t8-border/60 pt-1 font-mono text-[9px] text-t8-text-2/50">
        <Icon name="help" size={9} />
        {infoPack
          ? `${infoPack.gameVersion}${infoPack.updatedAt ? ` · ${infoPack.updatedAt}` : ''} · ${infoPack.sources.map((s) => `${s.name} (${s.license})`).join(', ')}`
          : catalog.sources.length > 0
            ? `${catalog.sources[0].gameVersion} · ${catalog.sources.map((s) => `${s.name} (${s.license})`).join(', ')}`
            : `${t('framedata.pending')}${localStore.moves.length > 0 ? ` · ${t('local.local_only_note')}` : ''}`}
      </p>
    </div>
  )
}
