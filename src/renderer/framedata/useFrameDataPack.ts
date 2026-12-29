import { useCallback, useEffect, useState } from 'react'
import type { FrameDataPack } from './types'
import { hasPackForCharacter, loadPackForCharacter, packForCharacter } from './registry.ts'

export type FrameDataPackStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error'

export interface FrameDataPackState {
  status: FrameDataPackStatus
  pack?: FrameDataPack
  error?: Error
  retry: () => void
}

interface Snapshot {
  character: string | null
  status: FrameDataPackStatus
  pack?: FrameDataPack
  error?: Error
}

function snapshotFor(character: string | null): Snapshot {
  if (!character) return { character: null, status: 'idle' }
  if (!hasPackForCharacter(character)) return { character, status: 'missing' }
  const cached = packForCharacter(character)
  if (cached) return { character, status: 'ready', pack: cached }
  return { character, status: 'loading' }
}

/**
 * M3.1 — Carga diferida del pack de un personaje.
 *
 * Devuelve el pack cuando está disponible y un estado explícito para que los
 * consumidores no lean datos verificados antes de tiempo. La caché y la
 * deduplicación viven en `registry.ts`/`packLoader.ts`, así que seleccionar
 * repetidamente un personaje en carga no lanza importaciones duplicadas.
 */
export function useFrameDataPack(character: string | null | undefined): FrameDataPackState {
  const key = character ?? null
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Snapshot>(() => snapshotFor(key))

  useEffect(() => {
    let active = true
    if (!key) {
      setState({ character: null, status: 'idle' })
      return () => { active = false }
    }
    if (!hasPackForCharacter(key)) {
      setState({ character: key, status: 'missing' })
      return () => { active = false }
    }
    const cached = packForCharacter(key)
    if (cached) {
      setState({ character: key, status: 'ready', pack: cached })
      return () => { active = false }
    }
    setState({ character: key, status: 'loading' })
    loadPackForCharacter(key)
      .then((pack) => {
        if (!active) return
        if (pack) setState({ character: key, status: 'ready', pack })
        else setState({ character: key, status: 'missing' })
      })
      .catch((error: unknown) => {
        if (!active) return
        setState({
          character: key,
          status: 'error',
          error: error instanceof Error ? error : new Error(String(error)),
        })
      })
    return () => { active = false }
  }, [key, attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  const current = state.character === key ? state : snapshotFor(key)
  return {
    status: current.status,
    ...(current.pack ? { pack: current.pack } : {}),
    ...(current.error ? { error: current.error } : {}),
    retry,
  }
}
