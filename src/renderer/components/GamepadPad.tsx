import { useEffect, useState, type ReactNode } from 'react'
import { pressedAuxInputs, pressedPadButtons, XINPUT_BUTTON, type GamepadState, type PadButton, type PadMap } from '../utils/gamepadPad'

// Geometría y colores tomados de ruaix/xbox-overlay (internal/render/controller.go):
// lienzo 360×264, control blanco clásico (Xbox One). Los botones sin asignar en Tekken
// se iluminan igual que en esa referencia.
const STICK_RANGE = 32767
const STICK_TRAVEL = 10.5
const ACCENT = '#00c2ff'
const SHELL = 'M180 68 C152 68 134 65 112 66 C88 67 66 78 56 102 C44 134 31 178 28 212 C26 238 45 253 66 244 C84 236 100 212 118 200 C136 196 158 197 180 197 C202 197 224 196 242 200 C260 212 276 236 294 244 C315 253 334 238 332 212 C329 178 316 134 304 102 C294 78 272 67 248 66 C226 65 208 68 180 68 Z'
const NOTCH = 'M180 67 C156 67 136 66 120 68 C134 80 146 96 160 99 C168 100 174 100 180 100 C186 100 192 100 200 99 C214 96 226 80 240 68 C224 66 204 67 180 67 Z'
const LB = 'M132 66 C105 58 77 63 62 82 C59 86 62 91 67 89 C82 74 106 69 130 74 C134 73 135 68 132 66 Z'
const RB = 'M228 66 C255 58 283 63 298 82 C301 86 298 91 293 89 C278 74 254 69 230 74 C226 73 225 68 228 66 Z'
const LT = 'M111 14 C95 13 84 26 80 48 C79 54 82 56 88 55 C98 53 108 52 114 52 C117 51 118 48 118 42 C118 28 117 15 111 14 Z'
const RT = 'M249 14 C265 13 276 26 280 48 C281 54 278 56 272 55 C262 53 252 52 246 52 C243 51 242 48 242 42 C242 28 243 15 249 14 Z'

// Color de acento de cada botón de la referencia (Xbox One).
const FACE = { A: '#2acc66', B: '#eb4444', X: '#2e9cf5', Y: '#f5c824' }

function Lit({ on, color, children }: { on: boolean; color: string; children: ReactNode }) {
  return <g style={on ? { filter: `drop-shadow(0 0 5px ${color})` } : undefined}>{children}</g>
}

export default function GamepadPad({ padMap }: { padMap?: PadMap }) {
  const [pad, setPad] = useState<GamepadState | null>(null)

  useEffect(() => {
    const unlisten = window.electronAPI.onGamepadState?.((state) => setPad(state))
    return () => { if (typeof unlisten === 'function') unlisten() }
  }, [])

  const connected = !!pad?.connected
  const buttons = pad?.buttons ?? 0
  const down = (mask: number) => (buttons & mask) !== 0
  const pressed = new Set<PadButton>(pad ? pressedPadButtons(pad, padMap) : [])
  const aux = pad ? pressedAuxInputs(pad) : { lb: false, lt: false }
  const ltValue = (pad?.leftTrigger ?? 0) / 255
  const rtValue = (pad?.rightTrigger ?? 0) / 255
  // En XInput el eje Y positivo es arriba; en pantalla es al revés.
  const lx = pad ? (pad.stickLx / STICK_RANGE) * STICK_TRAVEL : 0
  const ly = pad ? (-pad.stickLy / STICK_RANGE) * STICK_TRAVEL : 0
  const rx = pad ? (pad.stickRx / STICK_RANGE) * STICK_TRAVEL : 0
  const ry = pad ? (-pad.stickRy / STICK_RANGE) * STICK_TRAVEL : 0

  // Botón de Tekken sobre la cara de la referencia: X=izquierda, Y=arriba, B=derecha, A=abajo.
  const face = (name: PadButton, cx: number, cy: number, color: string) => {
    const on = pressed.has(name)
    return (
      <Lit on={on} color={color}>
        <circle cx={cx} cy={cy} r={11.2} fill={on ? color : '#16181c'} stroke={on ? 'none' : 'rgba(255,255,255,0.18)'} strokeWidth={0.9} />
        <text x={cx} y={cy + 2.6} textAnchor="middle" fontSize="7.5" fontWeight="bold" fontFamily="sans-serif" fill={on ? '#111' : color}>{name}</text>
      </Lit>
    )
  }

  // Gatillo: relleno vertical proporcional al valor, recortado a la forma del gatillo.
  const trigger = (id: string, path: string, value: number) => {
    const fillY = 56 - value * 43
    return (
      <>
        <defs><clipPath id={id}><path d={path} /></clipPath></defs>
        <path d={path} fill="#181a1e" stroke="rgba(245,247,250,0.6)" strokeWidth={0.9} />
        {value > 0.01 && <rect x="60" y={fillY} width="240" height="80" fill={ACCENT} clipPath={`url(#${id})`} />}
      </>
    )
  }

  const bumper = (path: string, on: boolean) => (
    <Lit on={on} color={ACCENT}>
      <path d={path} fill={on ? ACCENT : '#16181c'} />
    </Lit>
  )

  return (
    <div
      className="no-drag flex items-center justify-center transition-opacity"
      style={{ opacity: connected ? 1 : 0.55 }}
      title={connected ? 'Mando Xbox conectado' : 'Sin mando conectado'}
    >
      <svg viewBox="0 10 360 246" className="h-[160px] w-auto drop-shadow-[0_2px_5px_rgba(0,0,0,0.55)]" aria-label="Mando Xbox">
        {/* Gatillos (LT=sin asignar, RT=HK) */}
        {trigger('gp-lt', LT, ltValue)}
        {trigger('gp-rt', RT, rtValue)}

        {/* Paragolpes: LB sin asignar, RB=HP */}
        {bumper(LB, aux.lb)}
        {bumper(RB, down(XINPUT_BUTTON.RB))}

        {/* Cuerpo blanco */}
        <path d={SHELL} fill="#f8f9fb" stroke="rgba(28,30,34,0.6)" strokeWidth={1} />
        <path d={NOTCH} fill="#14161a" />

        {/* Botón Xbox (sin asignar en Tekken) */}
        <circle cx="180" cy="81" r="9.8" fill="none" stroke="#444850" strokeWidth="1.2" />
        <path d="M174 75 L186 87 M186 75 L174 87" stroke="#444850" strokeWidth="1.6" strokeLinecap="round" />

        {/* Pozos de los sticks */}
        <circle cx="104" cy="122" r="24.5" fill="#121316" stroke="#0c0d0f" strokeWidth="1.3" />
        <circle cx="221" cy="160" r="24.5" fill="#121316" stroke="#0c0d0f" strokeWidth="1.3" />

        {/* Stick izquierdo (L3 = clic, sin asignar) */}
        <Lit on={down(0x0040)} color={ACCENT}>
          <circle cx={104 + lx} cy={122 + ly} r={16.5} fill={down(0x0040) ? ACCENT : '#f4f6f9'} stroke="rgba(0,0,0,0.35)" strokeWidth={1} />
          <circle cx={104 + lx} cy={122 + ly} r={12} fill="#e2e6ec" />
        </Lit>
        {/* Stick derecho (R3 = clic, sin asignar) */}
        <Lit on={down(0x0080)} color={ACCENT}>
          <circle cx={221 + rx} cy={160 + ry} r={16.5} fill={down(0x0080) ? ACCENT : '#f4f6f9'} stroke="rgba(0,0,0,0.35)" strokeWidth={1} />
          <circle cx={221 + rx} cy={160 + ry} r={12} fill="#e2e6ec" />
        </Lit>

        {/* Cruceta (sin asignar en Tekken) */}
        <rect x={139 - 18.5} y={163 - 6.5} width={37} height={13} rx={3.2} fill="#14161a" />
        <rect x={139 - 6.5} y={163 - 18.5} width={13} height={37} rx={3.2} fill="#14161a" />
        {down(0x0001) && <rect x={139 - 6.5 + 1.4} y={163 - 18.5 + 1.4} width={10.2} height={16} rx={2.2} fill={ACCENT} />}
        {down(0x0002) && <rect x={139 - 6.5 + 1.4} y={163 + 2.5} width={10.2} height={16} rx={2.2} fill={ACCENT} />}
        {down(0x0004) && <rect x={139 - 18.5 + 1.4} y={163 - 6.5 + 1.4} width={16} height={10.2} rx={2.2} fill={ACCENT} />}
        {down(0x0008) && <rect x={139 + 2.5} y={163 - 6.5 + 1.4} width={16} height={10.2} rx={2.2} fill={ACCENT} />}
        <circle cx="139" cy="163" r="4.2" fill="rgba(0,0,0,0.25)" />

        {/* View y Menu (sin asignar en Tekken) */}
        <Lit on={down(0x0020)} color={ACCENT}>
          <circle cx="156" cy="121" r="7.6" fill={down(0x0020) ? ACCENT : '#16181c'} />
          <rect x="152.4" y="117.8" width="4.5" height="4" rx="0.7" fill="none" stroke={down(0x0020) ? '#111' : '#bec4ce'} strokeWidth="1" />
          <rect x="155.1" y="120.2" width="4.5" height="4" rx="0.7" fill="none" stroke={down(0x0020) ? '#111' : '#bec4ce'} strokeWidth="1" />
        </Lit>
        <Lit on={down(0x0010)} color={ACCENT}>
          <circle cx="204" cy="121" r="7.6" fill={down(0x0010) ? ACCENT : '#16181c'} />
          {[-2.6, 0, 2.6].map((dy) => (
            <line key={dy} x1="200.7" x2="207.3" y1={121 + dy} y2={121 + dy} stroke={down(0x0010) ? '#111' : '#bec4ce'} strokeWidth="1.5" strokeLinecap="round" />
          ))}
        </Lit>

        {/* LEDs de jugador: el jugador 1 se muestra activo cuando hay mando */}
        {[[-3.6, -3.6], [3.6, -3.6], [-3.6, 3.6], [3.6, 3.6]].map(([ox, oy], i) => (
          <circle key={i} cx={180 + ox} cy={121 + oy} r={i === 0 && connected ? 2.5 : 1.7} fill={i === 0 && connected ? '#12b856' : '#282c32'} />
        ))}

        {/* Botones de cara: LP=X, MP=Y, MK=B, LK=A */}
        {face('LP', 236.5, 121, FACE.X)}
        {face('MP', 257, 100.5, FACE.Y)}
        {face('MK', 277.5, 121, FACE.B)}
        {face('LK', 257, 141.5, FACE.A)}
      </svg>
    </div>
  )
}
