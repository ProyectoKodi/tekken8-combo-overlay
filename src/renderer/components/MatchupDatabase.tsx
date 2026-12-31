import { verificationKey } from '../utils/verificationLabel'
import { useEffect, useMemo, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { CHARACTER_NAMES, initialCharacter } from '../types/combo'
import { bannerPortrait } from '../utils/bannerAssets'
import { movesForCharacter } from '../framedata/catalog'
import { formatFrameText } from '../framedata/derived'
import { matchupFrameViewState, queryMatchupMoves } from '../framedata/matchupFrameData'
import { useFrameCatalog } from '../store/frameCatalogStore'
import { useFrameDataPack } from '../framedata/useFrameDataPack'
import CatalogImportPanel from './CatalogImportPanel'
import {
  MATCHUP_KEY,
  addDangerousMove,
  addMatchupNote,
  createMatchup,
  deleteMatchup,
  deleteMatchupNote,
  derivedPunishments,
  emptyMatchupDatabase,
  listMatchups,
  matchupId,
  parseMatchupDatabase,
  removeDangerousMove,
  rivalThrows,
  toggleMatchupFavorite,
  updateDangerousMove,
  updateMatchup,
  updateMatchupNote,
  type InfoClass,
  type MatchupDatabase as MatchupDb,
  type MatchupRecord,
  type MatchupResult,
  type MatchupStrategy,
} from '../framedata/matchup'
import Icon from './ui/Icon'
import Badge from './ui/Badge'
import Button from './ui/Button'
import EmptyState from './ui/EmptyState'
import ProgressBar from './ui/ProgressBar'
import ModuleHeader from './ui/ModuleHeader'

type Tab = 'summary' | 'danger' | 'strategy' | 'notes' | 'framedata'
type FrameTarget = 'own' | 'rival'

const STRATEGY_FIELDS: Array<{ key: keyof MatchupStrategy; labelKey: string }> = [
  { key: 'tips', labelKey: 'strategy_tips' },
  { key: 'favorable', labelKey: 'strategy_favorable' },
  { key: 'dangerous', labelKey: 'strategy_dangerous' },
  { key: 'mistakes', labelKey: 'strategy_mistakes' },
  { key: 'gameplan', labelKey: 'strategy_gameplan' },
  { key: 'freeNotes', labelKey: 'strategy_free' },
]

const INFO_CLASSES: InfoClass[] = ['personal', 'pending', 'verified']
const INFO_TONE: Record<InfoClass, 'default' | 'accent' | 'warning' | 'info' | 'success'> = {
  verified: 'success',
  personal: 'accent',
  pending: 'warning',
  derived: 'info',
}

function readDatabase(): MatchupDb {
  try {
    return parseMatchupDatabase(localStorage.getItem(MATCHUP_KEY))
  } catch {
    return emptyMatchupDatabase()
  }
}

// Última elección propia de Matchup: sobrevive al desmontaje al cambiar de módulo,
// así que el personaje global solo sirve de valor inicial la primera vez.
const PICK_KEY = 'matchup.lastPick'

function readPick(globalCharacter: string | null): { own: string; rival: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null')
    if (raw && typeof raw.own === 'string' && typeof raw.rival === 'string') {
      return { own: initialCharacter(raw.own, 0), rival: initialCharacter(raw.rival, 1) }
    }
  } catch { /* sin elección guardada: se usa el valor inicial */ }
  return { own: initialCharacter(globalCharacter, 0), rival: CHARACTER_NAMES[1] ?? 'Kazuya' }
}

function writeDatabase(db: MatchupDb): void {
  try {
    localStorage.setItem(MATCHUP_KEY, JSON.stringify(db))
  } catch (error) {
    console.error('[matchup] no se pudo guardar la base:', error)
  }
}

/**
 * F4.27 — Matchup Database.
 *
 * Centro de consulta por enfrentamiento: reúne castigos derivados de F4.25,
 * agarres de F4.26 y la estrategia personal del usuario, manteniendo cada
 * información con su clasificación (verificada, personal, pendiente, derivada).
 */
export default function MatchupDatabase() {
  const t = useOverlayStore((s) => s.t)
  const [db, setDb] = useState<MatchupDb>(readDatabase)
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const [initialPick] = useState(() => readPick(selectedCharacter))
  const [own, setOwn] = useState(initialPick.own)
  const [rival, setRival] = useState(initialPick.rival)
  useEffect(() => {
    try {
      localStorage.setItem(PICK_KEY, JSON.stringify({ own, rival }))
    } catch { /* almacenamiento lleno o bloqueado: la elección vale solo para esta sesión */ }
  }, [own, rival])
  const [query, setQuery] = useState('')
  const [characterFilter, setCharacterFilter] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('summary')

  // Formularios
  const [moveCommand, setMoveCommand] = useState('')
  const [moveName, setMoveName] = useState('')
  const [moveResponse, setMoveResponse] = useState('')
  const [moveClass, setMoveClass] = useState<InfoClass>('personal')
  const [moveSource, setMoveSource] = useState('')
  const [noteText, setNoteText] = useState('')
  const [noteClass, setNoteClass] = useState<InfoClass>('personal')
  const [noteSource, setNoteSource] = useState('')
  const [strategyDraft, setStrategyDraft] = useState<Partial<MatchupStrategy> | null>(null)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingMoveId, setEditingMoveId] = useState<string | null>(null)
  const [showCatalog, setShowCatalog] = useState(false)
  const [frameTarget, setFrameTarget] = useState<FrameTarget>('own')
  const [frameQuery, setFrameQuery] = useState('')
  const catalog = useFrameCatalog()

  const records = useMemo(
    () => listMatchups(db, { query, character: characterFilter, onlyFavorites }),
    [db, query, characterFilter, onlyFavorites],
  )
  const selected: MatchupRecord | null = selectedId ? db.records[selectedId] ?? null : null

  // M3.1 — los packs del enfrentamiento seleccionado se cargan bajo demanda.
  const ownPackState = useFrameDataPack(selected?.ownCharacter ?? null)
  const rivalPackState = useFrameDataPack(selected?.rivalCharacter ?? null)
  const derivedLoading = ownPackState.status === 'loading' || rivalPackState.status === 'loading'
  const derivedError = ownPackState.status === 'error' || rivalPackState.status === 'error'
  const framePackState = frameTarget === 'own' ? ownPackState : rivalPackState

  const resetFrameLookup = () => {
    setFrameTarget('own')
    setFrameQuery('')
  }

  const apply = (result: MatchupResult, success?: string) => {
    if (!result.ok) {
      const messages: Record<string, string> = {
        invalid_character: t('matchup.error_character'),
        same_character: t('matchup.error_same'),
        not_found: t('matchup.error_not_found'),
        verified_needs_source: t('matchup.error_source'),
        empty_text: t('matchup.error_empty_text'),
      }
      pushToast(messages[result.error] ?? t('matchup.error_generic'), 'error', 5000)
      return false
    }
    setDb(result.db)
    writeDatabase(result.db)
    if (success) pushToast(success, 'ok')
    return true
  }

  const openMatchup = () => {
    const result = createMatchup(db, own, rival)
    if (apply(result)) {
      setSelectedId(matchupId(own, rival))
      setTab('summary')
      resetFrameLookup()
      setStrategyDraft(null)
      setEditingNoteId(null)
      setEditingMoveId(null)
    }
  }

  // Castigos derivados (F4.25) y agarres (F4.26) del enfrentamiento elegido.
  // Usa packs verificados + catálogo importado sin tocar la ficha personal.
  const derived = useMemo(() => {
    if (!selected) return []
    // Con un pack en error, faltarían movimientos propios y se mostraría "—" como si no hubiera respuesta.
    if (derivedLoading || derivedError) return []
    const ownMoves = movesForCharacter(selected.ownCharacter, catalog)
    const rivalMoves = movesForCharacter(selected.rivalCharacter, catalog)
    return derivedPunishments(ownMoves, rivalMoves)
  }, [selected, catalog, derivedLoading, derivedError, ownPackState.pack, rivalPackState.pack])
  const throws = selected ? rivalThrows(selected.rivalCharacter) : []

  // F5.2 — consulta de solo lectura al catálogo comunitario para la ficha abierta.
  const frameData = useMemo(() => {
    if (!selected) return { character: '', total: 0, matches: [] }
    const character = frameTarget === 'own' ? selected.ownCharacter : selected.rivalCharacter
    return queryMatchupMoves(character, frameQuery, catalog)
  }, [selected, frameTarget, frameQuery, catalog, ownPackState.pack, rivalPackState.pack])
  const frameView = selected
    ? matchupFrameViewState({
        packStatus: framePackState.status,
        total: frameData.total,
        matchCount: frameData.matches.length,
        query: frameQuery,
      })
    : 'empty'

  const selectFrameTarget = (next: FrameTarget) => {
    setFrameTarget(next)
    setFrameQuery('')
  }

  const field = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-hud text-[11px] text-t8-text outline-none transition-colors focus:border-t8-red placeholder:text-t8-text-2/30'
  const infoBadge = (infoClass: InfoClass) => <Badge tone={INFO_TONE[infoClass]}>{t(`matchup.class_${infoClass}`)}</Badge>

  const tabButton = (id: Tab, label: string, icon: Parameters<typeof Icon>[0]['name']) => (
    <button
      onClick={() => setTab(id)}
      aria-pressed={tab === id}
      className={`flex cursor-pointer items-center gap-1 rounded-t8 border px-2 py-0.5 font-hud text-[9px] uppercase tracking-wider transition-colors ${
        tab === id ? 'border-t8-red/70 bg-t8-red/20 text-t8-red' : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
      }`}
    >
      <Icon name={icon} size={10} /> {label}
    </button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-3 py-2">
      {/* Cabecera */}
      <ModuleHeader
        title={t('matchup.title')}
        icon="shield"
        meta={
          <span>
            {t('matchup.saved')}: {Object.keys(db.records).length}
          </span>
        }
      />

      {/* Nuevo enfrentamiento */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[{ value: own, set: setOwn }, { value: rival, set: setRival }].map((sel, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-graphite/70 px-1.5 py-1">
            {bannerPortrait(sel.value) && <img src={bannerPortrait(sel.value)!} alt="" className="h-5 w-5 rounded object-cover object-top" draggable={false} />}
            <select value={sel.value} onChange={(e) => sel.set(e.target.value)} aria-label={i === 0 ? t('matchup.own') : t('matchup.rival')} className="max-w-[110px] cursor-pointer bg-transparent font-hud text-[10px] text-t8-text outline-none">
              {CHARACTER_NAMES.map((name) => <option key={name} value={name} className="bg-t8-graphite">{name}</option>)}
            </select>
          </div>
        ))}
        <Button size="xs" variant="primary" onClick={openMatchup}>
          <Icon name="target" size={10} /> {t('matchup.open')}
        </Button>
        <button
          onClick={() => setShowCatalog((v) => !v)}
          aria-pressed={showCatalog}
          className="cursor-pointer rounded-t8 border border-t8-border px-1.5 py-1 font-hud text-[9px] uppercase tracking-wider text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text"
        >
          {t('catalog.open')}
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-1 focus-within:border-t8-red/60">
          <Icon name="search" size={11} className="flex-shrink-0 text-t8-text-2/60" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('matchup.search')} aria-label={t('matchup.search')} className="min-w-0 flex-1 bg-transparent font-hud text-[11px] text-t8-text outline-none placeholder:text-t8-text-2/40" />
        </div>
        <button
          onClick={() => setOnlyFavorites((v) => !v)}
          aria-pressed={onlyFavorites}
          className={`flex cursor-pointer items-center gap-1 rounded-t8 border px-1.5 py-1 font-hud text-[9px] uppercase tracking-wider transition-colors ${onlyFavorites ? 'border-t8-favorite/60 bg-t8-favorite/15 text-t8-favorite' : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'}`}
        >
          <Icon name={onlyFavorites ? 'star-filled' : 'star'} size={9} /> {t('matchup.favorites')}
        </button>
        <select value={characterFilter} onChange={(e) => setCharacterFilter(e.target.value)} aria-label={t('matchup.filter_character')} className="cursor-pointer rounded-t8 border border-t8-border bg-t8-graphite px-1.5 py-1 font-hud text-[9px] uppercase tracking-wider text-t8-text-2 outline-none hover:border-t8-border-hi hover:text-t8-text">
          <option value="">{t('matchup.all_characters')}</option>
          {CHARACTER_NAMES.map((name) => <option key={name} value={name} className="bg-t8-graphite">{name}</option>)}
        </select>
      </div>

      {showCatalog && <CatalogImportPanel onClose={() => setShowCatalog(false)} />}

      {/* Lista de fichas guardadas */}
      <div className="max-h-[130px] min-h-[52px] overflow-y-auto rounded-t8 border border-t8-border bg-t8-graphite/50">
        {records.length === 0 ? (
          <EmptyState icon="note" title={t('matchup.no_saved')} hint={t('matchup.no_saved_hint')} className="py-4" />
        ) : (
          <ul>
            {records.map((record) => (
              <li key={record.id}>
                <button
                  onClick={() => { setSelectedId(record.id); setTab('summary'); setStrategyDraft(null); setEditingNoteId(null); setEditingMoveId(null); resetFrameLookup() }}
                  className={`flex w-full cursor-pointer items-center gap-2 border-b border-t8-border/50 px-2 py-1 text-left font-hud text-[10px] transition-colors hover:bg-t8-red/10 ${selectedId === record.id ? 'bg-t8-red/15 text-t8-text' : 'text-t8-text-2'}`}
                >
                  <span className={`${record.favorite ? 'text-t8-favorite' : 'text-t8-text-2/40'}`}><Icon name={record.favorite ? 'star-filled' : 'star'} size={10} /></span>
                  <span className="text-t8-text">{record.ownCharacter}</span>
                  <span className="text-t8-text-2/40">vs</span>
                  <span className="text-t8-text">{record.rivalCharacter}</span>
                  {record.difficulty > 0 && <span className="ml-2 font-mono text-[9px] text-t8-warning">{'■'.repeat(record.difficulty)}</span>}
                  <span className="ml-auto font-mono text-[9px] text-t8-text-2/50">{new Date(record.updatedAt).toLocaleDateString()}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Ficha seleccionada */}
      {selected ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden rounded-t8 border border-t8-border-hi bg-t8-graphite/60 p-2 shadow-t8-inset">
          <div className="flex items-center gap-2">
            {bannerPortrait(selected.ownCharacter) && <img src={bannerPortrait(selected.ownCharacter)!} alt="" className="h-6 w-6 rounded object-cover object-top" draggable={false} />}
            <span className="font-hud text-[12px] font-bold text-t8-text">{selected.ownCharacter}</span>
            <span className="font-hud text-[10px] text-t8-text-2/50">vs</span>
            {bannerPortrait(selected.rivalCharacter) && <img src={bannerPortrait(selected.rivalCharacter)!} alt="" className="h-6 w-6 rounded object-cover object-top" draggable={false} />}
            <span className="font-hud text-[12px] font-bold text-t8-red">{selected.rivalCharacter}</span>
            <button onClick={() => apply(toggleMatchupFavorite(db, selected.id))} className={`ml-auto cursor-pointer ${selected.favorite ? 'text-t8-favorite' : 'text-t8-text-2/50 hover:text-t8-text'}`} aria-label={t('matchup.favorites')}>
              <Icon name={selected.favorite ? 'star-filled' : 'star'} size={13} />
            </button>
            <button onClick={() => { apply(deleteMatchup(db, selected.id)); setSelectedId(null); resetFrameLookup() }} className="cursor-pointer text-t8-text-2/60 hover:text-t8-error" aria-label={t('matchup.delete')}>
              <Icon name="close" size={12} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {tabButton('summary', t('matchup.tab_summary'), 'note')}
            {tabButton('danger', t('matchup.tab_danger'), 'bolt')}
            {tabButton('strategy', t('matchup.tab_strategy'), 'target')}
            {tabButton('notes', t('matchup.tab_notes'), 'chat')}
            {tabButton('framedata', t('matchup.tab_framedata'), 'ruler')}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'summary' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('matchup.difficulty')}</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} onClick={() => apply(updateMatchup(db, selected.id, { difficulty: selected.difficulty === n ? 0 : n }))} className={`h-4 w-4 cursor-pointer rounded-sm border text-[8px] font-bold ${selected.difficulty >= n ? 'border-t8-warning bg-t8-warning/70 text-black' : 'border-t8-border text-t8-text-2/40'}`}>{n}</button>
                  ))}
                  <span className="ml-auto font-mono text-[9px] text-t8-text-2/50">{new Date(selected.updatedAt).toLocaleString()}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('matchup.confidence')}</span>
                  <input type="range" min={0} max={100} step={5} value={selected.confidence} onChange={(e) => apply(updateMatchup(db, selected.id, { confidence: Number(e.target.value) }))} className="max-w-[140px] flex-1 accent-overlay-accent" />
                  <span className="font-mono text-[9px] text-t8-text-2">{selected.confidence}%</span>
                  <ProgressBar value={selected.confidence} className="max-w-[80px] flex-1" />
                </div>

                <div className="rounded-t8 border border-t8-border bg-t8-carbon/50 p-2">
                  <p className="mb-1 flex items-center gap-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                    <Icon name="target" size={9} /> {t('matchup.punishments')} {infoBadge('derived')}
                  </p>
                  {derivedError && (
                    <div className="mb-1 flex items-center gap-2 font-hud text-[9px] text-t8-error">
                      <span>{t('framedata.load_error')}</span>
                      <button
                        onClick={() => {
                          if (ownPackState.status === 'error') ownPackState.retry()
                          if (rivalPackState.status === 'error') rivalPackState.retry()
                        }}
                        className="cursor-pointer rounded-t8 border border-t8-error/50 px-1.5 py-0.5 text-[8px] uppercase tracking-wider hover:bg-t8-error/15"
                      >
                        {t('framedata.retry')}
                      </button>
                    </div>
                  )}
                  {derivedLoading ? (
                    <p className="font-hud text-[10px] text-t8-text-2/60">{t('framedata.loading')}</p>
                  ) : derived.length === 0 ? (
                    <p className="font-hud text-[10px] text-t8-text-2/60">{t('matchup.pending_data')}</p>
                  ) : (
                    <ul className="flex flex-col gap-0.5 font-mono text-[9px] text-t8-text-2">
                      {derived.slice(0, 5).map((item) => (
                        <li key={item.rival.id}>
                          {item.rival.command} ({formatFrameText(item.rival.onBlock, item.rival.onBlockText)}) → {item.options.map((o) => `${o.response.command} (${o.startup})`).join(', ') || '—'}
                        </li>
                      ))}
                      {derived.length > 5 && (
                        <li className="text-t8-text-2/50">{t('matchup.more_punishments', { count: derived.length - 5 })}</li>
                      )}
                    </ul>
                  )}
                </div>

                <div className="rounded-t8 border border-t8-border bg-t8-carbon/50 p-2">
                  <p className="mb-1 flex items-center gap-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                    <Icon name="hand" size={9} /> {t('matchup.throws')}
                  </p>
                  {throws.length === 0 ? (
                    <p className="font-hud text-[10px] text-t8-text-2/60">{t('matchup.pending_data')}</p>
                  ) : (
                    <ul className="font-mono text-[9px] text-t8-text-2">
                      {throws.map((item) => <li key={item.id}>{item.command} · {item.breakKind}</li>)}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {tab === 'danger' && (
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <input value={moveCommand} onChange={(e) => setMoveCommand(e.target.value)} placeholder={t('matchup.command')} className={field} />
                  <input value={moveName} onChange={(e) => setMoveName(e.target.value)} placeholder={t('matchup.move_name')} className={field} />
                  <input value={moveResponse} onChange={(e) => setMoveResponse(e.target.value)} placeholder={t('matchup.response')} className={field} />
                  <input value={moveSource} onChange={(e) => setMoveSource(e.target.value)} placeholder={t('matchup.source')} className={field} />
                  <select value={moveClass} onChange={(e) => setMoveClass(e.target.value as InfoClass)} className={field}>
                    {INFO_CLASSES.map((c) => <option key={c} value={c} className="bg-t8-graphite">{t(`matchup.class_${c}`)}</option>)}
                  </select>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const payload = { command: moveCommand, name: moveName, response: moveResponse, infoClass: moveClass, source: moveSource, version: moveClass === 'verified' ? 'Tekken 8' : undefined }
                      const result = editingMoveId
                        ? updateDangerousMove(db, selected.id, editingMoveId, payload)
                        : addDangerousMove(db, selected.id, payload)
                      if (apply(result)) {
                        setMoveCommand(''); setMoveName(''); setMoveResponse(''); setMoveSource(''); setEditingMoveId(null)
                      }
                    }}
                  >
                    <Icon name={editingMoveId ? 'check' : 'bolt'} size={10} /> {editingMoveId ? t('matchup.save') : t('matchup.add')}
                  </Button>
                  {editingMoveId && (
                    <Button size="sm" onClick={() => { setEditingMoveId(null); setMoveCommand(''); setMoveName(''); setMoveResponse(''); setMoveSource('') }}>{t('matchup.cancel')}</Button>
                  )}
                </div>
                {selected.dangerousMoves.length === 0 ? (
                  <p className="py-2 text-center font-hud text-[10px] text-t8-text-2/50">{t('matchup.no_danger')}</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {selected.dangerousMoves.map((move) => (
                      <li key={move.id} className="flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-carbon/50 px-2 py-1">
                        <span className="font-mono text-[10px] text-t8-text">{move.command}</span>
                        {move.name && <span className="truncate font-hud text-[9px] text-t8-text-2/70">{move.name}</span>}
                        {infoBadge(move.infoClass)}
                        {move.source && <span className="font-mono text-[8px] text-t8-text-2/50">{move.source}</span>}
                        {move.response && <span className="ml-auto font-hud text-[9px] text-t8-success">→ {move.response}</span>}
                        <button
                          onClick={() => { setEditingMoveId(move.id); setMoveCommand(move.command); setMoveName(move.name); setMoveResponse(move.response ?? ''); setMoveClass(move.infoClass); setMoveSource(move.source ?? '') }}
                          className={`${move.response ? '' : 'ml-auto'} cursor-pointer text-t8-text-2/50 hover:text-t8-text`}
                          aria-label={t('local.edit')}
                          title={t('local.edit')}
                        >
                          <Icon name="pencil" size={10} />
                        </button>
                        <button onClick={() => { apply(removeDangerousMove(db, selected.id, move.id)); if (editingMoveId === move.id) setEditingMoveId(null) }} className="cursor-pointer text-t8-text-2/40 hover:text-t8-error" aria-label={t('ui.remove')}>
                          <Icon name="close" size={10} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === 'strategy' && (
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {STRATEGY_FIELDS.map(({ key, labelKey }) => (
                    <label key={key} className="flex flex-col gap-0.5">
                      <span className="font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t(`matchup.${labelKey}`)}</span>
                      <textarea
                        rows={2}
                        value={strategyDraft?.[key] ?? selected.strategy[key]}
                        onChange={(e) => setStrategyDraft((prev) => ({ ...(prev ?? {}), [key]: e.target.value }))}
                        className={`${field} resize-none`}
                      />
                    </label>
                  ))}
                </div>
                <div className="flex justify-end gap-1">
                  <Button size="xs" onClick={() => setStrategyDraft(null)}>{t('matchup.cancel')}</Button>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() => {
                      if (strategyDraft && apply(updateMatchup(db, selected.id, { strategy: strategyDraft }), t('matchup.saved_ok'))) setStrategyDraft(null)
                    }}
                  >
                    {t('matchup.save')}
                  </Button>
                </div>
              </div>
            )}

            {tab === 'notes' && (
              <div className="flex flex-col gap-1.5">
                {editingNoteId && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-hud text-[9px] uppercase tracking-widest text-t8-warning/80">{t('local.editing')}</span>
                    <Button size="xs" onClick={() => { setEditingNoteId(null); setNoteText(''); setNoteSource('') }}>{t('matchup.cancel')}</Button>
                  </div>
                )}
                <div className="grid grid-cols-[1fr_auto_auto_auto] gap-1.5">
                  <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={t('matchup.note_text')} className={field} />
                  <select value={noteClass} onChange={(e) => setNoteClass(e.target.value as InfoClass)} className={field}>
                    {INFO_CLASSES.map((c) => <option key={c} value={c} className="bg-t8-graphite">{t(`matchup.class_${c}`)}</option>)}
                  </select>
                  <input value={noteSource} onChange={(e) => setNoteSource(e.target.value)} placeholder={t('matchup.source')} className={field} />
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const payload = { text: noteText, infoClass: noteClass, source: noteSource, version: noteClass === 'verified' ? 'Tekken 8' : undefined }
                      const result = editingNoteId
                        ? updateMatchupNote(db, selected.id, editingNoteId, payload)
                        : addMatchupNote(db, selected.id, payload)
                      if (apply(result)) {
                        setNoteText(''); setNoteSource(''); setEditingNoteId(null)
                      }
                    }}
                  >
                    <Icon name={editingNoteId ? 'check' : 'note'} size={10} /> {editingNoteId ? t('matchup.save') : t('matchup.add')}
                  </Button>
                </div>

                <ul className="flex flex-col gap-1">
                  {selected.notes.map((note) => (
                    <li key={note.id} className="flex items-start gap-2 rounded-t8 border border-t8-border bg-t8-carbon/50 px-2 py-1">
                      {infoBadge(note.infoClass)}
                      <span className="min-w-0 flex-1 font-hud text-[10px] text-t8-text/90">{note.text}</span>
                      {note.source && <span className="font-mono text-[8px] text-t8-text-2/50">{note.source} {note.version}</span>}
                      <button
                        onClick={() => { setEditingNoteId(note.id); setNoteText(note.text); setNoteClass(note.infoClass); setNoteSource(note.source ?? '') }}
                        className="cursor-pointer text-t8-text-2/50 hover:text-t8-text"
                        aria-label={t('local.edit')}
                        title={t('local.edit')}
                      >
                        <Icon name="pencil" size={10} />
                      </button>
                      <button onClick={() => { apply(deleteMatchupNote(db, selected.id, note.id)); if (editingNoteId === note.id) { setEditingNoteId(null); setNoteText(''); setNoteSource('') } }} className="cursor-pointer text-t8-text-2/40 hover:text-t8-error" aria-label={t('local.delete')} title={t('local.delete')}>
                        <Icon name="close" size={10} />
                      </button>
                    </li>
                  ))}
                </ul>

                {selected.history.length > 0 && (
                  <div>
                    <p className="mb-0.5 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/50">{t('matchup.history')}</p>
                    <ul className="max-h-24 overflow-y-auto font-mono text-[9px] text-t8-text-2/50">
                      {[...selected.history].reverse().map((entry, i) => (
                        <li key={i}>{new Date(entry.at).toLocaleString()} · {entry.text}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {tab === 'framedata' && (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'own' as const, label: t('matchup.own'), character: selected.ownCharacter },
                    { id: 'rival' as const, label: t('matchup.rival'), character: selected.rivalCharacter },
                  ]).map((option) => (
                    <button
                      key={option.id}
                      onClick={() => selectFrameTarget(option.id)}
                      aria-pressed={frameTarget === option.id}
                      className={`flex cursor-pointer items-center gap-1 rounded-t8 border px-1.5 py-0.5 font-hud text-[9px] transition-colors ${
                        frameTarget === option.id
                          ? 'border-t8-red/70 bg-t8-red/20 text-t8-red'
                          : 'border-t8-border text-t8-text-2 hover:border-t8-border-hi hover:text-t8-text'
                      }`}
                    >
                      {bannerPortrait(option.character) && (
                        <img src={bannerPortrait(option.character)!} alt="" className="h-4 w-4 rounded object-cover object-top" draggable={false} />
                      )}
                      <span className="text-[8px] uppercase opacity-60">{option.label}</span>
                      <span className="font-semibold">{option.character}</span>
                    </button>
                  ))}
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/80 px-2 py-1 focus-within:border-t8-red/60">
                    <Icon name="search" size={11} className="flex-shrink-0 text-t8-text-2/60" />
                    <input
                      value={frameQuery}
                      onChange={(e) => setFrameQuery(e.target.value)}
                      placeholder={t('matchup.frame_search')}
                      aria-label={t('matchup.frame_search')}
                      className="min-w-0 flex-1 bg-transparent font-hud text-[10px] text-t8-text outline-none placeholder:text-t8-text-2/40"
                    />
                    {frameQuery && (
                      <button onClick={() => setFrameQuery('')} className="cursor-pointer text-t8-text-2/60 hover:text-t8-text" aria-label={t('matchup.cancel')}>
                        <Icon name="close" size={10} />
                      </button>
                    )}
                  </div>
                </div>

                <p className="flex items-start gap-1 font-hud text-[9px] leading-snug text-t8-text-2/60">
                  <Icon name="help" size={10} className="mt-px flex-shrink-0" />
                  {t('matchup.frame_disclaimer')}
                </p>

                {frameView === 'loading' ? (
                  <p className="rounded-t8 border border-t8-border bg-t8-graphite/50 p-3 text-center font-hud text-[10px] uppercase tracking-wider text-t8-text-2/70">
                    {t('framedata.loading')}
                  </p>
                ) : frameView === 'error' ? (
                  <div className="flex items-center gap-2 rounded-t8 border border-t8-error/40 bg-t8-error/10 px-2 py-1 font-hud text-[10px] text-t8-error">
                    <span>{t('framedata.load_error')}</span>
                    <button
                      onClick={framePackState.retry}
                      className="ml-auto cursor-pointer rounded-t8 border border-t8-error/50 px-1.5 py-0.5 font-hud text-[9px] uppercase tracking-wider hover:bg-t8-error/15"
                    >
                      {t('framedata.retry')}
                    </button>
                  </div>
                ) : frameView === 'missing' ? (
                  <EmptyState icon="note" title={t('matchup.frame_no_pack')} hint={t('matchup.frame_no_pack_hint')} />
                ) : frameView === 'not_found' ? (
                  <EmptyState icon="search" title={t('matchup.frame_not_found')} hint={t('matchup.frame_not_found_hint')} />
                ) : frameView === 'empty' ? (
                  <EmptyState icon="note" title={t('matchup.frame_empty')} hint={t('matchup.frame_empty_hint')} />
                ) : (
                  <div className="min-h-0 overflow-x-auto rounded-t8 border border-t8-border bg-t8-graphite/50">
                    <div className="flex items-center gap-2 border-b border-t8-border/60 px-2 py-1 font-mono text-[9px] text-t8-text-2/60">
                      <Icon name="ruler" size={10} />
                      <span className="text-t8-text-2">{frameData.character}</span>
                      <span>{t('framedata.records')}: {frameData.total}</span>
                    </div>
                    <table className="w-full border-collapse text-left">
                      <thead className="sticky top-0 bg-t8-carbon/95">
                        <tr className="font-hud text-[8px] uppercase tracking-widest text-t8-text-2/60">
                          <th className="px-2 py-1 font-semibold">{t('framedata.move')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.startup')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.on_block')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.on_hit')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.damage')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.hit_level')}</th>
                          <th className="px-2 py-1 font-semibold">{t('framedata.recovery')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {frameData.matches.map((view) => (
                          <tr key={view.move.id} className="border-t border-t8-border/50 align-top font-hud text-[9px]">
                            <td className="px-2 py-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-[10px] text-t8-text">{view.move.command}</span>
                                {view.move.name && <span className="text-t8-text-2/80">{view.move.name}</span>}
                                <Badge tone={view.completeness === 'complete' ? 'success' : 'warning'}>
                                  {t(view.completeness === 'complete' ? 'matchup.frame_complete' : 'matchup.frame_partial')}
                                </Badge>
                                {view.verificationStatus && <Badge tone="accent">{t(verificationKey(view.verificationStatus))}</Badge>}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[8px] text-t8-text-2/50">
                                <span title={view.sourceLicense ?? undefined}>
                                  {t('matchup.source')}: {view.sourceName ?? t('framedata.unknown_source')}
                                </span>
                                {view.move.originalNotation && <span className="font-mono">{view.move.originalNotation}</span>}
                                {view.properties.length > 0 && <span className="font-mono">{view.properties.join(' · ')}</span>}
                              </div>
                            </td>
                            <td className="px-2 py-1 font-mono text-t8-text-2">{view.startup}</td>
                            <td className={`px-2 py-1 font-mono ${view.move.onBlock !== undefined && view.move.onBlock < 0 ? 'text-t8-error' : view.move.onBlock !== undefined && view.move.onBlock > 0 ? 'text-t8-success' : 'text-t8-text-2'}`}>
                              {view.onBlock}
                            </td>
                            <td className="px-2 py-1 font-mono text-t8-text-2">{view.onHit}</td>
                            <td className="px-2 py-1 font-mono text-t8-text-2">{view.damage}</td>
                            <td className="px-2 py-1 font-mono text-t8-text-2">{view.hitLevel}</td>
                            <td className="px-2 py-1 font-mono text-t8-text-2">{view.recovery}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center rounded-t8 border border-dashed border-t8-border">
          <EmptyState icon="target" title={t('matchup.select_hint')} hint={t('matchup.select_hint_detail')} />
        </div>
      )}
    </div>
  )
}
