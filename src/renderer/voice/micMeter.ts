/**
 * F4.37 — Medidor visual de entrada del micrófono.
 *
 * Reutiliza el MediaStream ya capturado (nunca llama a getUserMedia) y lo
 * analiza con Web Audio API:
 *
 *   MediaStreamAudioSourceNode -> AnalyserNode (sin conectar a destination)
 *
 * El nodo no se conecta a la salida del AudioContext para no reproducir el
 * micrófono local ni generar realimentación. No se graba ni se guarda audio.
 */

export const MIC_METER_FFT_SIZE = 512
export const MIC_METER_UPDATE_MS = 50
/** Mismo umbral que usa la interfaz para marcar «hablando». */
export const MIC_METER_ACTIVITY_THRESHOLD = 0.12
/** Ganancia de visualización: una voz normal ocupa buena parte de la barra. */
export const MIC_METER_GAIN = 4
/** Por debajo de este nivel normalizado se considera silencio (nivel 0). */
export const MIC_METER_NOISE_FLOOR = 0.03

export type MicMeterStatus = 'stopped' | 'waiting' | 'detecting' | 'ended' | 'error'
export type MicTrackState = 'none' | 'live' | 'ended'

export interface MicMeterSnapshot {
  status: MicMeterStatus
  /** Nivel normalizado 0..1. */
  level: number
  trackState: MicTrackState
  deviceLabel: string
}

export const EMPTY_MIC_METER: MicMeterSnapshot = {
  status: 'stopped',
  level: 0,
  trackState: 'none',
  deviceLabel: '',
}

/** RMS 0..1 de muestras PCM de 8 bits centradas en 128. */
export function rmsLevel(samples: ArrayLike<number>): number {
  if (!samples || samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const centered = (samples[i] - 128) / 128
    sum += centered * centered
  }
  const rms = Math.sqrt(sum / samples.length)
  if (!Number.isFinite(rms)) return 0
  return Math.min(1, Math.max(0, rms))
}

/** Convierte el RMS a nivel visual 0..1 con ganancia y suelo de silencio. */
export function normalizeMicLevel(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0
  const level = Math.min(1, rms * MIC_METER_GAIN)
  return level < MIC_METER_NOISE_FLOOR ? 0 : level
}

/** Nivel visual directamente desde las muestras del AnalyserNode. */
export function micLevelFromSamples(samples: ArrayLike<number>): number {
  return normalizeMicLevel(rmsLevel(samples))
}

/** Estado visible a partir del nivel, la pista y un posible fallo del analizador. */
export function micMeterStatus(
  level: number,
  trackState: MicTrackState,
  analysisError = false,
): MicMeterStatus {
  if (trackState === 'none') return 'stopped'
  if (trackState === 'ended') return 'ended'
  if (analysisError) return 'error'
  return level > MIC_METER_ACTIVITY_THRESHOLD ? 'detecting' : 'waiting'
}

export interface MicMeterDeps {
  /** Inyectable en pruebas; por defecto crea un AudioContext real. */
  createContext?: () => AudioContext | null
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (handle: number) => void
  onUpdate?: (snapshot: MicMeterSnapshot) => void
  fftSize?: number
  updateIntervalMs?: number
}

type AudioContextFactory = () => AudioContext | null

const defaultCreateContext = (): AudioContext | null => {
  const Ctor = typeof window !== 'undefined' ? window.AudioContext : undefined
  return Ctor ? new Ctor() : null
}

/**
 * Un único analizador para un único MediaStream.
 *
 * `attach()` no lanza nunca: si el analizador no se puede crear o fallar,
 * informa estado `error` y deja la captura original intacta (no detiene la
 * pista ni toca el AudioContext de VoiceClient).
 */
export class MicInputMeter {
  private readonly createContext: AudioContextFactory
  private readonly requestFrame: (callback: FrameRequestCallback) => number
  private readonly cancelFrame: (handle: number) => void
  private readonly onUpdate?: (snapshot: MicMeterSnapshot) => void
  private readonly fftSize: number
  private readonly updateIntervalMs: number

  private context: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private analyser: AnalyserNode | null = null
  private samples: Uint8Array<ArrayBuffer> | null = null
  private frame: number | null = null
  private lastUpdate = Number.NEGATIVE_INFINITY
  private track: MediaStreamTrack | null = null
  private deviceLabel = ''
  private endedListener: (() => void) | null = null
  private snapshot: MicMeterSnapshot = EMPTY_MIC_METER
  private disposed = false
  private readonly listeners = new Set<() => void>()

  /** F4.38: suscripción externa para actualizar solo los componentes del medidor. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): MicMeterSnapshot => this.snapshot

  constructor(deps: MicMeterDeps = {}) {
    this.createContext = deps.createContext ?? defaultCreateContext
    this.requestFrame =
      deps.requestFrame ??
      ((callback) => {
        if (typeof requestAnimationFrame !== 'function') throw new Error('requestAnimationFrame no disponible')
        return requestAnimationFrame(callback)
      })
    this.cancelFrame = deps.cancelFrame ?? ((handle) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle)
    })
    this.onUpdate = deps.onUpdate
    this.fftSize = deps.fftSize ?? MIC_METER_FFT_SIZE
    this.updateIntervalMs = deps.updateIntervalMs ?? MIC_METER_UPDATE_MS
  }

  get state(): MicMeterSnapshot {
    return this.snapshot
  }

  /** Empieza a analizar `stream`; volver a llamar libera antes el anterior. */
  attach(stream: MediaStream | null): void {
    if (this.disposed) return
    this.releaseAudio()
    this.detachTrack()
    if (!stream) {
      this.emit(EMPTY_MIC_METER)
      return
    }

    let track: MediaStreamTrack | null = null
    try {
      track = stream.getAudioTracks()[0] ?? null
    } catch {
      track = null
    }
    if (!track) {
      this.emit(EMPTY_MIC_METER)
      return
    }

    this.track = track
    this.deviceLabel = (track.label || '').trim()
    if (track.readyState === 'ended') {
      this.emit({ status: 'ended', level: 0, trackState: 'ended', deviceLabel: this.deviceLabel })
      return
    }

    this.endedListener = () => this.handleTrackEnded()
    try {
      track.addEventListener('ended', this.endedListener)
    } catch {
      // Sin evento `ended` se sigue analizando hasta soltar el stream.
    }

    let pendingSource: MediaStreamAudioSourceNode | null = null
    let pendingAnalyser: AnalyserNode | null = null
    try {
      const context = this.createContext()
      if (!context) throw new Error('AudioContext no disponible')
      this.context = context
      const source = context.createMediaStreamSource(stream)
      pendingSource = source
      const analyser = context.createAnalyser()
      pendingAnalyser = analyser
      analyser.fftSize = this.fftSize
      source.connect(analyser)
      // Intencionalmente NO se conecta a context.destination: sin bucle local.
      this.source = source
      this.analyser = analyser
      this.samples = new Uint8Array(new ArrayBuffer(analyser.fftSize))
      if (context.state === 'suspended') {
        try {
          const resumed = context.resume()
          if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {})
        } catch {
          // Algunos entornos no permiten reanudar; el analizador sigue usable.
        }
      }
      this.emit({ status: 'waiting', level: 0, trackState: 'live', deviceLabel: this.deviceLabel })
      this.schedule()
    } catch {
      try {
        pendingSource?.disconnect()
      } catch {
        // Nada que desconectar.
      }
      try {
        pendingAnalyser?.disconnect()
      } catch {
        // Nada que desconectar.
      }
      this.releaseAudio()
      this.emit({ status: 'error', level: 0, trackState: 'live', deviceLabel: this.deviceLabel })
    }
  }

  /** Libera analizador, nodos, contexto y rAF. No detiene la pista capturada. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.releaseAudio()
    this.detachTrack()
    this.listeners.clear()
    this.snapshot = EMPTY_MIC_METER
  }

  private schedule(): void {
    if (this.disposed || !this.analyser) return
    try {
      this.frame = this.requestFrame(this.tick)
    } catch {
      this.failAnalysis()
    }
  }

  private tick = (time: number): void => {
    this.frame = null
    if (this.disposed || !this.analyser || !this.samples) return

    try {
      if (this.samples.length !== this.analyser.fftSize) {
        this.samples = new Uint8Array(new ArrayBuffer(this.analyser.fftSize))
      }
      this.analyser.getByteTimeDomainData(this.samples)
      const level = normalizeMicLevel(rmsLevel(this.samples))
      const now = typeof time === 'number' && Number.isFinite(time) ? time : Date.now()
      if (now - this.lastUpdate >= this.updateIntervalMs) {
        this.lastUpdate = now
        this.emit({
          status: micMeterStatus(level, 'live'),
          level,
          trackState: 'live',
          deviceLabel: this.deviceLabel,
        })
      }
    } catch {
      this.failAnalysis()
      return
    }
    this.schedule()
  }

  private failAnalysis(): void {
    this.releaseAudio()
    const trackState: MicTrackState = this.track?.readyState === 'ended' ? 'ended' : 'live'
    this.emit({ status: 'error', level: 0, trackState, deviceLabel: this.deviceLabel })
  }

  private handleTrackEnded(): void {
    if (this.disposed) return
    this.releaseAudio()
    this.detachTrack()
    this.emit({ status: 'ended', level: 0, trackState: 'ended', deviceLabel: this.deviceLabel })
  }

  private detachTrack(): void {
    if (this.track && this.endedListener) {
      try {
        this.track.removeEventListener('ended', this.endedListener)
      } catch {
        // Nada que liberar.
      }
    }
    this.endedListener = null
    this.track = null
  }

  private releaseAudio(): void {
    if (this.frame !== null) {
      try {
        this.cancelFrame(this.frame)
      } catch {
        // Nada que cancelar.
      }
      this.frame = null
    }
    try {
      this.source?.disconnect()
    } catch {
      // El nodo ya podía estar desconectado.
    }
    try {
      this.analyser?.disconnect()
    } catch {
      // El nodo ya podía estar desconectado.
    }
    this.source = null
    this.analyser = null
    this.samples = null
    this.lastUpdate = Number.NEGATIVE_INFINITY

    const context = this.context
    this.context = null
    if (context) {
      try {
        const closing = context.close()
        if (closing && typeof closing.catch === 'function') closing.catch(() => {})
      } catch {
        // Cierre idempotente.
      }
    }
  }

  private emit(next: MicMeterSnapshot): void {
    if (this.disposed) return
    const prev = this.snapshot
    if (
      prev.status === next.status &&
      prev.level === next.level &&
      prev.trackState === next.trackState &&
      prev.deviceLabel === next.deviceLabel
    ) {
      return
    }
    this.snapshot = next
    this.onUpdate?.(next)
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch {
        // Un suscriptor no debe interrumpir el análisis ni la captura.
      }
    }
  }
}
