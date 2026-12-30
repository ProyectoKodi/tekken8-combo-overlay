/** Alto contraste: añade la clase `hc` a <html>; los colores de texto se refuerzan en globals.css. */
export const HIGH_CONTRAST_KEY = 't8_high_contrast'

export function readHighContrast(): boolean {
  try { return localStorage.getItem(HIGH_CONTRAST_KEY) === '1' } catch { return false }
}

export function applyHighContrast(enabled: boolean): void {
  document.documentElement.classList.toggle('hc', enabled)
  try { localStorage.setItem(HIGH_CONTRAST_KEY, enabled ? '1' : '0') } catch { /* sin persistencia */ }
}
