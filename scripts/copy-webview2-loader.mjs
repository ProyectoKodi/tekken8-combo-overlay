#!/usr/bin/env node
/**
 * Copia WebView2Loader.dll generado por `webview2-com-sys` al directorio de
 * salida del ejecutable Tauri. Sin este paso, el ejecutable falla al iniciar
 * con `WebView2: Failed to find the WebView2 client dll at:` (0x8007007E).
 *
 * Busca el DLL en los directorios de build intermedios de `webview2-com-sys`
 * y lo copia a `src-tauri/target/<profile>/` y a los bundles generados.
 */
import { readdirSync, copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const targetDir = join(projectRoot, 'src-tauri', 'target')
const buildBase = join(targetDir, 'release', 'build', 'webview2-com-sys')

/** Busca todos los WebView2Loader.dll en los directorios de build intermedios. */
function findLoaderDlls(base) {
  const found = []
  if (!existsSync(base)) return found
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = join(base, entry.name, 'out', 'x64', 'WebView2Loader.dll')
    if (existsSync(candidate)) found.push(candidate)
  }
  return found
}

/** Directorios destino: perfil release y bundles generados. */
function collectDestinations() {
  const dests = [
    join(targetDir, 'release'),
  ]
  const bundleRoot = join(targetDir, 'release', 'bundle')
  if (existsSync(bundleRoot)) {
    for (const target of readdirSync(bundleRoot, { withFileTypes: true })) {
      if (!target.isDirectory()) continue
      const targetDir = join(bundleRoot, target.name)
      for (const entry of readdirSync(targetDir, { withFileTypes: true })) {
        // Los instaladores NSIS/MSI no requieren el DLL junto al instalador,
        // pero si hay directorios con el ejecutable, se copia también.
        if (!entry.isDirectory()) continue
        dests.push(join(targetDir, entry.name))
      }
    }
  }
  return dests.filter((p) => existsSync(p) && statSync(p).isDirectory())
}

function main() {
  const sources = findLoaderDlls(buildBase)
  if (sources.length === 0) {
    console.error('[copy-webview2-loader] ERROR: no se encontró WebView2Loader.dll en', buildBase)
    process.exit(1)
  }

  // Usar el primero encontrado (todos son idénticos, mismo SHA-256).
  const source = sources[0]
  const destinations = collectDestinations()

  for (const dest of destinations) {
    const target = join(dest, 'WebView2Loader.dll')
    try {
      copyFileSync(source, target)
      console.log(`[copy-webview2-loader] OK: ${target}`)
    } catch (error) {
      console.error(`[copy-webview2-loader] ERROR al copiar a ${target}: ${error.message}`)
      process.exit(1)
    }
  }
}

main()