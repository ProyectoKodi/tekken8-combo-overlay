/**
 * F4.29 — Estado y controles de Voice Rooms (lógica pura).
 *
 * Máquina de estados explícita y reducers testeables sin WebRTC ni micrófono:
 * el cliente real (`voiceClient.ts`) aplica los mismos eventos.
 */

export type VoiceStatus =
  | 'idle'
  | 'requesting-mic'
  | 'creating-offer'
  | 'awaiting-answer'
  | 'joining'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'

export interface VoiceState {
  status: VoiceStatus
  /** Micrófono activo (si es false no se envía audio). */
  micEnabled: boolean
  /** Audio recibido silenciado. */
  deafened: boolean
  /** Volumen recibido global (0-200). */
  masterVolume: number
  /** Volumen por participante remoto (0-200). */
  peerVolume: number
  /** Última cadena de error visible (nunca contiene credenciales). */
  error: string | null
  room: string | null
  /** Identificador del participante remoto conectado, si lo hay. */
  peerName: string | null
}

export const initialVoiceState: VoiceState = {
  status: 'idle',
  micEnabled: false,
  deafened: false,
  masterVolume: 100,
  peerVolume: 100,
  error: null,
  room: null,
  peerName: null,
}

export type VoiceEvent =
  | { type: 'REQUEST_MIC' }
  | { type: 'MIC_GRANTED' }
  | { type: 'MIC_DENIED'; error: string }
  | { type: 'OFFER_CREATED'; room: string }
  | { type: 'JOINING'; room: string }
  | { type: 'ANSWER_APPLIED' }
  | { type: 'CONNECTED'; peerName: string }
  | { type: 'DISCONNECTED' }
  | { type: 'ERROR'; error: string }
  | { type: 'TOGGLE_MIC' }
  | { type: 'TOGGLE_DEAFEN' }
  | { type: 'SET_MASTER_VOLUME'; value: number }
  | { type: 'SET_PEER_VOLUME'; value: number }
  | { type: 'LEAVE' }

export const clampVolume = (value: number): number =>
  Number.isFinite(value) ? Math.min(200, Math.max(0, Math.round(value))) : 100

/** Volumen efectivo del audio remoto: 0 si está deafen. */
export function effectivePeerVolume(state: Pick<VoiceState, 'deafened' | 'masterVolume' | 'peerVolume'>): number {
  if (state.deafened) return 0
  return Math.round((clampVolume(state.masterVolume) * clampVolume(state.peerVolume)) / 100)
}

export type MicErrorKind = 'denied' | 'not_found' | 'busy' | 'other'

/**
 * Clasifica el `name` de un error de `getUserMedia` en categorías accionables.
 * No adivina si no hay evidencia: un error desconocido es `other`.
 */
export function micErrorKind(name: string | undefined): MicErrorKind {
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'not_found'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy'
    default:
      return 'other'
  }
}

export interface MicEnvironment {
  secureContext: boolean
  hasMediaDevices: boolean
  hasGetUserMedia: boolean
}

export type MicEnvironmentIssue = 'insecure' | 'no_media' | 'no_gum'

/**
 * Problemas del entorno que impedirían pedir el micrófono ANTES de intentarlo.
 * No incluye permisos del sistema (eso solo se sabe al llamar a getUserMedia).
 */
export function micEnvironmentIssues(env: MicEnvironment): MicEnvironmentIssue[] {
  const issues: MicEnvironmentIssue[] = []
  if (!env.secureContext) issues.push('insecure')
  if (!env.hasMediaDevices) issues.push('no_media')
  else if (!env.hasGetUserMedia) issues.push('no_gum')
  return issues
}

/**
 * F4.36: WebView2 guarda la última decisión por permiso y origen en el perfil.
 * Mientras haya un `deny` guardado, el evento nativo `PermissionRequested` no
 * se vuelve a emitir y el callback de Tauri nunca llega a ejecutarse.
 */
export function isMicPermissionBlocked(state: string): boolean {
  return state === 'denied'
}

/** ¿El micrófono está transmitiendo realmente? */
export function isTransmitting(state: Pick<VoiceState, 'status' | 'micEnabled'>): boolean {
  return state.status === 'connected' && state.micEnabled
}

export function reduceVoice(state: VoiceState, event: VoiceEvent): VoiceState {
  switch (event.type) {
    case 'REQUEST_MIC':
      return { ...state, status: 'requesting-mic', error: null }
    case 'MIC_GRANTED':
      return { ...state, status: state.status === 'requesting-mic' ? 'idle' : state.status, micEnabled: true }
    case 'MIC_DENIED':
      return { ...state, status: 'error', micEnabled: false, error: event.error }
    case 'OFFER_CREATED':
      return { ...state, status: 'awaiting-answer', room: event.room, error: null }
    case 'JOINING':
      return { ...state, status: 'joining', room: event.room, error: null }
    case 'ANSWER_APPLIED':
      return { ...state, status: 'connecting' }
    case 'CONNECTED':
      return { ...state, status: 'connected', peerName: event.peerName, error: null }
    case 'DISCONNECTED':
      return { ...state, status: 'disconnected', peerName: null }
    case 'ERROR':
      return { ...state, status: 'error', error: event.error }
    case 'TOGGLE_MIC':
      // El micrófono solo se activa dentro de una sesión; si el usuario está
      // sordo, activarlo también quita el deafen (como en apps de voz).
      return { ...state, micEnabled: !state.micEnabled, deafened: !state.micEnabled ? false : state.deafened }
    case 'TOGGLE_DEAFEN':
      return { ...state, deafened: !state.deafened }
    case 'SET_MASTER_VOLUME':
      return { ...state, masterVolume: clampVolume(event.value) }
    case 'SET_PEER_VOLUME':
      return { ...state, peerVolume: clampVolume(event.value) }
    case 'LEAVE':
      return { ...initialVoiceState, masterVolume: state.masterVolume, peerVolume: state.peerVolume }
    default:
      return state
  }
}

/** ¿La conexión sigue viva o se está (re)estableciendo? */
export function isActiveStatus(status: VoiceStatus): boolean {
  return status === 'connected' || status === 'connecting' || status === 'awaiting-answer' || status === 'joining'
}

/**
 * ¿Hay que mostrar el panel de sesión (con «Salir»)? Un error con sala abierta
 * también la muestra: si no, el usuario queda sin forma de salir de una sala
 * con el micrófono todavía capturado.
 */
export function isSessionVisible(state: Pick<VoiceState, 'status' | 'room'>): boolean {
  if (state.status === 'error') return state.room !== null
  return isActiveStatus(state.status) || state.status === 'disconnected'
}

// ---------------------------------------------------------------------------
// Preferencias locales de voz (clave propia y versionada)
// ---------------------------------------------------------------------------

export const VOICE_PREFS_KEY = 't8_voice_prefs_v1'
export const VOICE_PREFS_VERSION = 1

export interface VoicePrefs {
  version: number
  /** Ids de dispositivo (pueden quedar vacíos si el entorno no los expone). */
  inputDeviceId: string
  outputDeviceId: string
  masterVolume: number
  peerVolume: number
}

export const defaultVoicePrefs = (): VoicePrefs => ({
  version: VOICE_PREFS_VERSION,
  inputDeviceId: '',
  outputDeviceId: '',
  masterVolume: 100,
  peerVolume: 100,
})

/** Interpreta las preferencias guardadas de forma tolerante. */
export function parseVoicePrefs(raw: string | null): VoicePrefs {
  const fallback = defaultVoicePrefs()
  if (!raw) return fallback
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (typeof parsed !== 'object' || parsed === null) return fallback
  const data = parsed as Partial<VoicePrefs>
  if (data.version !== VOICE_PREFS_VERSION) return fallback
  return {
    version: VOICE_PREFS_VERSION,
    inputDeviceId: typeof data.inputDeviceId === 'string' ? data.inputDeviceId : '',
    outputDeviceId: typeof data.outputDeviceId === 'string' ? data.outputDeviceId : '',
    masterVolume: clampVolume(typeof data.masterVolume === 'number' ? data.masterVolume : 100),
    peerVolume: clampVolume(typeof data.peerVolume === 'number' ? data.peerVolume : 100),
  }
}
