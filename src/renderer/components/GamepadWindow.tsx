import { useEffect, useState } from 'react'
import GamepadPad from './GamepadPad'
import { GAMEPAD_PREFS_KEY, readGamepadPrefs } from '../utils/gamepadPrefs'

// Opacidad del fondo oscuro detrás del mando (0 = invisible, 0.98 = el de la app).
const GAMEPAD_BG_ALPHA = 0

// Ventana flotante del mando (F4): fondo transparente, solo el control centrado abajo.
export default function GamepadWindow() {
  // Opacidad y tamaño los fija el panel HUD de la ventana principal (localStorage compartido).
  const [prefs, setPrefs] = useState(readGamepadPrefs)

  useEffect(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    // #root pinta el fondo oscuro de la app (globals.css); aquí solo se cambia su opacidad.
    const root = document.getElementById('root')
    if (root) {
      root.style.background = `rgba(16, 17, 20, ${GAMEPAD_BG_ALPHA})`
      // Sin el marco redondeado de la app: solo queda el control.
      root.style.border = 'none'
      root.style.borderRadius = '0'
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === GAMEPAD_PREFS_KEY) setPrefs(readGamepadPrefs())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent">
      <div style={{ opacity: prefs.opacity, transform: `scale(${prefs.scale})` }}>
        <GamepadPad padMap={prefs.padMap} />
      </div>
    </div>
  )
}
