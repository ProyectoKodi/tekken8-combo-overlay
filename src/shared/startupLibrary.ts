/**
 * Arranque de la biblioteca local (F4.10.5.1-A.1-R.4).
 *
 * Al iniciar solo se consulta el estado de la caché en disco. La descarga
 * completa (`syncLibrary`) es siempre una acción manual del usuario.
 */
export interface StartupLibraryServices {
  /** Lee fecha, cantidad y frescura de la caché local. No toca la red. */
  refreshSyncStatus: () => Promise<void>
}

/**
 * Carga el estado de la biblioteca sin iniciar ninguna sincronización.
 *
 * Los combos se leen de `combo-cache.json` mediante `initPrefs/loadCombos`.
 * Este helper existe para que la política de arranque sea comprobable y no se
 * vuelva a encadenar una descarga automática por accidente.
 */
export function loadLibraryOnStartup(
  services: StartupLibraryServices,
): Promise<void> {
  return services.refreshSyncStatus()
}
