// Se ejecuta con `npm test` (node:test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANSWER_PREFIX, OFFER_PREFIX, SIGNAL_VERSION, createRoomCode, decodeSignal, encodeSignal, normalizeRoomName } from '../src/renderer/voice/signaling.ts'
import {
  VOICE_PREFS_KEY,
  clampVolume,
  defaultVoicePrefs,
  effectivePeerVolume,
  initialVoiceState,
  isActiveStatus,
  isMicPermissionBlocked,
  isTransmitting,
  micEnvironmentIssues,
  micErrorKind,
  parseVoicePrefs,
  reduceVoice,
} from '../src/renderer/voice/voiceState.ts'
import {
  EMPTY_MIC_METER,
  MIC_METER_ACTIVITY_THRESHOLD,
  MicInputMeter,
  micLevelFromSamples,
  micMeterStatus,
  normalizeMicLevel,
  rmsLevel,
  type MicMeterDeps,
  type MicMeterSnapshot,
} from '../src/renderer/voice/micMeter.ts'

const SDP = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'
const offer = { version: SIGNAL_VERSION, kind: 'offer' as const, room: 'Arena', from: 'Lucía', sdp: SDP }
const answer = { ...offer, kind: 'answer' as const }

// --- Señalización -----------------------------------------------------------

test('crear código de sala: longitud y sin caracteres ambiguos', () => {
  const code = createRoomCode((size) => new Uint8Array(size).fill(0))
  assert.equal(code, 'AAAAAA')
  assert.equal(code.length, 6)
  // Alfabeto sin 0/O/1/I
  assert.doesNotMatch(code, /[01OI]/)
  const real = createRoomCode()
  assert.match(real, /^[A-HJ-NP-Z2-9]{6}$/)
})

test('invitación y respuesta: ida y vuelta', () => {
  const encodedOffer = encodeSignal(offer)
  assert.ok(encodedOffer.startsWith(`${OFFER_PREFIX}.`))
  const decoded = decodeSignal(encodedOffer, 'offer')
  assert.ok(decoded.ok)
  if (decoded.ok) {
    assert.equal(decoded.signal.room, 'Arena')
    assert.equal(decoded.signal.from, 'Lucía')
    assert.equal(decoded.signal.sdp, SDP)
  }
  const encodedAnswer = encodeSignal(answer)
  assert.ok(encodedAnswer.startsWith(`${ANSWER_PREFIX}.`))
  assert.ok(decodeSignal(encodedAnswer, 'answer').ok)
})

test('se rechazan invitaciones incorrectas', () => {
  assert.deepEqual(decodeSignal('basura'), { ok: false, error: 'format' })
  assert.deepEqual(decodeSignal(`${OFFER_PREFIX}.no-es-base64`), { ok: false, error: 'format' })
  // Tipo equivocado en el paso que lo espera
  assert.deepEqual(decodeSignal(encodeSignal(offer), 'answer'), { ok: false, error: 'kind' })
  // Prefijo del mismo formato pero versión desconocida
  assert.deepEqual(decodeSignal('T8VOICE-O9.abc'), { ok: false, error: 'version' })
})

test('se rechazan señales sin campos obligatorios o sin SDP', () => {
  const b64 = (data: unknown) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64')
  assert.deepEqual(decodeSignal(`${OFFER_PREFIX}.${b64({ version: SIGNAL_VERSION, kind: 'offer', room: '', from: 'a', sdp: SDP })}`), { ok: false, error: 'fields' })
  assert.deepEqual(decodeSignal(`${OFFER_PREFIX}.${b64({ version: SIGNAL_VERSION, kind: 'offer', room: 'A', from: 'a', sdp: 'sin-sdp' })}`), { ok: false, error: 'fields' })
  assert.deepEqual(decodeSignal(`${OFFER_PREFIX}.${b64({ version: 2, kind: 'offer', room: 'A', from: 'a', sdp: SDP })}`), { ok: false, error: 'version' })
})

test('normalizar el nombre de sala', () => {
  assert.equal(normalizeRoomName('  Mi   sala  '), 'Mi sala')
  assert.equal(normalizeRoomName('x'.repeat(80)).length, 40)
})

// --- Estado y controles -----------------------------------------------------

test('estados de conexión de la máquina de estados', () => {
  let state = initialVoiceState
  state = reduceVoice(state, { type: 'REQUEST_MIC' })
  assert.equal(state.status, 'requesting-mic')
  state = reduceVoice(state, { type: 'MIC_GRANTED' })
  assert.equal(state.micEnabled, true)
  state = reduceVoice(state, { type: 'OFFER_CREATED', room: 'Arena' })
  assert.equal(state.status, 'awaiting-answer')
  assert.equal(state.room, 'Arena')
  state = reduceVoice(state, { type: 'ANSWER_APPLIED' })
  assert.equal(state.status, 'connecting')
  state = reduceVoice(state, { type: 'CONNECTED', peerName: 'Kazuya' })
  assert.equal(state.status, 'connected')
  assert.equal(state.peerName, 'Kazuya')
  state = reduceVoice(state, { type: 'DISCONNECTED' })
  assert.equal(state.status, 'disconnected')
  assert.equal(state.peerName, null)
})

test('error de permisos de micrófono', () => {
  let state = reduceVoice(initialVoiceState, { type: 'REQUEST_MIC' })
  state = reduceVoice(state, { type: 'MIC_DENIED', error: 'NotAllowedError' })
  assert.equal(state.status, 'error')
  assert.equal(state.micEnabled, false)
  assert.equal(state.error, 'NotAllowedError')
})

test('silenciar/activar micrófono y deafen', () => {
  let state = reduceVoice(initialVoiceState, { type: 'MIC_GRANTED' })
  assert.equal(state.micEnabled, true)
  state = reduceVoice(state, { type: 'TOGGLE_MIC' })
  assert.equal(state.micEnabled, false)
  // Activar el micrófono quita el deafen
  state = reduceVoice(state, { type: 'TOGGLE_DEAFEN' })
  assert.equal(state.deafened, true)
  state = reduceVoice(state, { type: 'TOGGLE_MIC' })
  assert.equal(state.micEnabled, true)
  assert.equal(state.deafened, false)
})

test('solo se transmite conectado y con micrófono activo', () => {
  const connected = { ...initialVoiceState, status: 'connected' as const, micEnabled: true }
  assert.equal(isTransmitting(connected), true)
  assert.equal(isTransmitting({ ...connected, micEnabled: false }), false)
  assert.equal(isTransmitting({ ...connected, status: 'connecting' }), false)
})

test('volumen: límites, deafen y porcentaje efectivo', () => {
  assert.equal(clampVolume(-5), 0)
  assert.equal(clampVolume(500), 200)
  assert.equal(clampVolume(Number.NaN), 100)
  assert.equal(effectivePeerVolume({ deafened: false, masterVolume: 100, peerVolume: 100 }), 100)
  assert.equal(effectivePeerVolume({ deafened: false, masterVolume: 50, peerVolume: 80 }), 40)
  // Deafen silencia siempre el audio recibido
  assert.equal(effectivePeerVolume({ deafened: true, masterVolume: 100, peerVolume: 100 }), 0)
})

test('salir libera el estado de sesión pero conserva volúmenes', () => {
  let state = reduceVoice(initialVoiceState, { type: 'CONNECTED', peerName: 'Kazuya' })
  state = reduceVoice(state, { type: 'SET_MASTER_VOLUME', value: 60 })
  state = reduceVoice(state, { type: 'SET_PEER_VOLUME', value: 120 })
  const left = reduceVoice(state, { type: 'LEAVE' })
  assert.equal(left.status, 'idle')
  assert.equal(left.peerName, null)
  assert.equal(left.room, null)
  assert.equal(left.micEnabled, false)
  assert.equal(left.masterVolume, 60)
  assert.equal(left.peerVolume, 120)
  assert.equal(isActiveStatus(left.status), false)
})

// --- Preferencias -----------------------------------------------------------

test('clasificación de errores del micrófono', () => {
  assert.equal(micErrorKind('NotAllowedError'), 'denied')
  assert.equal(micErrorKind('PermissionDeniedError'), 'denied')
  assert.equal(micErrorKind('SecurityError'), 'denied')
  assert.equal(micErrorKind('NotFoundError'), 'not_found')
  assert.equal(micErrorKind('OverconstrainedError'), 'not_found')
  assert.equal(micErrorKind('NotReadableError'), 'busy')
  assert.equal(micErrorKind('AbortError'), 'busy')
  assert.equal(micErrorKind('AlgoRaro'), 'other')
  assert.equal(micErrorKind(undefined), 'other')
})

test('diagnóstico del entorno del micrófono', () => {
  assert.deepEqual(
    micEnvironmentIssues({ secureContext: true, hasMediaDevices: true, hasGetUserMedia: true }),
    [],
  )
  assert.deepEqual(
    micEnvironmentIssues({ secureContext: false, hasMediaDevices: true, hasGetUserMedia: true }),
    ['insecure'],
  )
  assert.deepEqual(
    micEnvironmentIssues({ secureContext: true, hasMediaDevices: false, hasGetUserMedia: false }),
    ['no_media'],
  )
  assert.deepEqual(
    micEnvironmentIssues({ secureContext: true, hasMediaDevices: true, hasGetUserMedia: false }),
    ['no_gum'],
  )
  assert.deepEqual(
    micEnvironmentIssues({ secureContext: false, hasMediaDevices: false, hasGetUserMedia: false }),
    ['insecure', 'no_media'],
  )
})

test('F4.36: solo un deny persistido dispara el reinicio del permiso', () => {
  assert.equal(isMicPermissionBlocked('denied'), true)
  assert.equal(isMicPermissionBlocked('prompt'), false)
  assert.equal(isMicPermissionBlocked('granted'), false)
  assert.equal(isMicPermissionBlocked('unknown'), false)
})

// --- F4.37: medidor visual de entrada -------------------------------------

function sineSamples(amplitude: number, length = 512): Uint8Array {
  const data = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    data[i] = Math.round(128 + amplitude * 127 * Math.sin((2 * Math.PI * i) / 32))
  }
  return data
}

function createMeterRig() {
  const listeners = new Map<string, Set<() => void>>()
  const pendingFrames = new Map<number, FrameRequestCallback>()
  const cancelledFrames: number[] = []
  const updates: MicMeterSnapshot[] = []
  const samples = new Uint8Array(512).fill(128)
  let nextFrame = 1
  let trackStopped = false

  const track = {
    kind: 'audio',
    label: 'Micrófono USB',
    readyState: 'live' as MediaStreamTrackState,
    addEventListener(type: string, callback: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(callback)
    },
    removeEventListener(type: string, callback: () => void) {
      listeners.get(type)?.delete(callback)
    },
    stop() {
      trackStopped = true
      track.readyState = 'ended'
    },
  }
  const stream = { getAudioTracks: () => [track] } as unknown as MediaStream

  const rig = {
    failCreateAnalyser: false,
    failRead: false,
    destination: { kind: 'destination' },
    contextClosed: 0,
    sources: [] as Array<{ connectedTo: unknown; disconnected: boolean }>,
    analysers: [] as Array<{ disconnected: boolean; fftSize: number }>,
    pendingFrames,
    cancelledFrames,
    updates,
    samples,
    deps: null as unknown as MicMeterDeps,
    fireEnded() {
      track.readyState = 'ended'
      for (const callback of [...(listeners.get('ended') ?? [])]) callback()
    },
    flush(time: number) {
      const batch = [...pendingFrames.entries()]
      pendingFrames.clear()
      for (const [, callback] of batch) callback(time)
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    },
    wasTrackStopped() {
      return trackStopped
    },
    stream,
    track,
  }

  const context = {
    state: 'running',
    destination: rig.destination,
    createMediaStreamSource: () => {
      const source = {
        connectedTo: null as unknown,
        disconnected: false,
        connect(node: unknown) {
          source.connectedTo = node
        },
        disconnect() {
          source.disconnected = true
        },
      }
      rig.sources.push(source)
      return source
    },
    createAnalyser: () => {
      if (rig.failCreateAnalyser) throw new Error('sin analizador')
      const analyser = {
        fftSize: 0,
        disconnected: false,
        connect() {},
        disconnect() {
          analyser.disconnected = true
        },
        getByteTimeDomainData(target: Uint8Array) {
          if (rig.failRead) throw new Error('lectura fallida')
          target.set(samples.subarray(0, target.length))
        },
      }
      rig.analysers.push(analyser)
      return analyser
    },
    close() {
      rig.contextClosed++
      return Promise.resolve()
    },
    resume() {
      return Promise.resolve()
    },
  } as unknown as AudioContext

  rig.deps = {
    createContext: () => context,
    requestFrame: (callback) => {
      const id = nextFrame++
      pendingFrames.set(id, callback)
      return id
    },
    cancelFrame: (id) => {
      cancelledFrames.push(id)
      pendingFrames.delete(id)
    },
    onUpdate: (snapshot) => updates.push(snapshot),
  }
  return rig
}

test('F4.37: RMS y normalización del nivel de entrada', () => {
  assert.equal(rmsLevel(new Uint8Array(512).fill(128)), 0)
  assert.equal(rmsLevel(new Uint8Array(0)), 0)
  assert.equal(micLevelFromSamples(new Uint8Array(512).fill(128)), 0)
  assert.equal(normalizeMicLevel(Number.NaN), 0)
  assert.equal(normalizeMicLevel(-1), 0)
  // Ruido muy bajo queda en cero visual (suelo de silencio).
  assert.equal(micLevelFromSamples(new Uint8Array([127, 129, 128, 128])), 0)

  const sine = sineSamples(0.1)
  const raw = rmsLevel(sine)
  const expected = (0.1 * 127 / 128) / Math.SQRT2
  assert.ok(Math.abs(raw - expected) < 0.015, `rms ${raw} ~ ${expected}`)
  assert.ok(Math.abs(normalizeMicLevel(raw) - raw * 4) < 1e-9)
  assert.equal(normalizeMicLevel(0.5), 1)
  assert.ok(micLevelFromSamples(sine) > 0.12)
})

test('F4.37: estados del medidor y umbral de voz', () => {
  assert.equal(micMeterStatus(0, 'none'), 'stopped')
  assert.equal(micMeterStatus(0, 'live'), 'waiting')
  assert.equal(micMeterStatus(MIC_METER_ACTIVITY_THRESHOLD, 'live'), 'waiting')
  assert.equal(micMeterStatus(MIC_METER_ACTIVITY_THRESHOLD + 0.01, 'live'), 'detecting')
  assert.equal(micMeterStatus(0.3, 'live', true), 'error')
  assert.equal(micMeterStatus(0.3, 'ended'), 'ended')
  assert.equal(micMeterStatus(0.3, 'ended', true), 'ended')
})

test('F4.37: analiza el stream existente sin conectarlo a destination', () => {
  const rig = createMeterRig()
  const meter = new MicInputMeter(rig.deps)
  meter.attach(rig.stream)

  assert.equal(rig.sources.length, 1)
  assert.equal(rig.analysers.length, 1)
  assert.equal(rig.sources[0].connectedTo, rig.analysers[0])
  assert.notEqual(rig.sources[0].connectedTo, rig.destination)
  assert.equal(meter.state.status, 'waiting')
  assert.equal(meter.state.trackState, 'live')
  assert.equal(meter.state.deviceLabel, 'Micrófono USB')
  assert.equal(rig.pendingFrames.size, 1)

  rig.samples.set(sineSamples(0.25))
  rig.flush(100)
  assert.equal(meter.state.status, 'detecting')
  assert.ok(meter.state.level > MIC_METER_ACTIVITY_THRESHOLD)

  // Entre actualizaciones (intervalo de 50 ms) no provoca renders extra.
  const emitted = rig.updates.length
  rig.flush(120)
  assert.equal(rig.updates.length, emitted)

  // Silencio -> nivel cero y esperando señal.
  rig.samples.fill(128)
  rig.flush(200)
  assert.equal(meter.state.level, 0)
  assert.equal(meter.state.status, 'waiting')

  // Pista finalizada -> estado ended y recursos de análisis liberados.
  rig.fireEnded()
  assert.equal(meter.state.status, 'ended')
  assert.equal(meter.state.trackState, 'ended')
  assert.equal(meter.state.level, 0)
  assert.equal(rig.analysers[0].disconnected, true)
  assert.equal(rig.sources[0].disconnected, true)
  assert.equal(rig.contextClosed, 1)
  assert.equal(rig.pendingFrames.size, 0)
  assert.equal(rig.listenerCount('ended'), 0)

  const afterEnded = rig.updates.length
  rig.flush(300)
  assert.equal(rig.updates.length, afterEnded)

  meter.dispose()
  assert.deepEqual(meter.state, EMPTY_MIC_METER)
  assert.equal(rig.wasTrackStopped(), false)
})

test('F4.37: dispose cancela rAF y desconecta nodos sin detener la captura', () => {
  const rig = createMeterRig()
  const meter = new MicInputMeter(rig.deps)
  meter.attach(rig.stream)
  const frameId = [...rig.pendingFrames.keys()][0]
  const before = rig.updates.length

  meter.dispose()

  assert.ok(rig.cancelledFrames.includes(frameId))
  assert.equal(rig.pendingFrames.size, 0)
  assert.equal(rig.sources[0].disconnected, true)
  assert.equal(rig.analysers[0].disconnected, true)
  assert.equal(rig.contextClosed, 1)
  assert.equal(rig.listenerCount('ended'), 0)
  assert.equal(rig.wasTrackStopped(), false)
  assert.equal(meter.state.status, 'stopped')
  rig.flush(100)
  assert.equal(rig.updates.length, before)
})

test('F4.37: error del analizador no interrumpe la captura', () => {
  const rig = createMeterRig()
  rig.failCreateAnalyser = true
  const meter = new MicInputMeter(rig.deps)

  meter.attach(rig.stream)
  assert.equal(meter.state.status, 'error')
  assert.equal(meter.state.trackState, 'live')
  assert.equal(rig.wasTrackStopped(), false)
  assert.equal(rig.track.readyState, 'live')
  assert.equal(rig.pendingFrames.size, 0)
  assert.equal(rig.contextClosed, 1)
  assert.equal(meter.state.level, 0)
})

test('F4.37: fallo al leer muestras libera el analizador sin tocar la pista', () => {
  const rig = createMeterRig()
  rig.failRead = true
  const meter = new MicInputMeter(rig.deps)
  meter.attach(rig.stream)
  rig.flush(100)

  assert.equal(meter.state.status, 'error')
  assert.equal(meter.state.trackState, 'live')
  assert.equal(meter.state.level, 0)
  assert.equal(rig.analysers[0].disconnected, true)
  assert.equal(rig.contextClosed, 1)
  assert.equal(rig.pendingFrames.size, 0)
  assert.equal(rig.wasTrackStopped(), false)
  assert.equal(rig.listenerCount('ended'), 1)
  meter.dispose()
})

test('F4.37: stream ya finalizado arranca en ended y sin analizador', () => {
  const rig = createMeterRig()
  rig.track.readyState = 'ended'
  const meter = new MicInputMeter(rig.deps)
  meter.attach(rig.stream)

  assert.equal(meter.state.status, 'ended')
  assert.equal(meter.state.trackState, 'ended')
  assert.equal(rig.sources.length, 0)
  assert.equal(rig.analysers.length, 0)
  assert.equal(rig.pendingFrames.size, 0)
})

// --- F4.38: aislamiento de la animación y del render ---------------------

test('F4.38: suscripción externa al medidor sin onUpdate del padre', () => {
  const rig = createMeterRig()
  const meter = new MicInputMeter({ ...rig.deps, onUpdate: undefined })
  const seen: MicMeterSnapshot[] = []
  let notifications = 0
  const unsubscribe = meter.subscribe(() => {
    notifications++
    seen.push(meter.getSnapshot())
  })

  meter.attach(rig.stream)
  assert.equal(notifications, 1)
  assert.equal(seen[0].status, 'waiting')
  assert.equal(rig.updates.length, 0)

  rig.samples.set(sineSamples(0.25))
  rig.flush(100)
  assert.equal(notifications, 2)
  assert.equal(seen[1].status, 'detecting')
  assert.equal(rig.updates.length, 0)

  // Dentro del intervalo de actualización no se notifica otra vez.
  rig.flush(110)
  assert.equal(notifications, 2)

  rig.samples.fill(128)
  rig.flush(200)
  assert.equal(notifications, 3)
  assert.equal(seen[2].status, 'waiting')
  assert.equal(seen[2].level, 0)

  unsubscribe()
  rig.samples.set(sineSamples(0.25))
  rig.flush(300)
  assert.equal(notifications, 3)

  meter.dispose()
  assert.deepEqual(meter.getSnapshot(), EMPTY_MIC_METER)
})

test('F4.38: un suscriptor defectuoso no impide notificar al resto', () => {
  const rig = createMeterRig()
  const meter = new MicInputMeter({ ...rig.deps, onUpdate: undefined })
  let healthy = 0
  meter.subscribe(() => {
    throw new Error('suscriptor roto')
  })
  meter.subscribe(() => {
    healthy++
  })

  meter.attach(rig.stream)
  assert.equal(healthy, 1)
  rig.samples.set(sineSamples(0.25))
  rig.flush(100)
  assert.equal(healthy, 2)
  meter.dispose()
})

test('F4.38: el nivel visual permanece acotado entre 0 y 1', () => {
  const max = micLevelFromSamples(new Uint8Array(512).fill(255))
  const min = micLevelFromSamples(new Uint8Array(512).fill(0))
  assert.ok(min >= 0 && min <= 1)
  assert.ok(max >= 0 && max <= 1)
  assert.equal(normalizeMicLevel(10), 1)
  assert.equal(normalizeMicLevel(-5), 0)
  assert.equal(normalizeMicLevel(Number.POSITIVE_INFINITY), 0)
})

test('preferencias de voz: clave propia y parsing tolerante', () => {
  assert.equal(VOICE_PREFS_KEY, 't8_voice_prefs_v1')
  assert.notEqual(VOICE_PREFS_KEY, 't8_hud_layout_v1')
  assert.deepEqual(parseVoicePrefs(null), defaultVoicePrefs())
  assert.deepEqual(parseVoicePrefs('{ roto'), defaultVoicePrefs())
  assert.deepEqual(parseVoicePrefs(JSON.stringify({ version: 99 })), defaultVoicePrefs())
  const parsed = parseVoicePrefs(JSON.stringify({ version: 1, inputDeviceId: 'mic-1', outputDeviceId: 'spk-1', masterVolume: 150, peerVolume: 999 }))
  assert.equal(parsed.inputDeviceId, 'mic-1')
  assert.equal(parsed.masterVolume, 150)
  assert.equal(parsed.peerVolume, 200)
})
