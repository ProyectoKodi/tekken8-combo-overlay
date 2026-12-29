/**
 * Ficha y retrato de cada luchador, generados por `scripts/sync-fighters.mjs` desde tekken.com.
 * Altura y peso no existen en el sitio: no se devuelven y la UI muestra "Pendiente".
 */
import data from '../data/fighterMeta.json'
import type { CharacterMeta } from '../types/characterMeta'
import { normalizeCharName } from '../types/combo'

interface FighterEntry {
  slug: string
  name: string
  nationality: string | null
  fightingStyle: string | null
  hasImage: boolean
}

const images = import.meta.glob('../assets/fighters/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const byName = new Map((data.fighters as FighterEntry[]).map((f) => [normalizeCharName(f.name), f]))

/** Ficha verificada del luchador; vacío si el sitio no tiene datos para él. */
export function fighterMeta(name: string): Partial<CharacterMeta> {
  const f = byName.get(normalizeCharName(name))
  if (!f) return {}
  return {
    name: f.name,
    slug: f.slug,
    nationality: f.nationality ?? undefined,
    fightingStyle: f.fightingStyle ?? undefined,
  }
}

/** Retrato local de tekken.com, o null si el luchador no tiene imagen en el paquete. */
export function fighterImage(name: string): string | null {
  const f = byName.get(normalizeCharName(name))
  if (!f?.hasImage) return null
  return images[`../assets/fighters/${f.slug}.webp`] ?? null
}
