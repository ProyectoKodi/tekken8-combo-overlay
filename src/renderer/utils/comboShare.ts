import type { Combo } from '../types/combo'

/** Texto plano de una lista de combos para pegar en chat o notas. */
export function combosToShareText(combos: Combo[], character: string): string {
  const lines = combos.map((c, i) => `${i + 1}. ${c.notation} (${c.damage} dmg, ${c.hits} hits)`)
  return [character, ...lines].join('\n')
}
