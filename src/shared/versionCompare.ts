/**
 * Comparación semántica de versiones (pure TypeScript, sin dependencias).
 *
 * Acepta prefijo "v"/"V" y sufijos pre-release ("-beta.1") o build ("+build").
 * Compara únicamente los tres componentes numéricos mayor.menor.parche.
 */

/** Convierte "v4.1.2-beta" → [4, 1, 2]. Componentes ausentes o no numéricos → 0. */
export function parseVersion(v: string): [number, number, number] {
  const stripped = v.trim().replace(/^[vV]/, '')
  const base = stripped.split(/[-+]/)[0] ?? ''
  const parts = base.split('.').map((s) => {
    const n = parseInt(s, 10)
    return Number.isFinite(n) ? n : 0
  })
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
}

/** Devuelve true si `latest` es estrictamente mayor que `current`. */
export function isNewer(current: string, latest: string): boolean {
  const [cMaj, cMin, cPat] = parseVersion(current)
  const [lMaj, lMin, lPat] = parseVersion(latest)
  if (lMaj !== cMaj) return lMaj > cMaj
  if (lMin !== cMin) return lMin > cMin
  return lPat > cPat
}
