/**
 * Notificación del sistema (Web Notification API, sin dependencias nuevas).
 * Solo avisa cuando la ventana está oculta o en segundo plano: con la app a la vista, el toast basta.
 */
export function notifyIfBackground(title: string, body: string): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  if (!document.hidden) return false
  new Notification(title, { body })
  return true
}

/** Pide permiso; debe llamarse desde un gesto del usuario. */
export async function requestNotifyPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  return (await Notification.requestPermission()) === 'granted'
}
