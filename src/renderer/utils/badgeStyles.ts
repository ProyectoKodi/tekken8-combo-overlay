import type { BadgeColor } from './notationParser'

/**
 * F4.20-B: estilos únicos de badges de notación y etiquetas de combo.
 * Antes estaban duplicados (con valores distintos) en ComboCard y PracticeView.
 */
export const BADGE_STYLES: Record<BadgeColor, string> = {
  wall: 'bg-t8-success/90 text-black font-bold',
  heat: 'bg-t8-red/90 text-white font-semibold',
  move: 'bg-teal-600/90 text-white font-semibold',
  counter: 'bg-t8-warning/90 text-black font-bold',
  char: 'bg-t8-orange/90 text-black font-semibold',
  rage: 'bg-purple-600/90 text-white font-semibold',
}

/**
 * Etiquetas de propiedad del combo (Heat, Wall, CH…).
 * F8.3: paleta contenida sobre tokens Tekken (rojo/naranja/azul semánticos
 * y neutros grafito) para evitar el arcoíris en tarjetas y filtros.
 */
export const TAG_STYLES: Record<string, string> = {
  Heat: 'bg-t8-red/15 text-t8-red border-t8-red/40',
  Wall: 'bg-t8-info/15 text-t8-info border-t8-info/40',
  Rage: 'bg-t8-orange/15 text-t8-orange border-t8-orange/40',
  CH: 'bg-t8-warning/15 text-t8-warning border-t8-warning/40',
  Crouch: 'bg-t8-graphite text-t8-text-2 border-t8-border-hi',
  Standing: 'bg-t8-graphite text-t8-text-2 border-t8-border-hi',
  'No Wall': 'bg-t8-carbon text-t8-text-2/80 border-t8-border',
  'Floor Break': 'bg-t8-orange/15 text-t8-orange border-t8-orange/40',
}

/** Etiquetas que marcan un combo situacional y colorean la tarjeta. */
export const DANGEROUS_TAGS = new Set(['Heat', 'Rage', 'CH'])
