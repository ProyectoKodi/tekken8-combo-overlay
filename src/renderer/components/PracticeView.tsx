import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { Combo } from '../types/combo'
import { parseNotation, type NotationToken } from '../utils/notationParser'
import { BADGE_STYLES, TAG_STYLES } from '../utils/badgeStyles'
import { useOverlayStore } from '../store/overlayStore'
import {
  abandonPracticeSession,
  activePracticeSession,
  beginPracticeSession,
  hitRate,
  loadPracticeProgress,
  practiceExerciseStatus,
  practiceStatsByCharacter,
  recordPracticeAttempt,
  savePracticeProgress,
  totalsForCharacter,
  totalsForExercise,
  type PracticeExerciseStatus,
  type PracticeProgress,
} from '../practice/practiceProgress'
import Icon from './ui/Icon'

function newAttemptId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch { /* usa el respaldo */ }
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function PracticeToken({ token }: { token: NotationToken }) {
  if (token.type === 'separator') return <img src="https://tekken8combo.kagewebsite.com/tpl/img/input/follow.svg" alt="►" className="h-3 w-auto mx-1 opacity-50" draggable={false} loading="eager" />
  if (token.type === 'image') return <img src={token.src} alt={token.alt} title={token.alt} draggable={false} className="h-[26px] w-auto select-none" loading="eager" onError={(e) => { const span = document.createElement('span'); span.textContent = token.alt; span.className = 'text-[10px] text-white/70 font-mono'; e.currentTarget.parentElement?.replaceChild(span, e.currentTarget) }} />
  if (token.type === 'badge') return <span className={`text-[9px] font-hud px-1.5 py-0.5 rounded ${BADGE_STYLES[token.color]}`}>{token.value}</span>
  return <span className="font-hud text-[10px] text-white/70">{token.value}</span>
}

function tagLabel(tag: string, t: (path: string) => string): string {
  // Los tags de escenario no tienen clave de traducción: se muestran con 📍
  if (/^stage:/i.test(tag)) return `📍 ${tag.replace(/^stage:\s*/i, '')}`
  const key = `filters.tags.${tag}`
  const translated = t(key)
  // Si la traducción no existe, getTranslation devuelve la ruta completa
  return translated === key ? tag : translated
}

export default function PracticeView() {
  const [state, setState] = useState<{ combo: Combo | null; index: number; total: number }>({ combo: null, index: -1, total: 0 })
  const [mini, setMini] = useState(false)
  // Resumen de la sesión abierta: intentos y aciertos desde que se mostró el combo.
  const logRef = useRef({ attempts: 0, hits: 0 })
  const [showSummary, setShowSummary] = useState(false)
  const [showCharStats, setShowCharStats] = useState(false)
  const closeRef = useRef<() => void>(() => {})
  const t = useOverlayStore((s) => s.t)
  const rowRef = useRef<HTMLDivElement>(null)
  // F5.3: progreso personal de la tira de pr�ctica (clave propia, tolerante a datos corruptos).
  const [progress, setProgress] = useState<PracticeProgress>(() => loadPracticeProgress())
  const progressRef = useRef(progress)

  const applyProgress = (next: PracticeProgress): void => {
    progressRef.current = next
    setProgress(next)
    savePracticeProgress(next)
  }

  useEffect(() => {
    // 1. Al abrir la ventana, pedimos el combo que se quedó "pendiente" en el proceso principal
    window.electronAPI.getPendingPracticeCombo().then((p) => setState(p))

    // 2. Si la ventana ya estaba abierta y hacemos clic en otro combo, lo recibimos por aquí
    const unlisten = window.electronAPI.onPracticeCombo((p) => setState(p))
    const unMini = window.electronAPI.onPracticeMini((m) => setMini(m))
    window.electronAPI.getPracticeMini().then(setMini).catch((err) => console.warn('[overlay] operación omitida:', err))
    return () => { if (typeof unlisten === 'function') unlisten(); unMini() }
  }, [])

  // Temporizador de práctica: 1 latido por segundo + refresco de stats cada 30 s
  useEffect(() => {
    const beat = setInterval(() => window.electronAPI.practiceHeartbeat(), 1000)
    return () => clearInterval(beat)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Tauri no soporta `-webkit-app-region: drag` (solo Electron). La tira y la
  // mini-tarjeta se arrastran pidiendo el arrastre nativo de la ventana; en
  // Electron `startWindowDrag` no existe y el CSS sigue haciendo el trabajo.
  const beginDrag = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.no-drag')) return
    window.electronAPI.startWindowDrag?.()
  }

  const combo = state.combo
  const tokens = parseNotation(combo?.notation ?? '')
  const totals = combo ? totalsForExercise(progress, combo.character, combo.id) : { attempts: 0, hits: 0 }
  const accuracy = hitRate(totals)
  const session = combo ? activePracticeSession(progress, combo.character, combo.id) : undefined
  const exerciseStatus: PracticeExerciseStatus = combo ? practiceExerciseStatus(progress, combo.character, combo.id) : 'new'
  const characterTotals = combo ? totalsForCharacter(progress, combo.character) : { attempts: 0, hits: 0 }
  const charStats = practiceStatsByCharacter(progress)
  const STATUS_STYLE: Record<PracticeExerciseStatus, string> = {
    new: 'border-white/10 bg-white/5 text-t8-text-2',
    active: 'border-t8-warning/50 bg-t8-warning/10 text-t8-warning',
    practiced: 'border-t8-success/50 bg-t8-success/10 text-t8-success',
  }

  // F5.3: al mostrar un combo se inicia (o recupera) su sesión de práctica.
  // Cambiar de combo o de personaje abandona la sesión activa anterior sin
  // borrar sus intentos ya guardados.
  useEffect(() => {
    if (!combo) return
    logRef.current = { attempts: 0, hits: 0 }
    setShowSummary(false)
    const result = beginPracticeSession(progressRef.current, {
      character: combo.character,
      exerciseId: combo.id,
      notation: combo.notation,
    })
    if (!result.ok || !result.created) return
    applyProgress(result.progress)
  }, [combo?.id, combo?.character, combo?.notation])

  const startSession = () => {
    if (!combo) return
    const result = beginPracticeSession(progressRef.current, {
      character: combo.character,
      exerciseId: combo.id,
      notation: combo.notation,
    })
    if (!result.ok || !result.created) return
    applyProgress(result.progress)
  }

  const registerAttempt = (success: boolean) => {
    if (!combo) return
    const active = activePracticeSession(progressRef.current, combo.character, combo.id)
    if (!active) return
    const result = recordPracticeAttempt(progressRef.current, active.id, newAttemptId(), success)
    if (!result.ok) return
    if (result.duplicate) {
      // Feedback: el intento ya fue registrado previamente; no duplicar state
      applyProgress(result.progress)
      return
    }
    logRef.current = { attempts: logRef.current.attempts + 1, hits: logRef.current.hits + (success ? 1 : 0) }
    applyProgress(result.progress)
  }

  // Con intentos en esta sesión se muestra el resumen antes de cerrar.
  const requestClose = () => {
    if (showSummary || logRef.current.attempts === 0) window.electronAPI.closePractice()
    else setShowSummary(true)
  }
  closeRef.current = requestClose

  const cancelSession = () => {
    if (!combo) return
    const active = activePracticeSession(progressRef.current, combo.character, combo.id)
    if (!active) return
    const result = abandonPracticeSession(progressRef.current, active.id)
    if (!result.ok || !result.changed) return
    applyProgress(result.progress)
  }

  if (!combo) {
    return <div className="flex h-full w-full items-center justify-center bg-t8-carbon font-mono text-xs text-t8-text-2">{t('practice.loading')}</div>;
  }

  if (mini) {
    // Mini-tarjeta anclada a la esquina: solo notación + daño, y todo el
    // cuerpo es zona de arrastre para moverla donde no estorbe.
    return (
      <div onMouseDown={beginDrag} className="drag-region flex h-full w-full items-center gap-2 overflow-hidden rounded-t8 border border-t8-border-hi bg-t8-graphite/95 px-2.5">
        <span className="flex-shrink-0 font-hud text-[9px] font-bold uppercase tracking-wider text-t8-red">{combo.character}</span>
        {combo.damage > 0 && <span className="flex-shrink-0 font-mono text-[9px] text-t8-text-2">{combo.damage} DMG</span>}
        <span className="flex-shrink-0 text-t8-text-2/30">|</span>
        <div ref={rowRef} className="no-drag flex min-w-0 flex-1 items-center overflow-x-auto" style={{ scrollbarWidth: 'none' }}
          onWheel={(e) => { if (rowRef.current) rowRef.current.scrollLeft += e.deltaY }}>
          <div className="flex w-max flex-nowrap items-center gap-0">
            {tokens.map((token, i) => <PracticeToken key={i} token={token} />)}
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-0.5">
          {state.total > 1 && <span className="font-mono text-[9px] text-t8-text-2">{state.index + 1}/{state.total}</span>}
          <button onClick={() => window.electronAPI.togglePracticeMini()} className="no-drag flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 hover:bg-white/10 hover:text-t8-text" title={t('tips.mini_exit')}><Icon name="upload" size={10} /></button>
          <button onClick={() => requestClose()} className="no-drag flex h-5 w-5 cursor-pointer items-center justify-center rounded-t8 text-t8-text-2 hover:bg-t8-error/20 hover:text-t8-error" title={t('tips.close_escape')}><Icon name="close" size={10} /></button>
        </div>
      </div>
    )
  }

  return (
    <div onMouseDown={beginDrag} className="drag-region relative flex h-full w-full flex-col overflow-hidden border-b border-t8-border bg-t8-carbon shadow-lg">

      <div className="flex items-center gap-2.5 overflow-x-auto border-b border-t8-border bg-t8-graphite/70 px-2 py-1 font-hud text-[9px]" style={{ scrollbarWidth: 'none' }}>
        <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-t8-red">
          <span className="inline-block h-2.5 w-[3px] rounded-full bg-t8-red" />
          {combo.character}
        </span>
        <span className="text-t8-text-2/20">|</span>

        <span title={t(`practice.status_${exerciseStatus}_hint`)} className={`flex-shrink-0 rounded border px-1.5 py-[1px] font-bold uppercase tracking-wide ${STATUS_STYLE[exerciseStatus]}`}>
          {t(`practice.status_${exerciseStatus}`)}
        </span>
        {combo.damage > 0 && <span className="text-t8-text-2"><span className="text-t8-text-2/50">DMG</span> <span className="font-mono text-t8-text">{combo.damage}</span></span>}
        {combo.hits > 0 && <span className="text-t8-text-2"><span className="text-t8-text-2/50">HITS</span> <span className="font-mono text-t8-text">{combo.hits}</span></span>}

        {combo.difficulty && (
          <>
            <span className="text-t8-text-2/20">|</span>
            <span className={`flex items-center gap-1 font-bold uppercase ${combo.difficulty === 'facil' ? 'text-t8-success' : combo.difficulty === 'media' ? 'text-t8-warning' : 'text-t8-error'}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {t(`filters.${combo.difficulty}`)}
            </span>
          </>
        )}

        {combo.tags.length > 0 && (
          <>
            <span className="text-t8-text-2/20">|</span>
            <div className="flex gap-1">
              {combo.tags.map(tag => (
                <span key={tag} className={`rounded border px-1.5 py-[1px] ${TAG_STYLES[tag] || 'border-white/10 bg-white/5 text-t8-text-2'}`}>
                  {tagLabel(tag, t)}
                </span>
              ))}
            </div>
          </>
        )}

        {combo.creator && (
          <>
            <span className="text-t8-text-2/20">|</span>
            <span className="max-w-[100px] truncate text-t8-text-2/70">{t('labels.by')} {combo.creator}</span>
          </>
        )}

        {/* Modo drill: posición en la lista + navegación ◀ ▶ (también F6/F7) */}
        {state.total > 1 && (
          <>
            <span className="text-t8-text-2/20">|</span>
            <span className="font-mono text-t8-text-2">{state.index + 1}/{state.total}</span>
            <button onClick={() => window.electronAPI.practiceNavigate(-1)} className="no-drag cursor-pointer rounded-t8 px-0.5 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" title={t('tips.prev_combo')}><Icon name="back" size={10} /></button>
            <button onClick={() => window.electronAPI.practiceNavigate(1)} className="no-drag cursor-pointer rounded-t8 px-0.5 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" title={t('tips.next_combo')}><Icon name="chevron-down" size={10} className="-rotate-90" /></button>
          </>
        )}

        <button onClick={async () => { await window.electronAPI.togglePracticePosition() }} className="no-drag ml-auto cursor-pointer rounded-t8 px-1 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" title={t('tips.position')}><Icon name="ruler" size={10} /></button>
        <button onClick={() => window.electronAPI.togglePracticeMini()} className="no-drag cursor-pointer rounded-t8 px-1 text-t8-text-2 transition-colors hover:bg-white/10 hover:text-t8-text" title={t('tips.mini')}><Icon name="minimize" size={10} /></button>
        <button onClick={() => requestClose()} className="no-drag cursor-pointer rounded-t8 px-1 text-t8-text-2 transition-colors hover:bg-t8-error/20 hover:text-t8-error" title={t('tips.close_escape')}><Icon name="close" size={10} /></button>
      </div>

      <div className="no-drag flex flex-1 items-stretch">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-2">
        <div
          ref={rowRef}
          className="flex min-w-0 flex-1 items-center overflow-x-auto"
          style={{ scrollbarWidth: 'none' }}
          onWheel={(e) => { if (rowRef.current) rowRef.current.scrollLeft += e.deltaY }}
        >
          <div className="flex w-max flex-nowrap items-center gap-0">
            {tokens.map((token, i) => <PracticeToken key={i} token={token} />)}
          </div>
        </div>

        {/* F5.3: progreso del combo y registro manual de aciertos/fallos. */}
        <div className="flex flex-shrink-0 items-center gap-1 border-l border-t8-border pl-1.5" title={t('practice.stats_hint')}>
          <div className="flex flex-col items-end leading-none">
            <span className="font-hud text-[8px] uppercase tracking-wider text-t8-text-2/60">{t('practice.title')}</span>
            <span className="font-mono text-[10px] text-t8-text">{t('practice.stats', { hits: totals.hits, attempts: totals.attempts, rate: accuracy })}</span>
            {characterTotals.attempts > 0 && (
              <span className="font-mono text-[8px] text-t8-text-2/70" title={t('practice.character_stats_hint')}>
                {t('practice.character_stats', { character: combo.character, hits: characterTotals.hits, attempts: characterTotals.attempts, rate: hitRate(characterTotals) })}
              </span>
            )}
          </div>
          <button type="button" onClick={() => setShowCharStats((v) => !v)} aria-pressed={showCharStats} title={t('practice.by_character_hint')} className="flex h-[22px] cursor-pointer items-center rounded-t8 border border-t8-border px-1.5 font-hud text-[9px] uppercase tracking-wide text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text">
            {t('practice.by_character')}
          </button>
          {session ? (
            <>
              <button type="button" onClick={() => registerAttempt(true)} title={t('practice.record_hit')} className="flex h-[22px] cursor-pointer items-center gap-0.5 rounded-t8 border border-t8-success/50 bg-t8-success/10 px-1.5 font-hud text-[9px] font-bold uppercase tracking-wide text-t8-success transition-colors hover:bg-t8-success/20">
                <Icon name="check" size={9} />{t('practice.hit')}
              </button>
              <button type="button" onClick={() => registerAttempt(false)} title={t('practice.record_miss')} className="flex h-[22px] cursor-pointer items-center gap-0.5 rounded-t8 border border-t8-error/50 bg-t8-error/10 px-1.5 font-hud text-[9px] font-bold uppercase tracking-wide text-t8-error transition-colors hover:bg-t8-error/20">
                <Icon name="close" size={9} />{t('practice.miss')}
              </button>
              <button type="button" onClick={cancelSession} title={t('practice.cancel_hint')} className="flex h-[22px] cursor-pointer items-center rounded-t8 border border-t8-border px-1.5 font-hud text-[9px] uppercase tracking-wide text-t8-text-2 transition-colors hover:border-t8-border-hi hover:text-t8-text">
                {t('practice.cancel')}
              </button>
            </>
          ) : (
            <button type="button" onClick={startSession} title={t('practice.start_hint')} className="flex h-[22px] cursor-pointer items-center rounded-t8 border border-t8-red/60 bg-t8-red/15 px-1.5 font-hud text-[9px] font-bold uppercase tracking-wide text-t8-red transition-colors hover:bg-t8-red/25">
              {t('practice.start')}
            </button>
          )}
        </div>
      </div>
      </div>

      {showCharStats && (
        <div className="no-drag flex flex-shrink-0 flex-col gap-0.5 border-t border-t8-border bg-t8-carbon/80 px-2 py-1 font-mono text-[9px] text-t8-text-2">
          {charStats.length === 0 ? (
            <span>{t('practice.by_character_empty')}</span>
          ) : charStats.map((row) => (
            <span key={row.character}>{t('practice.character_stats', { character: row.character, hits: row.hits, attempts: row.attempts, rate: row.rate })}</span>
          ))}
        </div>
      )}

      {showSummary && (
        <div onMouseDown={(e) => e.stopPropagation()} className="no-drag absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-t8-carbon/95 font-hud text-t8-text">
          <span className="text-xs font-bold uppercase tracking-wider text-t8-red">{t('practice.summary_title')}</span>
          <span className="font-mono text-[11px]">{t('practice.summary_stats', { hits: logRef.current.hits, attempts: logRef.current.attempts, rate: hitRate(logRef.current) })}</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowSummary(false)} className="cursor-pointer rounded-t8 border border-t8-border px-2 py-1 text-[10px] text-t8-text-2 hover:text-t8-text">{t('practice.summary_continue')}</button>
            <button type="button" onClick={() => requestClose()} className="cursor-pointer rounded-t8 border border-t8-red/60 bg-t8-red/15 px-2 py-1 text-[10px] text-t8-text">{t('practice.summary_close')}</button>
          </div>
        </div>
      )}
    </div>
  )
}