/** Antigüedad corta de una caché: "3 h" si es de hoy o ayer, "5 d" si es más antigua. */
export function cacheAgeLabel(ageMs: number): string {
  const hours = Math.max(0, ageMs) / 3600000
  return hours < 48 ? `${Math.floor(hours)} h` : `${Math.floor(hours / 24)} d`
}
