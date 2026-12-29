import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { pushToast } from '../store/toastStore'
import { bannerPortrait } from '../utils/bannerAssets'
import { playerDisplayName } from '../utils/bannerLookup'
import { createRoomCode, normalizeRoomName } from '../voice/signaling'
import { VoiceClient, type LinkState } from '../voice/voiceClient'
import {
  EMPTY_MIC_METER,
  MIC_METER_ACTIVITY_THRESHOLD,
  MicInputMeter,
  type MicMeterSnapshot,
  type MicMeterStatus,
} from '../voice/micMeter'
import {
  VOICE_PREFS_KEY,
  effectivePeerVolume,
  initialVoiceState,
  isSessionVisible,
  isTransmitting,
  micEnvironmentIssues,
  isMicPermissionBlocked,
  micErrorKind,
  parseVoicePrefs,
  reduceVoice,
  type VoiceState,
} from '../voice/voiceState'
import Icon from './ui/Icon'
import Button from './ui/Button'
import Badge from './ui/Badge'
import ModuleHeader from './ui/ModuleHeader'

/** Umbral de nivel para el indicador de "hablando" (compartido con el medidor). */
const SPEAKING_LEVEL = MIC_METER_ACTIVITY_THRESHOLD

const METER_TONE: Record<MicMeterStatus, { text: string; bar: string; dot: string }> = {
  stopped: { text: 'text-t8-text-2/60', bar: 'bg-t8-text-2/30', dot: 'bg-t8-text-2/40' },
  waiting: { text: 'text-t8-text-2', bar: 'bg-t8-red/70', dot: 'bg-t8-red' },
  detecting: { text: 'text-t8-success', bar: 'bg-t8-success', dot: 'bg-t8-success' },
  ended: { text: 'text-t8-warning', bar: 'bg-t8-warning/70', dot: 'bg-t8-warning' },
  error: { text: 'text-t8-error', bar: 'bg-t8-error', dot: 'bg-t8-error' },
}

const STATUS_TONE: Record<VoiceState['status'], 'default' | 'accent' | 'success' | 'warning' | 'error' | 'info'> = {
  idle: 'default',
  'requesting-mic': 'info',
  'creating-offer': 'info',
  'awaiting-answer': 'warning',
  joining: 'info',
  connecting: 'info',
  connected: 'success',
  disconnected: 'warning',
  error: 'error',
}

/** F4.38: la instancia del medidor es un store externo; el nivel no re-renderiza Voice Rooms. */
function useMicMeterSnapshot(meter: MicInputMeter | null): MicMeterSnapshot {
  const subscribe = useCallback(
    (onStoreChange: () => void) => (meter ? meter.subscribe(onStoreChange) : () => {}),
    [meter],
  )
  const getSnapshot = useCallback(() => (meter ? meter.getSnapshot() : EMPTY_MIC_METER), [meter])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * F4.38: panel del medidor aislado. Todas las filas tienen altura fija y el
 * aviso se muestra siempre en una línea reservada: el cambio waiting ↔ detecting
 * solo actualiza el texto/colores internos y la barra (transform: scaleX).
 */
const MicMeterPanel = memo(function MicMeterPanel({
  meter,
  t,
}: {
  meter: MicInputMeter | null
  t: (path: string) => string
}) {
  const snapshot = useMicMeterSnapshot(meter)
  const tone = METER_TONE[snapshot.status]
  const level = Math.min(1, Math.max(0, Number.isFinite(snapshot.level) ? snapshot.level : 0))
  const statusLabel = t(`voice.meter_${snapshot.status}`)
  const message =
    snapshot.status === 'waiting'
      ? t('voice.meter_no_signal')
      : snapshot.status === 'error'
        ? t('voice.meter_analysis_error')
        : ''
  const trackLabel = snapshot.trackState === 'live' ? 'live' : snapshot.trackState === 'ended' ? 'ended' : '—'
  const deviceText = `${t('voice.meter_device')}: ${snapshot.deviceLabel || t('voice.meter_device_unknown')}`
  const trackText = `${t('voice.meter_track')}: ${trackLabel}`

  return (
    <div
      className="shrink-0 rounded-t8 border border-t8-border bg-t8-graphite/60 px-2 py-1.5"
      aria-label={t('voice.meter_title')}
    >
      <div className="flex h-3 items-center gap-1.5">
        <span className={`inline-block h-2 w-2 flex-shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
        <span className="flex-shrink-0 font-hud text-[9px] uppercase leading-3 tracking-widest text-t8-text-2/60">
          {t('voice.meter_title')}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-right font-hud text-[9px] font-semibold uppercase leading-3 tracking-wide ${tone.text}`}
          title={statusLabel}
        >
          {statusLabel}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 w-full overflow-hidden rounded-full border border-t8-border bg-t8-carbon"
        role="meter"
        aria-label={t('voice.meter_level')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(level * 100)}
      >
        <div
          className={`h-full w-full rounded-full transition-transform duration-75 ease-out ${tone.bar}`}
          style={{ transform: `scaleX(${level})`, transformOrigin: 'left center' }}
        />
      </div>
      <div className="mt-1 flex h-3 items-center justify-between gap-2 font-mono text-[9px] leading-3 text-t8-text-2/70">
        <span className="min-w-0 flex-1 truncate" title={deviceText}>
          {deviceText}
        </span>
        <span className="w-20 flex-shrink-0 whitespace-nowrap text-right" title={trackText}>
          {trackText}
        </span>
      </div>
      <p
        className={`mt-1 h-3 truncate font-hud text-[9px] leading-3 ${
          snapshot.status === 'error' ? 'text-t8-warning' : 'text-t8-text-2/70'
        }`}
        title={message || undefined}
      >
        {message || '\u00A0'}
      </p>
    </div>
  )
})

/**
 * F4.38: tarjeta del participante local suscrita al medidor. El badge de
 * «hablando» ocupa espacio siempre (invisible) para no mover ni truncar el nombre.
 */
const LocalParticipantCard = memo(function LocalParticipantCard({
  meter,
  playerName,
  avatar,
  micEnabled,
  transmitting,
  t,
}: {
  meter: MicInputMeter | null
  playerName: string
  avatar?: string | null
  micEnabled: boolean
  transmitting: boolean
  t: (path: string) => string
}) {
  const snapshot = useMicMeterSnapshot(meter)
  const speaking = snapshot.level > SPEAKING_LEVEL && transmitting

  return (
    <div
      className={`rounded-t8 border p-2 ${
        speaking ? 'border-t8-success/70 bg-t8-success/5' : 'border-t8-border bg-t8-graphite/60'
      }`}
    >
      <div className="flex items-center gap-2">
        {avatar ? (
          <img src={avatar} alt="" className="h-8 w-8 rounded-full border border-t8-border-hi object-cover object-top" />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-t8-border text-t8-text-2">
            <Icon name="eye" size={12} />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate font-hud text-[11px] font-bold text-t8-text">{playerName}</p>
          <p className="flex items-center gap-1 font-hud text-[9px] text-t8-text-2/60">
            <Icon name="chat" size={8} /> {t('voice.you')}
            {!micEnabled && <Icon name="close" size={8} className="text-t8-error" />}
          </p>
        </div>
        <span
          className={`ml-auto flex-shrink-0 font-hud text-[8px] uppercase text-t8-success ${
            speaking ? '' : 'invisible'
          }`}
          aria-hidden={!speaking}
        >
          {t('voice.speaking')}
        </span>
      </div>
    </div>
  )
})

/**
 * F4.29 — Voice Rooms.
 *
 * Salas de voz con WebRTC y señalización manual (sin servidor): el anfitrión
 * comparte una invitación y recibe la respuesta. STUN público; sin TURN, por
 * lo que algunas redes no podrán conectar (se informa, no se simula).
 *
 * El micrófono solo se pide al crear/entrar en una sala. No se graba audio.
 */
export default function VoiceRooms() {
  const t = useOverlayStore((s) => s.t)
  const rankData = useOverlayStore((s) => s.rankData)
  const customPortraitUrl = useOverlayStore((s) => s.customPortraitUrl)

  const [state, setState] = useState<VoiceState>(initialVoiceState)
  const [roomInput, setRoomInput] = useState('')
  const [invitation, setInvitation] = useState('')
  const [answerInput, setAnswerInput] = useState('')
  const [answerOut, setAnswerOut] = useState('')
  const [remoteLevel, setRemoteLevel] = useState(0)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [prefs, setPrefs] = useState(() => {
    try { return parseVoicePrefs(localStorage.getItem(VOICE_PREFS_KEY)) } catch { return parseVoicePrefs(null) }
  })
  const clientRef = useRef<VoiceClient | null>(null)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  // F4.34: diagnóstico del micrófono. Muestra el entorno y el error ORIGINAL
  // de getUserMedia (sin sustituirlo por el mensaje amigable) y permite una
  // prueba manual que nunca graba audio y libera las pistas al terminar.
  const [lastError, setLastError] = useState<{ name: string; message: string; constraint?: string } | null>(null)
  const [probe, setProbe] = useState<'idle' | 'running' | 'ok' | 'error'>('idle')
  const probeRef = useRef<MediaStream | null>(null)
  // F4.37: capturas activas y medidor de entrada (un solo analizador).
  const [probeStream, setProbeStream] = useState<MediaStream | null>(null)
  const [clientStream, setClientStream] = useState<MediaStream | null>(null)
  // F4.38: se guarda la instancia (cambia solo al iniciar/detener captura), no el nivel.
  const [meter, setMeter] = useState<MicInputMeter | null>(null)
  const env = useMemo(
    () => ({
      secureContext: window.isSecureContext,
      hasMediaDevices: !!navigator.mediaDevices,
      hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    }),
    [],
  )
  const envIssues = micEnvironmentIssues(env)

  const captureError = (error: unknown) => {
    const err = error as Error & { constraint?: string }
    setLastError({ name: err?.name ?? 'Error', message: err?.message ?? String(error), constraint: err?.constraint })
    // F4.35: se conserva el error ORIGINAL en el registro temporal compartido.
    diag(
      'gum-error',
      `${err?.name ?? 'Error'} · ${err?.message ?? String(error)}${err?.constraint ? ` · ${err.constraint}` : ''}`,
    )
  }

  /** Registra un evento del diagnóstico en el archivo temporal (vía Rust). */
  const diag = (event: string, detail: string) => {
    try {
      window.electronAPI.micDiagnostic?.(event, detail)
    } catch {
      // El diagnóstico nunca debe romper la interfaz.
    }
  }

  // Al cerrar Voice Rooms se liberan la prueba y la sesión de voz.
  useEffect(() => () => {
    // 1. Detener y limpiar captura de probe (si existe)
    const probe = probeRef.current
    probe?.getTracks().forEach((track) => track.stop())
    probeRef.current = null
    setProbeStream(null)
    setProbe('idle')

    // 2. Limpiar cliente de voz (aún si leave() lanza)
    try { clientRef.current?.leave() } catch { }
    // Limpiar referencias aún si leave() falló
    clientRef.current = null
    // Limpiar estado de conexión
    setRemoteLevel(0)
  }, [])

  // El medidor solo existe mientras haya una captura local activa. La captura
  // de sala tiene prioridad sobre la prueba manual; nunca se pide otro GUM.
  // F4.38: el nivel se publica por suscripción a los componentes del medidor.
  const meterStream = clientStream ?? probeStream
  useEffect(() => {
    if (!meterStream) {
      setMeter(null)
      return
    }
    const inputMeter = new MicInputMeter()
    inputMeter.attach(meterStream)
    setMeter(inputMeter)
    return () => inputMeter.dispose()
  }, [meterStream])

  /** F4.36: lee el estado de permiso de micrófono que aplica WebView2 al origen. */
  const queryMicPermission = async (): Promise<string> => {
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName })
      return status.state
    } catch {
      return 'unknown'
    }
  }

  /**
   * F4.36: si el perfil tiene guardada una denegación para micrófono en el
   * origen propio, la reinicia a DEFAULT antes de pedir la captura. No concede
   * permisos: la petición vuelve a pasar por el callback de Tauri.
   */
  const ensureMicPermission = async () => {
    const before = await queryMicPermission()
    diag('perm-state', `antes=${before}`)
    if (isMicPermissionBlocked(before)) {
      // Permiso denegado guardado: intentar restablecerlo al origen
      try {
        await window.electronAPI.micPermissionReset?.(location.origin)
      } catch (error) {
        console.error('[voice] no se pudo reiniciar el permiso guardado:', error)
      }
      // Volver a consultar: si sigue bloqueado, el usuario debe habilitarlo manualmente
      const after = await queryMicPermission()
      diag('perm-state', `despues-bloqueado=${after}`)
      // Si tras el reset persiste el bloqueo, informar y permitir que el flujo continúe
      // (el usuario verá el diálogo nativo de nuevo al intentar hablar)
      return
    }
    // Si no estaba bloqueado, o tras el restablecimiento ya no lo está, proceder
    diag('perm-reset-ok', `restablecido=${!isMicPermissionBlocked(await queryMicPermission())}`)
  }

  const runProbe = async () => {
    if (probeRef.current) return
    setProbe('running')
    setLastError(null)
    diag('button', 'probar microfono')
    await ensureMicPermission()
    diag('gum-start', 'audio:true')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      probeRef.current = stream
      setProbeStream(stream)
      setProbe('ok')
      diag('gum-ok', `pistas=${stream.getAudioTracks().length}`)
      const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      setDevices(all)
    } catch (error) {
      probeRef.current = null
      setProbeStream(null)
      captureError(error)
      setProbe('error')
    }
  }

  const stopProbe = () => {
    const tracks = probeRef.current?.getTracks() ?? []
    tracks.forEach((track) => track.stop())
    probeRef.current = null
    setProbeStream(null)
    setProbe('idle')
    diag('tracks-stopped', `pistas=${tracks.length}`)
  }

  const apply = useCallback((event: Parameters<typeof reduceVoice>[1]) => setState((prev) => reduceVoice(prev, event)), [])

  const savePrefs = useCallback((patch: Partial<typeof prefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      try { localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(next)) } catch (error) { console.error('[voice] no se pudieron guardar las preferencias:', error) }
      return next
    })
  }, [])

  const playerName = playerDisplayName((rankData as { playerName?: string } | null)?.playerName, t('labels.player_default'))
  const ownAvatar = customPortraitUrl || bannerPortrait((rankData as { mainChar?: string } | null)?.mainChar ?? '')

  const getClient = (): VoiceClient => {
    if (!clientRef.current) {
      clientRef.current = new VoiceClient({
        onLinkState: (link: LinkState) => {
          if (link === 'connected') apply({ type: 'CONNECTED', peerName: '' })
          else if (link === 'failed') apply({ type: 'ERROR', error: t('voice.connection_failed') })
          else if (link === 'disconnected') apply({ type: 'DISCONNECTED' })
          else apply({ type: 'ANSWER_APPLIED' })
        },
        onPeerName: (name) => setState((prev) => ({ ...prev, peerName: name || prev.peerName })),
        onLocalStream: setClientStream,
        onRemoteLevel: setRemoteLevel,
        onError: (message) => apply({ type: 'ERROR', error: message }),
      })
    }
    return clientRef.current
  }

  // Volumen efectivo aplicado al audio remoto (0 si deafen).
  useEffect(() => {
    clientRef.current?.setOutputVolume(effectivePeerVolume(state))
  }, [state])

  const requestMic = async (): Promise<boolean> => {
    apply({ type: 'REQUEST_MIC' })
    const messageFor = (kind: ReturnType<typeof micErrorKind>) =>
      t(kind === 'denied' ? 'voice.mic_denied' : kind === 'not_found' ? 'voice.mic_not_found' : kind === 'busy' ? 'voice.mic_busy' : 'voice.mic_error')
    try {
      if (probeRef.current) stopProbe()
      await ensureMicPermission()
      diag('gum-start', `requestMicrophone device=${prefs.inputDeviceId ? 'guardado' : 'predeterminado'}`)
      await getClient().requestMicrophone(prefs.inputDeviceId || undefined)
      apply({ type: 'MIC_GRANTED' })
      diag('gum-ok', 'requestMicrophone')
      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all)
      return true
    } catch (error) {
      let kind = micErrorKind((error as Error)?.name)
      captureError(error)
      // Si el dispositivo guardado ya no existe, se reintenta UNA vez con el
      // predeterminado y se limpia la preferencia (nunca si el permiso se denegó).
      if (prefs.inputDeviceId && kind !== 'denied') {
        try {
          await getClient().requestMicrophone(undefined)
          savePrefs({ inputDeviceId: '' })
          apply({ type: 'MIC_GRANTED' })
          return true
        } catch (retryError) {
          kind = micErrorKind((retryError as Error)?.name)
          captureError(retryError)
        }
      }
      apply({ type: 'MIC_DENIED', error: messageFor(kind) })
      return false
    }
  }

  /** Libera el cliente anterior (conexión, micrófono y medidor) antes de una sesión nueva. */
  const releaseClient = () => {
    try { clientRef.current?.leave() } catch { }
    clientRef.current = null
    setClientStream(null)
  }

  const startHost = async () => {
    // Limpiar estado anterior de probe/stream si existe
    if (probeRef.current) {
      stopProbe()
    }
    // Una sesión fallida deja su cliente vivo: se libera antes de empezar otra.
    releaseClient()
    const room = normalizeRoomName(roomInput) || `Sala ${createRoomCode()}`
    if (!(await requestMic())) return
    try {
      apply({ type: 'JOINING', room })
      const offer = await getClient().createOffer(room, playerName, playerName)
      setInvitation(offer)
      apply({ type: 'OFFER_CREATED', room })
    } catch (error) {
      apply({ type: 'ERROR', error: String((error as Error)?.message ?? error) })
    }
  }

  const joinRoom = async () => {
    const invitationText = invitation.trim()
    if (!invitationText) { pushToast(t('voice.paste_invitation'), 'warn', 4000); return }
    releaseClient()
    const room = getClient().roomOf(invitationText, 'offer')
    if (!room) { apply({ type: 'ERROR', error: t('voice.invalid_invitation') }); return }
    if (!(await requestMic())) return
    try {
      apply({ type: 'JOINING', room })
      const answer = await getClient().acceptOffer(invitationText, playerName, playerName)
      setAnswerOut(answer)
    } catch (error) {
      apply({ type: 'ERROR', error: String((error as Error)?.message ?? error) })
    }
  }

  const connectHost = async () => {
    try {
      await getClient().applyAnswer(answerInput.trim())
      apply({ type: 'ANSWER_APPLIED' })
    } catch (error) {
      apply({ type: 'ERROR', error: String((error as Error)?.message ?? error) })
    }
  }

  const leave = () => {
    clientRef.current?.leave()
    clientRef.current = null
    setClientStream(null)
    apply({ type: 'LEAVE' })
    setInvitation(''); setAnswerInput(''); setAnswerOut('')
    setRemoteLevel(0)
  }

  const toggleMic = () => {
    apply({ type: 'TOGGLE_MIC' })
    clientRef.current?.setMicEnabled(!state.micEnabled)
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      pushToast(t('voice.copied'), 'ok', 2500)
    } catch {
      pushToast(t('voice.copy_failed'), 'warn', 3000)
    }
  }

  const active = isSessionVisible(state)
  const inputs = devices.filter((device) => device.kind === 'audioinput')
  const outputs = devices.filter((device) => device.kind === 'audiooutput')

  const field = 'w-full rounded-t8 border border-t8-border bg-t8-carbon px-2 py-1 font-hud text-[11px] text-t8-text outline-none transition-colors focus:border-t8-red placeholder:text-t8-text-2/30'

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2">
      <ModuleHeader
        title={t('voice.title')}
        icon="mic"
        meta={
          <>
            <Badge tone={STATUS_TONE[state.status]}>{t(`voice.status_${state.status}`)}</Badge>
            {state.room && <span className="truncate font-mono text-[9px] text-t8-text-2/60">{state.room}</span>}
            {active && (
              <Button size="xs" variant="danger" onClick={leave}>
                <Icon name="close" size={9} /> {t('voice.leave')}
              </Button>
            )}
          </>
        }
      />

      {state.error && (
        <p role="alert" className="rounded-t8 border border-t8-error/40 bg-t8-error/10 px-2 py-1 font-hud text-[10px] text-t8-error">{state.error}</p>
      )}

      {/* F4.37/F4.38: medidor de entrada del micrófono (captura local ya activa). */}
      <MicMeterPanel meter={meter} t={t} />

      {!active ? (
        <div className="flex flex-col gap-2">
          {/* Crear sala */}
          <div className="rounded-t8 border border-t8-border bg-t8-graphite/60 p-2">
            <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('voice.create')}</p>
            <div className="flex gap-1.5">
              <input value={roomInput} onChange={(e) => setRoomInput(e.target.value)} placeholder={t('voice.room_name')} maxLength={40} className={field} />
              <Button size="sm" variant="primary" onClick={startHost} disabled={state.status === 'requesting-mic'}>
                <Icon name="chat" size={10} /> {t('voice.create_button')}
              </Button>
            </div>
          </div>

          {/* Unirse */}
          <div className="rounded-t8 border border-t8-border bg-t8-graphite/60 p-2">
            <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('voice.join')}</p>
            <textarea value={invitation} onChange={(e) => setInvitation(e.target.value)} rows={3} placeholder={t('voice.invitation_placeholder')} className={`${field} resize-none font-mono text-[9px]`} />
            <div className="mt-1 flex justify-end">
              <Button size="sm" onClick={joinRoom} disabled={state.status === 'requesting-mic'}>
                <Icon name="play" size={10} /> {t('voice.join_button')}
              </Button>
            </div>
          </div>

          <p className="px-1 font-hud text-[9px] leading-snug text-t8-text-2/50">{t('voice.notice')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {/* Indicador de conexión */}
          <div className="flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-carbon/60 px-2 py-1">
            <span className={`h-2 w-2 rounded-full ${state.status === 'connected' ? 'bg-t8-success' : state.status === 'disconnected' ? 'bg-t8-warning' : 'animate-pulse bg-t8-info'}`} />
            <span className="font-hud text-[10px] text-t8-text-2">{t(`voice.status_${state.status}`)}</span>
            <span className="ml-auto font-mono text-[8px] text-t8-text-2/40">STUN · {t('voice.no_turn')}</span>
          </div>

          {/* Participantes */}
          <div className="grid grid-cols-2 gap-1.5">
            <LocalParticipantCard
              meter={meter}
              playerName={playerName}
              avatar={ownAvatar}
              micEnabled={state.micEnabled}
              transmitting={isTransmitting(state)}
              t={t}
            />

            <div className={`rounded-t8 border p-2 ${remoteLevel > SPEAKING_LEVEL && !state.deafened ? 'border-t8-success/70 bg-t8-success/5' : 'border-t8-border bg-t8-graphite/60'}`}>
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-t8-border text-t8-text-2"><Icon name="target" size={12} /></span>
                <div className="min-w-0">
                  <p className="truncate font-hud text-[11px] font-bold text-t8-text">{state.peerName || t('voice.waiting_peer')}</p>
                  <p className="font-hud text-[9px] text-t8-text-2/60">{state.status === 'connected' ? t('voice.peer_connected') : t('voice.peer_pending')}</p>
                </div>
                <span
                  className={`ml-auto flex-shrink-0 font-hud text-[8px] uppercase text-t8-success ${
                    remoteLevel > SPEAKING_LEVEL && !state.deafened ? '' : 'invisible'
                  }`}
                  aria-hidden={!(remoteLevel > SPEAKING_LEVEL && !state.deafened)}
                >
                  {t('voice.speaking')}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <Icon name="chat" size={9} className="text-t8-text-2/60" />
                <input
                  type="range" min={0} max={200} step={5}
                  value={state.peerVolume}
                  onChange={(e) => { apply({ type: 'SET_PEER_VOLUME', value: Number(e.target.value) }); savePrefs({ peerVolume: Number(e.target.value) }) }}
                  className="flex-1 accent-overlay-accent"
                  aria-label={t('voice.peer_volume')}
                />
                <span className="w-8 text-right font-mono text-[9px] text-t8-text-2">{state.peerVolume}%</span>
              </div>
            </div>
          </div>

          {/* Controles */}
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant={state.micEnabled ? 'primary' : 'secondary'} onClick={toggleMic} aria-pressed={state.micEnabled}>
              <Icon name={state.micEnabled ? 'chat' : 'close'} size={9} /> {t('voice.mic')}
            </Button>
            <Button size="xs" variant={state.deafened ? 'danger' : 'secondary'} onClick={() => apply({ type: 'TOGGLE_DEAFEN' })} aria-pressed={state.deafened}>
              <Icon name={state.deafened ? 'close' : 'eye'} size={9} /> {t('voice.deafen')}
            </Button>
            <span className="mx-1 h-3 w-px bg-t8-border" />
            <Icon name="chat" size={9} className="text-t8-text-2/60" />
            <input
              type="range" min={0} max={200} step={5}
              value={state.masterVolume}
              onChange={(e) => { apply({ type: 'SET_MASTER_VOLUME', value: Number(e.target.value) }); savePrefs({ masterVolume: Number(e.target.value) }) }}
              className="w-24 accent-overlay-accent"
              aria-label={t('voice.master_volume')}
            />
            <span className="font-mono text-[9px] text-t8-text-2">{state.masterVolume}%</span>
          </div>

          {/* Dispositivos */}
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/60 px-1.5 py-1">
              <Icon name="chat" size={9} className="flex-shrink-0 text-t8-text-2/60" />
              <select
                value={prefs.inputDeviceId}
                onChange={(e) => { savePrefs({ inputDeviceId: e.target.value }); clientRef.current?.setInputDevice(e.target.value).catch((error) => apply({ type: 'ERROR', error: String(error) })) }}
                aria-label={t('voice.input_device')}
                className="min-w-0 flex-1 cursor-pointer bg-transparent font-hud text-[9px] text-t8-text-2 outline-none"
              >
                <option value="" className="bg-t8-graphite">{t('voice.default_device')}</option>
                {inputs.map((device, i) => <option key={device.deviceId} value={device.deviceId} className="bg-t8-graphite">{device.label || `${t('voice.input_device')} ${i + 1}`}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5 rounded-t8 border border-t8-border bg-t8-carbon/60 px-1.5 py-1">
              <Icon name="video" size={9} className="flex-shrink-0 text-t8-text-2/60" />
              <select
                value={prefs.outputDeviceId}
                onChange={(e) => { savePrefs({ outputDeviceId: e.target.value }); clientRef.current?.setOutputDevice(e.target.value).catch(() => pushToast(t('voice.output_unsupported'), 'warn', 3000)) }}
                aria-label={t('voice.output_device')}
                className="min-w-0 flex-1 cursor-pointer bg-transparent font-hud text-[9px] text-t8-text-2 outline-none"
              >
                <option value="" className="bg-t8-graphite">{t('voice.default_device')}</option>
                {outputs.map((device, i) => <option key={device.deviceId} value={device.deviceId} className="bg-t8-graphite">{device.label || `${t('voice.output_device')} ${i + 1}`}</option>)}
              </select>
            </label>
          </div>

          {/* Invitación / respuesta */}
          {invitation && (
            <div className="rounded-t8 border border-t8-border bg-t8-graphite/60 p-2">
              <p className="mb-1 flex items-center justify-between font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                {t('voice.invitation')}
                <Button size="xs" onClick={() => copy(invitation)}><Icon name="copy" size={8} /> {t('voice.copy')}</Button>
              </p>
              <textarea readOnly value={invitation} rows={3} className={`${field} resize-none font-mono text-[8px] text-t8-text-2`} />
              <p className="mt-1 mb-0.5 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('voice.paste_answer')}</p>
              <textarea value={answerInput} onChange={(e) => setAnswerInput(e.target.value)} rows={2} placeholder={t('voice.answer_placeholder')} className={`${field} resize-none font-mono text-[8px]`} />
              <div className="mt-1 flex justify-end">
                <Button size="xs" variant="primary" onClick={connectHost}><Icon name="check" size={9} /> {t('voice.connect')}</Button>
              </div>
            </div>
          )}

          {answerOut && (
            <div className="rounded-t8 border border-t8-border bg-t8-graphite/60 p-2">
              <p className="mb-1 flex items-center justify-between font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">
                {t('voice.answer_to_host')}
                <Button size="xs" onClick={() => copy(answerOut)}><Icon name="copy" size={8} /> {t('voice.copy')}</Button>
              </p>
              <textarea readOnly value={answerOut} rows={3} className={`${field} resize-none font-mono text-[8px] text-t8-text-2`} />
              <p className="mt-1 font-hud text-[9px] text-t8-text-2/50">{t('voice.answer_hint')}</p>
            </div>
          )}
        </div>
      )}

      {/* F4.34: diagnóstico del micrófono. Prueba manual, sin grabar audio. */}
      <div className="rounded-t8 border border-t8-border bg-t8-graphite/40 px-2 py-1.5">
        <p className="mb-1 font-hud text-[9px] uppercase tracking-widest text-t8-text-2/60">{t('voice.diag_title')}</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[9px] text-t8-text-2">
          <span>
            {t('voice.diag_secure')}: <span className={env.secureContext ? 'text-t8-success' : 'text-t8-error'}>{env.secureContext ? t('voice.diag_yes') : t('voice.diag_no')}</span>
          </span>
          <span>
            {t('voice.diag_api')}: <span className={env.hasMediaDevices && env.hasGetUserMedia ? 'text-t8-success' : 'text-t8-error'}>{env.hasMediaDevices && env.hasGetUserMedia ? t('voice.diag_yes') : t('voice.diag_no')}</span>
          </span>
          <span className="col-span-2 truncate">{t('voice.diag_origin')}: {location.origin}</span>
          <span className="col-span-2">
            {t('voice.diag_capture')}: <span className={probe === 'ok' ? 'text-t8-success' : probe === 'error' ? 'text-t8-error' : ''}>{t(`voice.diag_probe_${probe}`)}</span>
          </span>
          {lastError && (
            <span className="col-span-2 break-all text-t8-warning">
              {t('voice.diag_error')}: {lastError.name} · {lastError.message}{lastError.constraint ? ` · ${lastError.constraint}` : ''}
            </span>
          )}
        </div>
        <div className="mt-1 flex gap-1">
          <Button size="xs" onClick={runProbe} disabled={probe === 'running' || probe === 'ok' || envIssues.length > 0}>
            <Icon name="mic" size={9} /> {t('voice.diag_test')}
          </Button>
          <Button size="xs" variant="danger" onClick={stopProbe} disabled={probe !== 'ok'}>
            <Icon name="close" size={9} /> {t('voice.diag_stop')}
          </Button>
        </div>
      </div>
    </div>
  )
}
