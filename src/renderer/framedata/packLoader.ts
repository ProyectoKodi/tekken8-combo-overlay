import type { FrameDataPack } from './types'

/** Importador diferido de un pack local (Vite genera un chunk por import()). */
export type PackImporter = () => Promise<FrameDataPack>

/**
 * Cargador de packs de frame data con caché en memoria y deduplicación de
 * cargas concurrentes. M3.1 — carga diferida por personaje.
 */
export interface PackLoader {
  /** ¿Existe un pack registrado para este personaje? */
  hasPack(character: string): boolean
  /** Pack ya cargado en esta sesión, si existe. */
  loadedPack(character: string): FrameDataPack | undefined
  /**
   * Carga el pack del personaje una sola vez y lo cachea. Devuelve `undefined`
   * si el personaje no tiene pack registrado. Si el import falla, la promesa se
   * rechaza y no se cachea nada, permitiendo reintentar.
   */
  loadPack(character: string): Promise<FrameDataPack | undefined>
}

function isValidPack(value: unknown, character: string): value is FrameDataPack {
  if (!value || typeof value !== 'object') return false
  const pack = value as Partial<FrameDataPack>
  return (
    pack.character === character &&
    typeof pack.gameVersion === 'string' &&
    Array.isArray(pack.sources) &&
    Array.isArray(pack.moves)
  )
}

/** Fábrica del cargador; permite registrar los importadores reales o dobles de prueba. */
export function createPackLoader(entries: ReadonlyArray<readonly [string, PackImporter]>): PackLoader {
  const importers = new Map<string, PackImporter>(entries)
  const cache = new Map<string, FrameDataPack>()
  const inFlight = new Map<string, Promise<FrameDataPack | undefined>>()

  return {
    hasPack: (character) => importers.has(character),
    loadedPack: (character) => cache.get(character),
    loadPack(character) {
      const cached = cache.get(character)
      if (cached) return Promise.resolve(cached)

      const pending = inFlight.get(character)
      if (pending) return pending

      const importer = importers.get(character)
      if (!importer) return Promise.resolve(undefined)

      const request = Promise.resolve()
        .then(() => importer())
        .then((pack) => {
          if (!isValidPack(pack, character)) {
            throw new Error(`Pack de frame data inválido para ${character}`)
          }
          cache.set(character, pack)
          return pack
        })
        .finally(() => {
          if (inFlight.get(character) === request) inFlight.delete(character)
        })

      inFlight.set(character, request)
      return request
    },
  }
}
