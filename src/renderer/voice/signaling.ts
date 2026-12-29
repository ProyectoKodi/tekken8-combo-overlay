/**
 * F4.29 — Señalización de Voice Rooms sin servidor.
 *
 * WebRTC necesita intercambiar SDP entre pares. Para seguir siendo 100 %
 * gratuito no se usa ningún servidor de señalización: la invitación (offer) y
 * la respuesta (answer) se copian/pegan entre los participantes.
 *
 * Formato textual autodescriptivo y versionado:
 *   T8VOICE-O1.<base64url(JSON)>   oferta del anfitrión
 *   T8VOICE-A1.<base64url(JSON)>   respuesta del invitado
 *
 * La validación es estricta: prefijo, versión, tipo esperado y campos.
 */

export const SIGNAL_VERSION = 1
export const OFFER_PREFIX = 'T8VOICE-O1'
export const ANSWER_PREFIX = 'T8VOICE-A1'

export interface VoiceSignal {
  version: number
  kind: 'offer' | 'answer'
  /** Nombre de la sala (visible para ambos). */
  room: string
  /** Nombre del emisor (identidad local del perfil). */
  from: string
  /** SDP completo generado por RTCPeerConnection. */
  sdp: string
}

export type SignalError = 'format' | 'version' | 'kind' | 'fields'

export type SignalResult = { ok: true; signal: VoiceSignal } | { ok: false; error: SignalError }

/** Código de sala legible y sin caracteres ambiguos (0/O, 1/I). */
export function createRoomCode(random: (size: number) => Uint8Array = defaultRandom): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(random(6), (byte) => alphabet[byte % alphabet.length]).join('')
}

function defaultRandom(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  // crypto.getRandomValues existe en WebView2 y en Node moderno.
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function encodeSignal(signal: VoiceSignal): string {
  const prefix = signal.kind === 'offer' ? OFFER_PREFIX : ANSWER_PREFIX
  return `${prefix}.${bytesToBase64(encoder.encode(JSON.stringify({ ...signal, version: SIGNAL_VERSION })))}`
}

/** Decodifica y valida. `expectedKind` exige el tipo correcto en cada paso. */
export function decodeSignal(raw: string, expectedKind?: 'offer' | 'answer'): SignalResult {
  const text = raw.trim()
  const dot = text.indexOf('.')
  if (dot <= 0) return { ok: false, error: 'format' }
  const prefix = text.slice(0, dot)
  const kind = prefix === OFFER_PREFIX ? 'offer' : prefix === ANSWER_PREFIX ? 'answer' : null
  if (!kind) return { ok: false, error: prefix.startsWith('T8VOICE-') ? 'version' : 'format' }
  if (expectedKind && kind !== expectedKind) return { ok: false, error: 'kind' }

  let data: unknown
  try {
    data = JSON.parse(decoder.decode(base64ToBytes(text.slice(dot + 1))))
  } catch {
    return { ok: false, error: 'format' }
  }
  if (typeof data !== 'object' || data === null) return { ok: false, error: 'fields' }
  const signal = data as Partial<VoiceSignal>
  if (signal.version !== SIGNAL_VERSION) return { ok: false, error: 'version' }
  if (signal.kind !== kind) return { ok: false, error: 'kind' }
  if (
    typeof signal.room !== 'string' || signal.room.trim() === '' ||
    typeof signal.from !== 'string' ||
    typeof signal.sdp !== 'string' || !signal.sdp.includes('v=0')
  ) {
    return { ok: false, error: 'fields' }
  }
  return { ok: true, signal: signal as VoiceSignal }
}

/** Nombre de sala normalizado (máximo 40 caracteres visibles). */
export function normalizeRoomName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 40)
}
