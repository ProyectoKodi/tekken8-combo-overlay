// Actualización automática de la biblioteca al arrancar si la caché está obsoleta (opt-in).
export const AUTO_SYNC_KEY = 't8_auto_sync_stale'

// Activada por defecto; el usuario puede desactivarla (sincronización manual).
export function readAutoSyncEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_KEY) !== '0'
  } catch {
    return false
  }
}

export function writeAutoSyncEnabled(enabled: boolean): void {
  localStorage.setItem(AUTO_SYNC_KEY, enabled ? '1' : '0')
}

// Solo sincroniza si el usuario lo activó, hay conexión y la caché está marcada como obsoleta.
export function shouldAutoSync(enabled: boolean, syncStatus: string, online: boolean): boolean {
  return enabled && online && syncStatus === 'stale'
}
