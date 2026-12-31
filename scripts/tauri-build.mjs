#!/usr/bin/env node
/**
 * Wrapper de `tauri build`: ejecuta el build de Tauri y, a continuación,
 * SIEMPRE ejecuta la copia de WebView2Loader.dll (scripts/copy-webview2-loader.mjs),
 * aunque alguna modalidad de bundle (p. ej. MSI) falle, siempre que el EXE
 * se haya generado correctamente.
 *
 * El código de salida final es el de `tauri build`, salvo que la copia del
 * DLL falle de forma crítica (entonces 1) — la copia nunca se omite.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const exePath = join(projectRoot, 'src-tauri', 'target', 'release', 'tekken8-combo-overlay-pro.exe')

function runCopy() {
  const result = spawnSync(process.execPath, [join(__dirname, 'copy-webview2-loader.mjs')], {
    stdio: 'inherit',
    cwd: projectRoot,
  })
  if (result.error) {
    console.error(`[tauri-build] ERROR al lanzar la copia del DLL: ${result.error.message}`)
    process.exit(1)
  }
  return result.status ?? 1
}

// 1. Ejecutar `tauri build` propagando stdio tal cual.
const tauri = spawnSync('npx', ['tauri', 'build'], { stdio: 'inherit', cwd: projectRoot, shell: true })
const tauriCode = tauri.status ?? 1

// 2. Copiar el DLL SIEMPRE que el EXE exista (aunque el bundle haya fallado).
if (existsSync(exePath)) {
  const copyCode = runCopy()
  if (copyCode !== 0) process.exit(copyCode)
  // 3. Propagar el código original de `tauri build`.
  process.exit(tauriCode)
} else {
  console.error('[tauri-build] El ejecutable no se generó; no se puede copiar el DLL.')
  process.exit(tauriCode === 0 ? 1 : tauriCode)
}