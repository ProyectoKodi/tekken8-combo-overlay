import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Configuración Vite EXCLUSIVA del renderer para Tauri v2 (FASE 4.6.2).
 *
 * No sustituye a `electron.vite.config.ts`: Electron sigue compilando con su
 * propio archivo. Vite carga este `vite.config.ts` solo cuando se invoca el CLI
 * `vite` (scripts `dev:web` / `build:web`).
 *
 * Decisiones:
 * - `root` apunta al mismo renderer que usa Electron (`src/renderer`).
 * - La salida va a `out/renderer` porque `tauri.conf.json` declara
 *   `frontendDist: "../out/renderer"`.
 * - El puerto 1420 debe coincidir con `devUrl` de `tauri.conf.json`.
 * - PostCSS se resuelve explícitamente porque el `root` no es la raíz del repo.
 */
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  clearScreen: false,
  server: {
    host: 'localhost',
    port: 1420,
    strictPort: true,
  },
  css: {
    postcss: resolve(__dirname, 'postcss.config.js'),
  },
  build: {
    outDir: resolve(__dirname, 'out/renderer'),
    emptyOutDir: true,
  },
})
