import { memo, useMemo, useState } from 'react'
import type { Combo } from '../types/combo'
import { parseNotation, type NotationToken } from '../utils/notationParser'
import { BADGE_STYLES, DANGEROUS_TAGS, TAG_STYLES } from '../utils/badgeStyles'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { playDing } from '../utils/sound'
import { setSidebarCollapsed } from '../hud/hudLayout'
import { applySavedNote, saveComboNote } from '../notes/noteSave'
import Icon, { type IconName } from './ui/Icon'
import Tooltip from './ui/Tooltip'

interface Props { combo: Combo; index?: number; style?: React.CSSProperties }

const TagBadge = memo(function TagBadge({ tag }: { tag: string }) {
  const t = useOverlayStore((s) => s.t)
  if (/^stage:/i.test(tag)) return <span className="flex flex-shrink-0 items-center gap-1 rounded border border-t8-border/60 bg-t8-graphite/40 px-1.5 py-0.5 font-hud text-[9px] text-t8-text-2"><span className="h-1.5 w-1.5 rounded-full bg-t8-orange" aria-hidden="true" />{tag.replace(/^stage:\s*/i, '')}</span>
  const style = TAG_STYLES[tag] ?? 'border-t8-border/60 bg-t8-graphite/40 text-t8-text-2'
  return <span className={`flex flex-shrink-0 rounded border px-1.5 py-0.5 font-hud text-[9px] font-semibold ${style}`}>{t(`filters.tags.${tag}`) || tag}</span>
})

const RenderToken = memo(function RenderToken({ token }: { token: NotationToken }) {
  if (token.type === 'separator') return <img src="https://tekken8combo.kagewebsite.com/tpl/img/input/follow.svg" alt="►" className="mx-1 h-5 w-auto opacity-40" draggable={false} />
  if (token.type === 'image') return <img src={token.src} alt={token.alt} title={token.alt} draggable={false} className="h-6 w-auto select-none" style={{ imageRendering: 'crisp-edges' }} onError={(e) => { const parent = e.currentTarget.parentElement; if (parent) { const span = document.createElement('span'); span.textContent = token.alt; span.className = 'text-[10px] text-t8-text-2 font-mono'; parent.replaceChild(span, e.currentTarget) } }} />
  if (token.type === 'badge') return <span className={`rounded px-2 py-0.5 font-hud text-[10px] ${BADGE_STYLES[token.color]}`}>{token.value}</span>
  return <span className="font-hud text-[11px] text-t8-text-2/80">{token.value}</span>
})

/**
 * La notación visual solo se re-parsea si cambia el texto: con el memo y el
 * useMemo, desplazarse o cambiar filtros no re-analiza las decenas de
 * notaciones visibles en cada render.
 */
const NotationDisplay = memo(function NotationDisplay({ notation }: { notation: string }) {
  const t = useOverlayStore((s) => s.t)
  const tokens = useMemo(() => parseNotation(notation), [notation])
  if (!tokens.length) return <p className="font-mono text-xs italic text-t8-text-2">{t('labels.no_notation')}</p>
  return <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1">{tokens.map((token, i) => <RenderToken key={i} token={token} />)}</div>
})

/** Botón circular de acción de la tarjeta. */
function RoundButton({ onClick, title, active = false, danger = false, children }: {
  onClick: (e: React.MouseEvent) => void
  title: string
  active?: boolean
  danger?: boolean
  children: React.ReactNode
}) {
  const look = danger
    ? 'border-t8-error/30 bg-t8-error/10 text-t8-error hover:border-t8-error/60 hover:bg-t8-error/20'
    : active
      ? 'border-t8-red/60 bg-t8-red/20 text-t8-red'
      : 'border-t8-border bg-white/[0.03] text-t8-text-2 hover:border-t8-border-hi hover:bg-white/10 hover:text-t8-text'
  return (
    <Tooltip label={title}>
      <button onClick={onClick} aria-label={title} className={`flex h-6 w-6 flex-shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors duration-120 no-drag ${look}`}>
        {children}
      </button>
    </Tooltip>
  )
}

/** Punto de dificultad con color semántico (verde/ámbar/rojo) y tooltip. */
function DifficultyDot({ difficulty, className = 'h-2.5 w-2.5' }: { difficulty: string; className?: string }) {
  const t = useOverlayStore((s) => s.t)
  const color = difficulty === 'facil' ? 'bg-t8-success' : difficulty === 'media' ? 'bg-t8-orange' : 'bg-t8-red'
  return <span title={t(`filters.${difficulty}`)} className={`${className} flex-shrink-0 rounded-full border border-white/20 ${color}`} />
}

const ActionIcon = ({ name }: { name: IconName }) => <Icon name={name} size={13} />

/**
 * memo + suscripción por selectores: una tarjeta solo se re-renderiza si
 * cambia SU combo, su estado de favorito/aprendido o el modo torneo. Con el
 * store entero suscrito, cualquier cambio de la app repintaba todas.
 */
const ComboCard = memo(function ComboCard({ combo, index = 0, style }: Props) {
  const [justStarred, setJustStarred] = useState(false)
  const [isEditingNote, setIsEditingNote] = useState(false)
  const [noteText, setNoteText] = useState(combo.customNote || '')

  // Selectores finos: cada campo por separado, no el store entero
  const t = useOverlayStore((s) => s.t)
  const addRecentCombo = useOverlayStore((s) => s.addRecentCombo)
  const toggleFavorite = useOverlayStore((s) => s.toggleFavorite)
  const toggleLearned = useOverlayStore((s) => s.toggleLearned)
  const markReviewed = useOverlayStore((s) => s.markReviewed)
  const isTournamentMode = useOverlayStore((s) => s.isTournamentMode)
  const alwaysShowActions = useOverlayStore((s) => s.alwaysShowActions)
  const compactList = useOverlayStore((s) => s.compactList)
  const soundFeedback = useOverlayStore((s) => s.soundFeedback)
  const isFav = useOverlayStore((s) => s.favoriteIds.has(combo.id))
  const isLearn = useOverlayStore((s) => s.learnedIds.has(combo.id))
  const isDangerous = combo.tags.some((t) => DANGEROUS_TAGS.has(t))

  const openPractice = () => {
    // F4.32: seleccionar un combo (clic en la tarjeta) contrae la barra lateral
    // si está expandida, para liberar ancho. Solo ocurre en la selección real:
    // no al entrar en Combos ni al usar personajes, filtros o favoritos.
    const store = useOverlayStore.getState()
    if (!store.hudConfig.sidebarCollapsed) {
      store.setHudConfig(setSidebarCollapsed(store.hudConfig, true))
    }
    addRecentCombo(combo)
    window.electronAPI.openPractice(combo)
  }

  const copyNotation = (e: React.MouseEvent) => {
    e.stopPropagation()
    const dmg = combo.damage > 0 ? ` | ${combo.damage} DMG` : ''
    const hits = combo.hits > 0 ? ` | ${combo.hits} HITS` : ''
    const tags = combo.tags.length > 0 ? ` | [${combo.tags.join(', ')}]` : ''
    const creator = combo.creator ? ` | ${t('labels.by')}: ${combo.creator}` : ''
    navigator.clipboard.writeText(`[${combo.character}${dmg}${hits}${tags}${creator}]\n${combo.notation}`).then(() => pushToast(t('toasts.copied'), 'ok'))
  }

  // Copiar texto formateado para pegar en Discord
  const copyDiscordLink = (e: React.MouseEvent) => {
    e.stopPropagation()
    const text = `**${combo.character}** | ${combo.damage} DMG | ${combo.notation}\n> ${combo.creator ? `Autor: ${combo.creator} | ` : ''}Copia esto en Tekken 8 Overlay: ${combo.notation}`
    navigator.clipboard.writeText(text).then(() => pushToast(t('toasts.copied_discord'), 'ok'))
  }

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation()
    const wasFav = isFav
    toggleFavorite(combo.id)
    if (!wasFav) { setJustStarred(true); setTimeout(() => setJustStarred(false), 300) }
  }

  const handleToggleLearned = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!isLearn && soundFeedback) playDing()
    toggleLearned(combo.id)
  }

  const saveNote = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const result = await saveComboNote(
      (id, note) => window.electronAPI.saveCustomNote(id, note),
      combo.id,
      noteText,
    )
    if (result.ok) {
      setNoteText(applySavedNote(combo, result.note))
      setIsEditingNote(false)
      pushToast(t('toasts.note_saved'), 'ok')
    } else {
      // Error real: no se cierra el editor ni se simula éxito; permite reintentar.
      pushToast(t('toasts.note_save_failed'), 'error')
    }
  }

  // Modo compacto: una línea por combo (notación + daño + ★) para consultar
  // rápido. El clic sigue abriendo la práctica.
  if (compactList) {
    return (
      <div style={{ ...style, animationDelay: `${Math.min(index, 15) * 20}ms` }} onClick={openPractice} title={t('actions.practice')}
        className={`group mx-3 mb-1 flex cursor-pointer items-center gap-2 overflow-hidden rounded-t8 border px-2.5 py-1.5 transition-colors duration-120 animate-combo-enter ${isLearn ? 'border-t8-success/30 bg-t8-success/5' : 'border-t8-border bg-t8-graphite/45'} hover:border-t8-red/40 hover:bg-t8-graphite/70`}>
        <RoundButton onClick={handleToggleFavorite} title={t('tips.favorite')} active={isFav}>
          <span className={justStarred ? 'animate-star-pop' : ''}><Icon name={isFav ? 'star-filled' : 'star'} size={12} /></span>
        </RoundButton>
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-t8-text/80">{combo.notation}</span>
        {combo.isNew && <span className="flex-shrink-0 rounded bg-t8-success/10 px-1 py-0.5 font-hud text-[9px] font-bold text-t8-success">{t('labels.new')}</span>}
        {combo.difficulty && <DifficultyDot difficulty={combo.difficulty} className="h-2 w-2" />}
        {combo.damage > 0 && <span className="flex-shrink-0 font-hud text-[10px] font-bold text-t8-red">{combo.damage}<span className="font-normal text-t8-red/50"> DMG</span></span>}
        {isLearn && <Icon name="check" size={11} className="flex-shrink-0 text-t8-success" />}
      </div>
    )
  }

  return (
    <div style={{ ...style, animationDelay: `${Math.min(index, 15) * 20}ms` }} onClick={openPractice} title={t('actions.practice')}
      className={`group mx-3 mb-2 cursor-pointer overflow-hidden rounded-t8 border bg-t8-graphite/55 shadow-t8-card transition-colors duration-120 animate-combo-enter ${isLearn ? 'border-t8-success/40' : 'border-t8-border'} hover:border-t8-red/50 ${isDangerous ? 'shadow-[0_0_10px_rgba(213,43,36,0.10)]' : ''}`}>

      <div className="px-3 pb-2 pt-2">
        {/* Cabecera: personaje + estado · autor/versión a la derecha */}
        <div className="mb-1.5 flex min-w-0 items-center gap-2">
          <span className="flex flex-shrink-0 items-center gap-1.5 font-hud text-[12px] font-black uppercase tracking-wider text-t8-red">
            <span className="inline-block h-3 w-[3px] rounded-full bg-t8-red" />
            {combo.character}
          </span>
          {combo.isNew && <span className="inline-block flex-shrink-0 rounded bg-t8-success/10 px-1.5 py-0.5 font-hud text-[9px] font-bold text-t8-success">{t('labels.new')}</span>}
          {isLearn && <span className="inline-flex flex-shrink-0 items-center gap-1 rounded bg-t8-success/15 px-1.5 py-0.5 font-hud text-[9px] font-bold text-t8-success"><Icon name="check" size={10} /> {t('filters.learned')}</span>}
          {isDangerous && <span className="inline-block flex-shrink-0 rounded bg-t8-error/10 px-1.5 py-0.5 font-hud text-[9px] font-bold text-t8-error">{t('labels.situational')}</span>}
          <span className="ml-auto flex-shrink-0 truncate font-hud text-[9px] text-t8-text-2/70">
            {combo.version && <span className="font-mono">{combo.version}</span>}
            {combo.creator && ` ${t('labels.by')} ${combo.creator}`}
          </span>
        </div>

        {/* Notación visual */}
        <NotationDisplay notation={combo.notation} />

        {/* Notación textual en barra oscura con filo naranja de acento secundario */}
        <div className="mt-1.5 rounded-r border-l-[3px] border-t8-orange/70 bg-black/45 px-2 py-1">
          <p className="font-mono text-[11px] leading-snug text-t8-text-2 break-all">{combo.notation}</p>
        </div>

        {/* Chips de datos: daño, hits, dificultad y propiedades */}
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {combo.damage > 0 && (
            <span className="flex-shrink-0 rounded bg-t8-red/15 px-1.5 py-0.5 font-hud text-[10px] font-bold text-t8-red">
              {combo.damage} <span className="font-normal text-t8-red/60">{t('labels.damage')}</span>
            </span>
          )}
          {combo.hits > 0 && (
            <span className="flex-shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-hud text-[10px] text-t8-text-2">
              {combo.hits} <span className="text-t8-text-2/60">{t('labels.hits')}</span>
            </span>
          )}
          {combo.difficulty && <DifficultyDot difficulty={combo.difficulty} />}
          {combo.tags.map((tag) => <TagBadge key={tag} tag={tag} />)}
        </div>
      </div>

      {isEditingNote && (
        <div className="px-3 pb-2 no-drag" onClick={(e) => e.stopPropagation()}>
          <div className="flex gap-2">
            <input type="text" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={t('tips.note') + '...'} className="flex-1 rounded-t8 border border-t8-border-hi bg-t8-carbon px-2 py-1 text-xs text-t8-text outline-none focus:border-t8-red" autoFocus />
            <button onClick={saveNote} className="cursor-pointer rounded-t8 bg-t8-red/20 px-2 py-1 font-hud text-[10px] font-bold text-t8-red hover:bg-t8-red/30">{t('actions.save')}</button>
            <button onClick={(e) => { e.stopPropagation(); setIsEditingNote(false) }} className="cursor-pointer rounded-t8 px-2 py-1 text-t8-text-2 hover:text-t8-text"><Icon name="close" size={11} /></button>
          </div>
        </div>
      )}

      {combo.customNote && !isEditingNote && (
        <div className="px-3 pb-2">
          <p className="flex items-start gap-1 rounded-r border-l-2 border-t8-favorite/50 bg-t8-favorite/10 py-0.5 pl-2 text-[10px] text-t8-favorite/90">
            <Icon name="note" size={10} className="mt-px flex-shrink-0" />
            <span className="min-w-0 break-words">{combo.customNote}</span>
          </p>
        </div>
      )}

      {/* Barra de opciones: aparece al pasar el mouse (o siempre, según ajuste) */}
      {!isTournamentMode && (
        <div className={`flex items-center gap-1.5 border-t border-t8-border/60 bg-black/20 px-3 py-1.5 transition-opacity duration-150 ${alwaysShowActions ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`} onClick={(e) => e.stopPropagation()}>
          <RoundButton onClick={(e) => { e.stopPropagation(); openPractice() }} title={t('actions.practice')}><ActionIcon name="play" /></RoundButton>
          <RoundButton onClick={handleToggleFavorite} title={t('tips.favorite')} active={isFav}>
            <span className={justStarred ? 'animate-star-pop' : ''}><Icon name={isFav ? 'star-filled' : 'star'} size={13} /></span>
          </RoundButton>
          <RoundButton onClick={handleToggleLearned} title={t('tips.learned')} active={isLearn}><ActionIcon name="check" /></RoundButton>
          {isLearn && <RoundButton onClick={(e) => { e.stopPropagation(); markReviewed(combo.id) }} title={t('review.mark')}><span className="text-[11px]">↻</span></RoundButton>}
          <RoundButton onClick={copyNotation} title={t('actions.copy')}><ActionIcon name="copy" /></RoundButton>
          <RoundButton onClick={(e) => { e.stopPropagation(); setIsEditingNote(true) }} title={t('tips.note')}><ActionIcon name="note" /></RoundButton>
          <RoundButton onClick={copyDiscordLink} title={t('tips.discord')}><ActionIcon name="chat" /></RoundButton>
          {combo.source && (
            <RoundButton
              onClick={(e) => { e.stopPropagation(); window.electronAPI.openVideo(combo.source!) }}
              title={t('tips.video')}
            >
              <ActionIcon name="video" />
            </RoundButton>
          )}
        </div>
      )}

      {/* Línea de acento inferior discreta: se intensifica en hover */}
      <div className="h-[2px] bg-t8-red/30 transition-colors duration-150 group-hover:bg-t8-red/70" />
    </div>
  )
})

export default ComboCard
