import { decodeSignal, encodeSignal } from './signaling'
import { micLevelFromSamples } from './micMeter'

/**
 * F4.29 — Cliente WebRTC de Voice Rooms (1:1).
 *
 * - Señalización manual (offer/answer copiados), sin servidor.
 * - STUN público para descubrir la ruta directa.
 * - SIN TURN: en redes NAT estrictas o con firewall simétrico la conexión
 *   puede fallar; la interfaz lo informa en lugar de fingir éxito.
 * - Solo audio; nunca se graba ni se guarda audio.
 *
 * Requiere un WebView con WebRTC (WebView2) y el permiso del micrófono, que
 * solo se pide al entrar/activar la voz.
 */

/** STUN público estándar (sin cuenta ni credenciales). */
export const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]

export type LinkState = 'connecting' | 'connected' | 'disconnected' | 'failed'

export interface VoiceClientCallbacks {
  onLinkState?: (state: LinkState) => void
  onPeerName?: (name: string) => void
  /** F4.37: stream local activo o `null` al liberarlo; lo usa el medidor. */
  onLocalStream?: (stream: MediaStream | null) => void
  onRemoteLevel?: (level: number) => void
  onError?: (message: string) => void
}

interface IdentityMessage {
  type: 'identity'
  name: string
}

const LEVEL_INTERVAL_MS = 120

export class VoiceClient {
  private pc: RTCPeerConnection | null = null
  private localStream: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private dataChannel: RTCDataChannel | null = null
  private audioContext: AudioContext | null = null
  private remoteAnalyser: AnalyserNode | null = null
  private levelTimer: ReturnType<typeof setInterval> | null = null
  private callbacks: VoiceClientCallbacks
  private identityName = ''

  constructor(callbacks: VoiceClientCallbacks = {}) {
    this.callbacks = callbacks
  }

  /** Pide el micrófono (solo al entrar o activar la voz). */
  async requestMicrophone(deviceId?: string): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Este entorno no expone getUserMedia')
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    })
    this.localStream = stream
    this.callbacks.onLocalStream?.(stream)
    return stream
  }

  /** Crea la oferta del anfitrión y devuelve el texto de invitación. */
  async createOffer(room: string, from: string, identityName: string): Promise<string> {
    this.identityName = identityName
    const pc = await this.createPeer()
    this.dataChannel = pc.createDataChannel('identity')
    this.bindDataChannel(this.dataChannel)
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await this.waitForIce(pc)
    return encodeSignal({ version: 1, kind: 'offer', room, from, sdp: pc.localDescription?.sdp ?? '' })
  }

  /** Acepta una invitación y devuelve la respuesta para el anfitrión. */
  async acceptOffer(raw: string, from: string, identityName: string): Promise<string> {
    this.identityName = identityName
    const result = decodeSignal(raw, 'offer')
    if (!result.ok) throw new Error(`Invitación no válida (${result.error})`)
    const pc = await this.createPeer()
    pc.ondatachannel = (event) => {
      this.dataChannel = event.channel
      this.bindDataChannel(event.channel)
    }
    await pc.setRemoteDescription({ type: 'offer', sdp: result.signal.sdp })
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    await this.waitForIce(pc)
    return encodeSignal({ version: 1, kind: 'answer', room: result.signal.room, from, sdp: pc.localDescription?.sdp ?? '' })
  }

  /** El anfitrión aplica la respuesta del invitado. */
  async applyAnswer(raw: string): Promise<void> {
    const pc = this.requirePeer()
    const result = decodeSignal(raw, 'answer')
    if (!result.ok) throw new Error(`Respuesta no válida (${result.error})`)
    await pc.setRemoteDescription({ type: 'answer', sdp: result.signal.sdp })
  }

  /** Sala a la que pertenece una invitación (para mostrarla antes de conectar). */
  roomOf(raw: string, expectedKind: 'offer' | 'answer'): string | null {
    const result = decodeSignal(raw, expectedKind)
    return result.ok ? result.signal.room : null
  }

  setMicEnabled(enabled: boolean): void {
    this.localStream?.getAudioTracks().forEach((track) => { track.enabled = enabled })
  }

  /** Volumen del audio recibido (0-100 efectivo; 0 silencia). */
  setOutputVolume(volume: number): void {
    if (this.audio) this.audio.volume = Math.min(1, Math.max(0, volume / 100))
  }

  /** Cambia el micrófono en caliente (si el navegador lo permite). */
  async setInputDevice(deviceId: string): Promise<void> {
    // Una pista nueva nace activa: se conserva el estado de mute del usuario.
    const wasEnabled = this.localStream?.getAudioTracks()[0]?.enabled ?? true
    this.localStream?.getTracks().forEach((track) => track.stop())
    this.localStream = null
    this.callbacks.onLocalStream?.(null)
    const stream = await this.requestMicrophone(deviceId)
    const track = stream.getAudioTracks()[0]
    if (track) track.enabled = wasEnabled
    const pc = this.pc
    if (!pc) return
    const sender = pc.getSenders().find((s) => s.track?.kind === 'audio')
    if (sender && track) await sender.replaceTrack(track)
  }

  /** Cambia la salida de audio si el entorno lo soporta (setSinkId). */
  async setOutputDevice(deviceId: string): Promise<boolean> {
    const element = this.audio as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!element?.setSinkId) return false
    await element.setSinkId(deviceId)
    return true
  }

  /** Cierra conexiones y libera micrófono, audio y analizadores. */
  leave(): void {
    if (this.levelTimer) clearInterval(this.levelTimer)
    this.levelTimer = null
    // Detener tracks primero (puede lanzar si ya están stopped)
    try {
      this.localStream?.getTracks().forEach((track) => track.stop())
    } catch { }
    this.localStream = null
    this.callbacks.onLocalStream?.(null)
    this.dataChannel?.close()
    this.dataChannel = null
    this.pc?.close()
    this.pc = null
    if (this.audio) {
      try { this.audio.pause() } catch { }
      try { this.audio.srcObject = null } catch { }
      try { this.audio.remove() } catch { }
      this.audio = null
    }
    try { this.audioContext?.close() } catch { }
    this.audioContext = null
    this.remoteAnalyser = null
  }

  private requirePeer(): RTCPeerConnection {
    if (!this.pc) throw new Error('No hay una conexión de voz activa')
    return this.pc
  }

  private async createPeer(): Promise<RTCPeerConnection> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('Este entorno no soporta WebRTC')
    }
    if (!this.localStream) throw new Error('Primero hay que conceder el micrófono')
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    this.pc = pc
    for (const track of this.localStream.getAudioTracks()) pc.addTrack(track, this.localStream)

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState
      const mapped: LinkState | null =
        state === 'connected' || state === 'completed' ? 'connected'
          : state === 'failed' ? 'failed'
            : state === 'disconnected' ? 'disconnected'
              : state === 'checking' ? 'connecting'
                : null
      if (mapped) this.callbacks.onLinkState?.(mapped)
    }
    pc.ontrack = (event) => {
      const [stream] = event.streams
      if (!this.audio) {
        this.audio = new Audio()
        this.audio.autoplay = true
        document.body.appendChild(this.audio)
      }
      this.audio.srcObject = stream
      this.audio.play().catch(() => {})
      this.attachRemoteAnalyser(stream)
      this.startLevels()
    }
    return pc
  }

  private bindDataChannel(channel: RTCDataChannel): void {
    channel.onopen = () => {
      const message: IdentityMessage = { type: 'identity', name: this.identityName }
      channel.send(JSON.stringify(message))
    }
    channel.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data)) as Partial<IdentityMessage>
        if (data.type === 'identity' && typeof data.name === 'string') {
          this.callbacks.onPeerName?.(data.name.slice(0, 40))
        }
      } catch {
        // Mensaje no reconocido: se ignora (validación de datos recibidos).
      }
    }
  }

  private waitForIce(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve()
    return new Promise((resolve) => {
      const check = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', check)
          resolve()
        }
      }
      pc.addEventListener('icegatheringstatechange', check)
      // Límite: no bloquear la interfaz si STUN no responde.
      setTimeout(() => { pc.removeEventListener('icegatheringstatechange', check); resolve() }, 4000)
    })
  }

  private ensureContext(): AudioContext | null {
    if (this.audioContext) return this.audioContext
    const Ctor = window.AudioContext
    if (!Ctor) return null
    this.audioContext = new Ctor()
    return this.audioContext
  }

  private attachRemoteAnalyser(stream: MediaStream): void {
    const context = this.ensureContext()
    if (!context) return
    this.remoteAnalyser = context.createAnalyser()
    this.remoteAnalyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(this.remoteAnalyser)
  }

  private startLevels(): void {
    if (this.levelTimer) return
    const timer = setInterval(() => {
      if (this.remoteAnalyser) this.callbacks.onRemoteLevel?.(levelOf(this.remoteAnalyser))
    }, LEVEL_INTERVAL_MS)
    this.levelTimer = timer
  }
}

/** Nivel 0-1 de un analizador (misma normalización que el medidor local). */
function levelOf(analyser: AnalyserNode): number {
  const data = new Uint8Array(analyser.fftSize)
  analyser.getByteTimeDomainData(data)
  return micLevelFromSamples(data)
}
