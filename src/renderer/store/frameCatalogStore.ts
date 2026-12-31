import { useSyncExternalStore } from 'react'
import { emptyCatalog, parseCatalog, type CatalogStore } from '../framedata/catalog'
import { CATALOG_KEY, subscribeCatalog } from '../framedata/catalogStore'

let cachedRaw: string | null | undefined = undefined
let cachedStore: CatalogStore = emptyCatalog()

function readSnapshot(): CatalogStore {
  let raw: string | null = null
  try {
    raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CATALOG_KEY) : null
  } catch {
    raw = null
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedStore = parseCatalog(raw)
  }
  return cachedStore
}

function subscribe(listener: () => void): () => void {
  return subscribeCatalog(() => {
    cachedRaw = undefined
    listener()
  })
}

/** Catálogo importado reactivo: los tres módulos se actualizan al importar. */
export function useFrameCatalog(): CatalogStore {
  return useSyncExternalStore(subscribe, readSnapshot, () => emptyCatalog())
}
